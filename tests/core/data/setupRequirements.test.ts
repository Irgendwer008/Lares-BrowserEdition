// SPDX-License-Identifier: GPL-3.0-or-later
import { expect, test } from 'vitest';
import { DEFAULT_SETTINGS } from '@/core/data/appState';
import { SETUP_ISSUE_REQUIRED, SetupRequirements } from '@/core/data/setupRequirements';

test('lists every missing browser permission at once', () => {
  expect(SetupRequirements.missing(DEFAULT_SETTINGS, { hostAccess: false, incognitoAccess: false, sendingConsent: true })).toEqual(['HOST_ACCESS', 'INCOGNITO_ACCESS']);
  expect(SetupRequirements.missing(DEFAULT_SETTINGS, { hostAccess: true, incognitoAccess: false, sendingConsent: true })).toEqual(['INCOGNITO_ACCESS']);
  expect(SetupRequirements.missing(DEFAULT_SETTINGS, { hostAccess: true, incognitoAccess: true, sendingConsent: true })).toEqual([]);
  expect(SETUP_ISSUE_REQUIRED.HOST_ACCESS).toBe(false);
});

test('ignored private windows are no setup issue and no longer watched', async () => {
  const { PermissionWatch } = await import('@/core/protection/protectionChecks');
  const ignoring = { ...DEFAULT_SETTINGS, ignorePrivateWindows: true };
  expect(SetupRequirements.missing(ignoring, { hostAccess: true, incognitoAccess: false, sendingConsent: true })).toEqual([]);
  expect(PermissionWatch.needed(ignoring)).toEqual(new Set(['HOST_ACCESS']));
});

test('guardian notifications with a channel but without the sending consent are a setup issue', () => {
  const granted = { hostAccess: true, incognitoAccess: true, sendingConsent: false };
  expect(SetupRequirements.missing(DEFAULT_SETTINGS, granted)).toEqual([]); // notifications off
  const channel = { id: 'c', type: 'NTFY', address: 'topic', language: 'en', deliveredUpTo: 0 } as never;
  const sending = { ...DEFAULT_SETTINGS, protections: ['GUARDIAN_ALERTS'], alertChannels: [channel] } as typeof DEFAULT_SETTINGS;
  expect(SetupRequirements.missing({ ...sending, alertChannels: [] }, granted)).toEqual([]); // no channel yet
  expect(SetupRequirements.missing(sending, granted)).toEqual(['SENDING_CONSENT']);
  expect(SetupRequirements.missing(sending, { ...granted, sendingConsent: true })).toEqual([]);
});
