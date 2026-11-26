// SPDX-License-Identifier: GPL-3.0-or-later
import { BlockingController } from '@/core/blocking/blockingController';
import { systemZone } from '@/core/time/zonedTime';
import { BrowserClock } from '@/platform/browserClock';
import { BrowserHost, IDLE_SECONDS, isBlockPage, PageStates, type BackgroundMessage } from '@/platform/browserHost';
import {
  KEYS,
  SessionSegmentStore,
  StorageGroupStore,
  StorageProtectionStore,
  StorageRuleStore,
  StorageScheduleStore,
  StorageStateStore,
  StorageTamperLog,
  StorageUsageStore,
} from '@/platform/storage';
import { ProtectionMonitor, type StartKind } from '@/core/protection/protectionMonitor';
import { grantedPermissions, hasSendingConsent } from '@/platform/permissions';
import { AlertChannelRepository } from '@/core/alerts/alertChannelRepository';
import { AlertDelivery } from '@/core/alerts/alertDelivery';
import { UnlockGate } from '@/core/data/unlockGate';
import { deviceLabel, NetworkAlertSender } from '@/platform/networkAlertSender';
import { WebCryptoCipher } from '@/platform/webCryptoCipher';

/** Regular check: counts time, saves the clock, catches anything an event missed. */
const TICK_ALARM = 'tick';
/** One-off check when a limit runs out (or the usage period ends). */
const LIMIT_ALARM = 'limit';
/** Chrome runs alarms at most every 30 s; Firefox accepts the same value. */
const TICK_MINUTES = 0.5;
/** Retry of guardian notifications that couldn't be sent (Android: WorkManager backoff). */
const ALERT_ALARM = 'alerts';
const ALERT_RETRY_FIRST_MILLIS = 30_000;
const ALERT_RETRY_MAX_MILLIS = 60 * 60_000;
const ALERT_ATTEMPTS_KEY = 'alertAttempts';

