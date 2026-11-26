// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, test } from 'vitest';
import { DEFAULT_SETTINGS, DEFAULT_UNLOCK, defaultAppState, hasAnchor, NO_COUNTER, restoreAppState, trustedNowMillis } from '@/core/data/appState';

describe('AppState', () => {
  test('restoring fills in defaults (additive fields)', () => {
    expect(restoreAppState(undefined)).toEqual(defaultAppState());
    const restored = restoreAppState({ settings: { setupComplete: true }, unlock: { method: 'TOTP' } });
    expect(restored.settings).toEqual({ ...DEFAULT_SETTINGS, setupComplete: true });
    expect(restored.unlock).toEqual({ ...DEFAULT_UNLOCK, method: 'TOTP' });
    expect(restored.unlock.totpLastCounter).toBe(NO_COUNTER);
    expect(restored.trackedPeriod).toBeNull();
  });

  test('restoring drops unknown protections and email channels', () => {
    const restored = restoreAppState({
      settings: {
        protections: ['UNINSTALL', 'GUARDIAN_ALERTS', 'SETTINGS_GUARD'],
        alertChannels: [
          { id: 'a', type: 'EMAIL', language: 'de', server: 'smtp.example.org', port: 465 },
          { id: 'b', type: 'NTFY', language: 'de', server: 'https://ntfy.sh', address: 't', deliveredUpTo: 5 },
        ],
      },
    });
    expect(restored.settings.protections).toEqual(['GUARDIAN_ALERTS']);
    expect(restored.settings.alertChannels).toEqual([
      { id: 'b', type: 'NTFY', language: 'de', server: 'https://ntfy.sh', address: 't', secretEncrypted: null, deliveredUpTo: 5 },
    ]);
  });

  test('tracked period knows the trusted time from its clock anchor only in the same boot', () => {
    const p = { startMillis: 0, endMillis: 1, startElapsedMillis: 1_000, startBootId: 2, anchorWallMillis: 50_000 };
    expect(trustedNowMillis(p, 5_000, 2)).toBe(54_000);
    expect(trustedNowMillis(p, 5_000, 3)).toBeNull();
    expect(hasAnchor(p, 2)).toBe(true);
  });

  test('a tracked period stored before the anchor existed loads without one', () => {
    const restored = restoreAppState({ trackedPeriod: { startMillis: 0, endMillis: 1, startElapsedMillis: 1_000, startBootId: 2 } });
    expect(restored.trackedPeriod).toEqual({ startMillis: 0, endMillis: 1, startElapsedMillis: 1_000, startBootId: 2, anchorWallMillis: null });
    expect(hasAnchor(restored.trackedPeriod!, 2)).toBe(false);
    expect(trustedNowMillis(restored.trackedPeriod!, 5_000, 2)).toBeNull();
  });

  test('every rule change needs the code by default (Android 1.2)', () => {
    expect(DEFAULT_SETTINGS.onlyLooseningNeedsCode).toBe(false);
    expect(restoreAppState({ settings: { setupComplete: true } }).settings.onlyLooseningNeedsCode).toBe(false);
  });
});
