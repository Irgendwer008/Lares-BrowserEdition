// SPDX-License-Identifier: GPL-3.0-or-later
import { beforeEach, describe, expect, test } from 'vitest';
import { defaultAppState } from '@/core/data/appState';
import type { GrantedPermissions } from '@/core/data/setupRequirements';
import { TimedSession } from '@/core/policy/timedSession';
import {
  EMPTY_PROTECTION_RECORD,
  ExtensionOffCheck,
  ProtectionMonitor,
  type ProtectionEnvironment,
  type ProtectionRecord,
  type ProtectionStore,
} from '@/core/protection/protectionMonitor';
import { FakeClock, FakeStateStore, FakeTamperLog } from '../../testing/fakes';

class MemoryStore implements ProtectionStore {
  record: ProtectionRecord = EMPTY_PROTECTION_RECORD;
  async load() {
    return this.record;
  }
  async save(r: ProtectionRecord) {
    this.record = r;
  }
}

class FakeEnv implements ProtectionEnvironment {
  permissions: GrantedPermissions = { hostAccess: true, incognitoAccess: true, sendingConsent: true };
  active = true;
  tz = 'Europe/Berlin';
  async granted() {
    return this.permissions;
  }
  async inUse() {
    return this.active;
  }
  zone() {
    return this.tz;
  }
}

const MIN = 60_000;
let clock: FakeClock;
let state: FakeStateStore;
let log: FakeTamperLog;
let store: MemoryStore;
let env: FakeEnv;
let monitor: ProtectionMonitor;

beforeEach(() => {
  clock = new FakeClock();
  // Set up and locked: tamper events are reportable.
  state = new FakeStateStore(defaultAppState({ settings: { setupComplete: true }, unlock: { method: 'PASSWORD', passwordHash: 'x' } }));
  log = new FakeTamperLog();
  store = new MemoryStore();
  env = new FakeEnv();
  monitor = new ProtectionMonitor(clock, state, log, store, env);
});

const details = () => log.events.map((e) => `${e.type} ${e.details ?? ''}`.trim());

describe('permissions', () => {
  test('losing a working permission is reported once', async () => {
    await monitor.check();
    env.permissions = { hostAccess: true, incognitoAccess: false, sendingConsent: true };
    await monitor.check();
    await monitor.check();
    expect(details()).toEqual(['PERMISSION_REVOKED permission=INCOGNITO_ACCESS']);
  });

  test('a permission never granted is a setup issue, not tampering', async () => {
    env.permissions = { hostAccess: true, incognitoAccess: false, sendingConsent: true };
    await monitor.check();
    await monitor.check();
    expect(details()).toEqual([]);
  });

  test('changes while unlocked are not reported, and not later either', async () => {
    await monitor.check();
    await state.update((s) => ({ ...s, unlock: { ...s.unlock, unlockedSession: TimedSession.start(10 * MIN, clock) } }));
    env.permissions = { hostAccess: false, incognitoAccess: true, sendingConsent: true };
    await monitor.check();
    await state.update((s) => ({ ...s, unlock: { ...s.unlock, unlockedSession: null } }));
    await monitor.check();
    expect(details()).toEqual([]);
  });

  test('nothing is reported before setup is complete', async () => {
    await state.update((s) => ({ ...s, settings: { ...s.settings, setupComplete: false } }));
    await monitor.check();
    env.permissions = { hostAccess: false, incognitoAccess: false, sendingConsent: true };
    await monitor.check();
    expect(details()).toEqual([]);
  });
});

describe('clock and time zone', () => {
  test('setting the clock forward or back is reported with the minutes', async () => {
    await monitor.check();
    clock.advance(MIN);
    await monitor.check(); // normal time passing
    clock.wall += 125 * MIN;
    await monitor.check();
    clock.wall -= 30 * MIN;
    await monitor.check();
    expect(details()).toEqual(['CLOCK_CHANGED minutes=125', 'CLOCK_CHANGED minutes=-30']);
  });

  test('small corrections and a new browser session are not reported', async () => {
    await monitor.check();
    clock.wall += 60_000;
    await monitor.check();
    clock.boot = 2;
    clock.elapsed = 5_000; // new session: the monotonic clock starts over
    await monitor.check();
    expect(details()).toEqual([]);
  });

  test('a time-zone change is reported from → to', async () => {
    await monitor.check();
    env.tz = 'America/New_York';
    await monitor.check();
    expect(details()).toEqual(['TIMEZONE_CHANGED from=Europe/Berlin;to=America/New_York']);
  });
});

describe('add-on turned off', () => {
  test('a restart of the add-on reports the time since the last heartbeat', async () => {
    await monitor.check();
    clock.wall += 25 * MIN;
    clock.boot = 2;
    await monitor.start('RESTARTED');
    expect(details()).toEqual(['PROTECTION_GAP minutes=25;reason=extension']);
  });

  test('a browser start, a resumed worker or a quick reload is not reported', async () => {
    await monitor.check();
    clock.wall += 8 * 60 * MIN; // browser closed overnight: new session, monotonic clock from 0
    clock.boot = 2;
    clock.elapsed = 1_000;
    await monitor.start('BROWSER_START');
    clock.advance(10 * MIN);
    await monitor.start('RESUMED');
    clock.wall += 30_000;
    clock.boot = 3;
    clock.elapsed = 1_000;
    await monitor.start('RESTARTED');
    expect(details()).toEqual([]);
  });

  test('turned off while unlocked: not reported', async () => {
    await state.update((s) => ({ ...s, unlock: { ...s.unlock, unlockedSession: TimedSession.start(10 * MIN, clock) } }));
    await monitor.check();
    clock.wall += 60 * MIN;
    await monitor.start('RESTARTED');
    expect(details()).toEqual([]);
  });

  test('threshold', () => {
    const hb = { wallMillis: 0, elapsedMillis: 0, bootId: 1, inUse: true, reportable: true };
    expect(ExtensionOffCheck.offMinutes(hb, 59_000)).toBeNull();
    expect(ExtensionOffCheck.offMinutes(hb, 60_000)).toBe(1);
    expect(ExtensionOffCheck.offMinutes(null, 10 * MIN)).toBeNull();
  });
});
