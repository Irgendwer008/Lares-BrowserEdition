// SPDX-License-Identifier: GPL-3.0-or-later
import type { StateStore } from '../data/appState';
import type { GrantedPermissions } from '../data/setupRequirements';
import type { TamperLog } from '../data/tamperLog';
import type { Clock } from '../time/clock';
import { ClockCheck, PermissionWatch, tamperReportable, ZoneCheck, type Heartbeat, type WatchedPermission } from './protectionChecks';

/** Bookkeeping of the protection monitor (Android: ProtectionStore), kept apart from the app state. */
export interface ProtectionRecord {
  /** Permissions that were needed and working at the last check (only losses are reported). */
  readonly working: readonly WatchedPermission[];
  readonly heartbeat: Heartbeat | null;
  /** wall − elapsed at the last check, and in which browser session (clock-change check). */
  readonly clockOffset: number | null;
  readonly clockBootId: number | null;
  readonly zone: string | null;
}

export const EMPTY_PROTECTION_RECORD: ProtectionRecord = { working: [], heartbeat: null, clockOffset: null, clockBootId: null, zone: null };

export interface ProtectionStore {
  load(): Promise<ProtectionRecord>;
  save(record: ProtectionRecord): Promise<void>;
}

/** What the browser reports right now (implemented with `browser.*`, faked in tests). */
export interface ProtectionEnvironment {
  granted(): Promise<GrantedPermissions>;
  /** The user is at the computer (idle state "active"). */
  inUse(): Promise<boolean>;
  zone(): string;
}

/**
 * How the background script started (decided from the browser's events):
 * - BROWSER_START: the browser was started (or the add-on installed / updated) – a normal break.
 * - RESTARTED: the session storage was empty although the browser kept running – the add-on was
 *   turned off and on again, or reloaded. The time since the last heartbeat is reported.
 * - RESUMED: the background script woke up within the same session (normal; it's suspended when idle).
 */
export type StartKind = 'BROWSER_START' | 'RESTARTED' | 'RESUMED';

/** Shorter breaks aren't reported (heartbeats come every 30 s; a reload takes a moment). */
const OFF_THRESHOLD_MILLIS = 60_000;

export const ExtensionOffCheck = {
  OFF_THRESHOLD_MILLIS,

  /**
   * Minutes the add-on was off before a RESTARTED start, or null. Only if Lares was locked at the
   * last heartbeat (whoever turns it off while unlocked has the guardian code).
   */
  offMinutes(last: Heartbeat | null, nowWallMillis: number): number | null {
    if (last === null || !last.reportable) return null;
    const gap = nowWallMillis - last.wallMillis;
    return gap >= OFF_THRESHOLD_MILLIS ? Math.max(1, Math.round(gap / 60_000)) : null;
  },
};

/**
 * Tamper detection in the browser (Android: ProtectionMonitor). Records events only while Lares is
 * set up and locked (`tamperReportable`); bookkeeping is updated always, so changes made while
 * unlocked aren't reported later.
 *
 * Browser differences: there is no clean-shutdown signal and the background script is suspended
 * (also while the computer sleeps), so gaps within a session aren't reported – only a restart of the
 * add-on itself (RESTARTED). Browser sessions without Lares can't be detected (the session counter
 * only advances while Lares runs).
 */
export class ProtectionMonitor {
  constructor(
    private readonly clock: Clock,
    private readonly state: StateStore,
    private readonly tamperLog: TamperLog,
    private readonly store: ProtectionStore,
    private readonly env: ProtectionEnvironment,
  ) {}

  /** Called once when the background script starts, after deciding [kind]. */
  async start(kind: StartKind): Promise<void> {
    const record = await this.store.load();
    if (kind === 'RESTARTED') {
      const minutes = ExtensionOffCheck.offMinutes(record.heartbeat, this.clock.wallMillis());
      if (minutes !== null) await this.tamperLog.record('PROTECTION_GAP', `minutes=${minutes};reason=extension`);
    }
    await this.check();
  }

  /** Regular check (every alarm tick, on permission changes, when the popup opens). */
  async check(): Promise<void> {
    const record = await this.store.load();
    const appState = await this.state.current();
    const reportable = tamperReportable(appState, this.clock);
    const events: [Parameters<TamperLog['record']>[0], string][] = [];

    // Permissions: only losses of needed permissions that were working.
    const needed = PermissionWatch.needed(appState.settings);
    const granted = PermissionWatch.granted(await this.env.granted());
    for (const p of PermissionWatch.lost(new Set(record.working), needed, granted)) events.push(['PERMISSION_REVOKED', `permission=${p}`]);
    const working = [...granted].filter((p) => needed.has(p)).sort();

    // Clock: the offset wall − elapsed stays constant unless the clock is set.
    const offset = this.clock.wallMillis() - this.clock.elapsedMillis();
    const jump = ClockCheck.jumpMinutes(record.clockOffset, record.clockBootId, offset, this.clock.bootId());
    if (jump !== null) events.push(['CLOCK_CHANGED', `minutes=${jump}`]);

    // Time zone.
    const zone = this.env.zone();
    const zoneChange = ZoneCheck.changed(record.zone, zone);
    if (zoneChange !== null) events.push(['TIMEZONE_CHANGED', zoneChange]);

    if (reportable) for (const [type, details] of events) await this.tamperLog.record(type, details);

    const heartbeat: Heartbeat = {
      wallMillis: this.clock.wallMillis(),
      elapsedMillis: this.clock.elapsedMillis(),
      bootId: this.clock.bootId(),
      inUse: await this.env.inUse(),
      reportable,
    };
    await this.store.save({ working, heartbeat, clockOffset: offset, clockBootId: this.clock.bootId(), zone });
  }
}