export default defineBackground(() => {
  // Listeners must be registered synchronously so events wake the worker; the controller is
  // created lazily on the first event.
  let controller: Promise<{ controller: BlockingController; clock: BrowserClock; monitor: ProtectionMonitor }> | null = null;
  // Set by the browser's events right after start: a browser start / install / update is a normal
  // break; a new session without them means the add-on itself was turned off and on (or reloaded).
  let browserStarted = false;
  let limitTimer: ReturnType<typeof setTimeout> | undefined;

  function setup() {
    controller ??= (async () => {
      const clock = await BrowserClock.create();
      const rules = new StorageRuleStore();
      const c = new BlockingController(
        clock,
        new StorageStateStore(),
        rules,
        new StorageGroupStore(rules),
        new StorageUsageStore(),
        new SessionSegmentStore(),
        new BrowserHost(),
        systemZone,
        new StorageScheduleStore(),
      );
      const monitor = new ProtectionMonitor(clock, new StorageStateStore(), new StorageTamperLog(), new StorageProtectionStore(), {
        granted: grantedPermissions,
        inUse: async () => (await browser.idle.queryState(IDLE_SECONDS)) === 'active',
        zone: systemZone,
      });
      void startProtection(clock, monitor);
      return { controller: c, clock, monitor };
    })();
    return controller;
  }

  /** Decides how the background script started, then runs the start checks (once per wake-up). */
  async function startProtection(clock: BrowserClock, monitor: ProtectionMonitor) {
    let kind: StartKind = 'RESUMED';
    if (clock.newSession) {
      // onStartup / onInstalled fire shortly after the script loads; give them a moment.
      await new Promise((resolve) => setTimeout(resolve, 3000));
      kind = browserStarted ? 'BROWSER_START' : 'RESTARTED';
    }
    await monitor.start(kind).catch((e) => console.error('Lares: protection check failed', e));
  }

  async function checkProtection() {
    const { monitor } = await setup();
    await monitor.check().catch((e) => console.error('Lares: protection check failed', e));
  }

  async function sync() {
    const { controller, clock } = await setup();
    const { nextCheckInMillis } = await controller.sync();
    await clock.checkpoint();
    clearTimeout(limitTimer);
    if (nextCheckInMillis === null) {
      await browser.alarms.clear(LIMIT_ALARM);
      return;
    }
    // The timer is exact while the worker runs; the alarm wakes it up if it was suspended
    // (and the countdown content script also asks for a check when it reaches zero).
    const delay = nextCheckInMillis + 250;
    limitTimer = setTimeout(() => void sync(), delay);
    await browser.alarms.create(LIMIT_ALARM, { when: Date.now() + delay });
  }

  // ---- Guardian notifications ----
  let delivery: AlertDelivery | null = null;
  let delivering: Promise<void> | null = null;
  let deliverAgain = false;

  function alerts(): AlertDelivery {
    if (delivery) return delivery;
    const state = new StorageStateStore();
    const gate = new UnlockGate(state, { wallMillis: Date.now, elapsedMillis: () => 0, bootId: () => 0 }); // only reads, never checks
    const channels = new AlertChannelRepository(state, gate, new WebCryptoCipher());
    delivery = new AlertDelivery(state, new StorageTamperLog(), channels, new NetworkAlertSender(), deviceLabel, hasSendingConsent);
    return delivery;
  }

  /** Sends pending tamper events; on failure retries later with growing delays. */
  function deliverAlerts() {
    if (delivering) {
      deliverAgain = true; // new events while sending: one more round afterwards
      return;
    }
    delivering = (async () => {
      do {
        deliverAgain = false;
        const done = await alerts().deliver();
        const { [ALERT_ATTEMPTS_KEY]: attempts = 0 } = (await browser.storage.session.get(ALERT_ATTEMPTS_KEY)) as { [ALERT_ATTEMPTS_KEY]?: number };
        if (done) {
          if (attempts > 0) await browser.storage.session.remove(ALERT_ATTEMPTS_KEY);
          await browser.alarms.clear(ALERT_ALARM);
        } else {
          const delay = Math.min(ALERT_RETRY_FIRST_MILLIS * 2 ** attempts, ALERT_RETRY_MAX_MILLIS);
          await browser.storage.session.set({ [ALERT_ATTEMPTS_KEY]: attempts + 1 });
          await browser.alarms.create(ALERT_ALARM, { when: Date.now() + delay });
        }
      } while (deliverAgain);
    })()
      .catch((e) => console.error('Lares: sending guardian notifications failed', e))
      .finally(() => (delivering = null));
  }

  function syncSoon() {
    sync().catch((e) => console.error('Lares: sync failed', e));
  }

  async function ensureTick() {
    if (!(await browser.alarms.get(TICK_ALARM))) await browser.alarms.create(TICK_ALARM, { periodInMinutes: TICK_MINUTES });
  }

  browser.idle.setDetectionInterval(IDLE_SECONDS);

  browser.runtime.onInstalled.addListener(() => {
    browserStarted = true;
    void ensureTick().then(syncSoon);
  });
  browser.runtime.onStartup.addListener(() => {
    browserStarted = true;
    void ensureTick().then(syncSoon);
  });
  browser.permissions.onRemoved.addListener(() => void checkProtection());
  browser.permissions.onAdded.addListener(() => {
    void checkProtection();
    deliverAlerts(); // events waiting for the sending consent
  });
  browser.alarms.onAlarm.addListener((alarm) => {
    if (alarm.name === ALERT_ALARM) deliverAlerts();
    else syncSoon();
    if (alarm.name === TICK_ALARM) void checkProtection();
  });

  browser.tabs.onActivated.addListener(() => syncSoon());
  browser.tabs.onUpdated.addListener((_tabId, change) => {
    if (change.url !== undefined || change.audible !== undefined || change.mutedInfo !== undefined) syncSoon();
  });
  browser.tabs.onRemoved.addListener((tabId) => void PageStates.set(tabId, null).then(syncSoon));
  browser.windows.onFocusChanged.addListener(() => syncSoon());
  browser.idle.onStateChanged.addListener(() => syncSoon());

  // Block before the page shows up (top-level navigations only).
  browser.webNavigation.onBeforeNavigate.addListener((details) => {
    if (details.frameId !== 0 || isBlockPage(details.url)) return;
    void setup().then(({ controller }) => controller.checkNavigation({ tabId: details.tabId, url: details.url }));
  });

  // Rules, settings or the unlock state changed (e.g. in the options page): apply right away.
  browser.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local') return;
    if (KEYS.rules in changes || KEYS.groups in changes || KEYS.schedules in changes || KEYS.appState in changes) syncSoon();
    // A new tamper event (also from the popup), or channels / "notify guardian" changed.
    if (KEYS.tamperEvents in changes || KEYS.appState in changes) deliverAlerts();
  });

  browser.runtime.onMessage.addListener((message: BackgroundMessage, sender, sendResponse: (response: boolean) => void) => {
    if (message?.type === 'carryUsage') {
      // A rule changed group (popup): move its used time along, then answer (true = done).
      void setup()
        .then(({ controller }) => controller.carryOver(message.ruleId, message.fromGroup, message.toGroup))
        .then(() => sendResponse(true), (e) => {
          console.error('Lares: carrying over usage failed', e);
          sendResponse(false);
        });
      return true; // answer asynchronously (Chrome and Firefox)
    }
    if (message?.type === 'sync') syncSoon();
    else if (message?.type === 'reopenPopup') {
      // Close the schedule editor's tab, then open the popup again – or Lares in a tab where the
      // browser doesn't allow opening the popup from here.
      void browser.tabs
        .remove(message.tabId)
        .then(() => browser.action.openPopup())
        .catch(() => browser.tabs.create({ url: browser.runtime.getURL('/popup.html?tab=home') }));
    }
    else if (message?.type === 'pageState' && sender.tab?.id !== undefined) {
      void PageStates.set(sender.tab.id, { visible: message.visible, pictureInPicture: message.pictureInPicture }).then(syncSoon);
    }
  });

  void ensureTick();
  syncSoon();
  deliverAlerts();
});
