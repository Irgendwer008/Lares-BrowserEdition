// SPDX-License-Identifier: GPL-3.0-or-later
import type { UsageSnapshot } from '@/core/blocking/usageCounter';
import { AlertChannelRepository } from '@/core/alerts/alertChannelRepository';
import { CodeRequiredError, defaultAppState, type AppState } from '@/core/data/appState';
import { RuleRepository, type UsageTransfer } from '@/core/data/ruleRepository';
import type { BackgroundMessage } from '@/platform/browserHost';
import { SettingsRepository } from '@/core/data/settingsRepository';
import { UnlockGate } from '@/core/data/unlockGate';
import type { Rule, RuleGroup } from '@/core/policy/rule';
import { TimedSession } from '@/core/policy/timedSession';
import { systemZone } from '@/core/time/zonedTime';
import { UnlockManager } from '@/core/unlock/unlockManager';
import { BrowserClock } from '@/platform/browserClock';
import { StorageGroupStore, StorageRuleStore, StorageScheduleStore, StorageStateStore, StorageTamperLog, StorageUsageStore } from '@/platform/storage';
import { ScheduleRepository } from '@/core/data/scheduleRepository';
import type { Schedule } from '@/core/policy/schedule';
import { ownerKey, PolicyEngine, type ScheduleStatus } from '@/core/policy/policyEngine';
import { WebCryptoCipher } from '@/platform/webCryptoCipher';

/** Everything the UI talks to (created once per page). */
export interface Services {
  clock: BrowserClock;
  state: StorageStateStore;
  rules: RuleRepository;
  schedules: ScheduleRepository;
  settings: SettingsRepository;
  unlock: UnlockManager;
  channels: AlertChannelRepository;
  usage: StorageUsageStore;
}

/**
 * A rule changed group: its used time goes along (Android: UsageRepository.ruleMoved), so moving it
 * into a fresh group can't start a new quota. Done by the background script, the only writer of
 * the usage.
 */
const carryUsage: UsageTransfer = async (ruleId, fromGroup, toGroup) => {
  const message: BackgroundMessage = { type: 'carryUsage', ruleId, fromGroup, toGroup };
  await browser.runtime.sendMessage(message);
};

export async function createServices(): Promise<Services> {
  const clock = await BrowserClock.create();
  const state = new StorageStateStore();
  const ruleStore = new StorageRuleStore();
  const groupStore = new StorageGroupStore(ruleStore);
  const scheduleStore = new StorageScheduleStore();
  const gate = new UnlockGate(state, clock);
  const cipher = new WebCryptoCipher();
  return {
    clock,
    state,
    rules: new RuleRepository(ruleStore, groupStore, gate, carryUsage, scheduleStore),
    schedules: new ScheduleRepository(scheduleStore, ruleStore, groupStore, gate),
    settings: new SettingsRepository(state, gate, clock, systemZone),
    unlock: new UnlockManager(state, clock, cipher, new StorageTamperLog()),
    channels: new AlertChannelRepository(state, gate, cipher),
    usage: new StorageUsageStore(),
  };
}

/** Reactive view of the stored data for the Svelte UI (updates when storage changes). */
export class LaresModel {
  state = $state<AppState>(defaultAppState());
  rules = $state<readonly Rule[]>([]);
  groups = $state<readonly RuleGroup[]>([]);
  schedules = $state<readonly Schedule[]>([]);
  usage = $state<UsageSnapshot | null>(null);
  /** Ticks every second, so remaining times re-render. */
  now = $state(Date.now());
  loaded = $state(false);

  constructor(readonly services: Services) {
    const ruleStore = new StorageRuleStore();
    services.state.subscribe((s) => {
      this.state = s;
      this.loaded = true;
    });
    ruleStore.subscribe((r) => (this.rules = r));
    new StorageGroupStore(ruleStore).subscribe((g) => (this.groups = g));
    services.usage.subscribe((u) => (this.usage = u));
    new StorageScheduleStore().subscribe((s) => (this.schedules = s));
    setInterval(() => (this.now = Date.now()), 1000);
  }

  private remaining(session: TimedSession | null): number {
    void this.now; // re-evaluate every second
    return session === null ? 0 : Math.max(0, TimedSession.remainingMillis(session, this.services.clock));
  }

  get unlockedMillis(): number {
    return this.remaining(this.state.unlock.unlockedSession);
  }

  get pauseMillis(): number {
    return this.remaining(this.state.unlock.pause);
  }

  get isUnlocked(): boolean {
    return this.unlockedMillis > 0;
  }

  /**
   * Current state of a rule's / group's schedule ("Blocked until 17:00", timer with its budget,
   * "Free until 21:00"), or null without a schedule.
   */
  scheduleStatus(kind: 'rule' | 'group', id: number, scheduleId: number | null | undefined): ScheduleStatus | null {
    if (scheduleId == null) return null;
    const owner = kind === 'rule' ? ownerKey(id, null) : ownerKey(0, id);
    const p = this.state.trackedPeriod;
    const u = this.usage;
    const windowMillis = u !== null && p !== null && u.periodStartMillis === p.startMillis ? u.windowMillis : u?.windowMillis;
    return PolicyEngine.scheduleStatus(
      scheduleId,
      owner,
      this.usedMillis(kind, id),
      new Map(this.schedules.map((s) => [s.id, s])),
      windowMillis,
      p?.endMillis ?? null,
      this.now,
      systemZone(),
    );
  }

  /** The current usage (only if it belongs to the current period). */
  usedMillis(kind: 'rule' | 'group', id: number): number {
    const u = this.usage;
    const p = this.state.trackedPeriod;
    if (u === null || p === null || u.periodStartMillis !== p.startMillis) return 0;
    return (kind === 'rule' ? u.ruleMillis[id] : u.groupMillis[id]) ?? 0;
  }
}

export { CodeRequiredError };
