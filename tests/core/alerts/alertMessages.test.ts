// SPDX-License-Identifier: GPL-3.0-or-later
import { expect, test } from 'vitest';
import { AlertMessages } from '@/core/alerts/alertMessages';
import type { TamperEvent, TamperEventType } from '@/core/data/tamperLog';

const at = Date.UTC(2027, 0, 15, 14, 5);
const event = (id: number, type: TamperEventType, details: string | null = null): TamperEvent => ({ id, type, timestampMillis: at, details, delivered: false });

test('single event: described in the title, time in the text, browser in the footer', () => {
  const m = AlertMessages.events('en', 'Firefox on Linux', [event(1, 'RECOVERY_CODE_USED')], 'UTC');
  expect(m.title).toBe('Lares: The recovery code was used');
  expect(m.text).toBe('The recovery code was used (1/15/27, 2:05 PM)\n\nBrowser: Firefox on Linux');
});

test('several events: count in the title, bulleted list', () => {
  const m = AlertMessages.events('de', 'Chrome on Windows', [event(1, 'REPEATED_WRONG_CODE', 'failures=3'), event(2, 'CLOCK_CHANGED', 'minutes=-125')], 'UTC');
  expect(m.title).toBe('Lares: 2 Schutz-Ereignisse');
  expect(m.text).toBe(
    '• Der Guardian-Code wurde 3-mal in Folge falsch eingegeben (15.01.27, 14:05)\n• Die Uhr wurde 125 Minuten zurückgestellt (15.01.27, 14:05)\n\nBrowser: Chrome on Windows',
  );
});

test('details and plurals per language', () => {
  const one = (lang: string, e: TamperEvent) => AlertMessages.events(lang, 'x', [e], 'UTC').title;
  expect(one('en', event(1, 'CLOCK_CHANGED', 'minutes=1'))).toBe('Lares: The clock was set forward by 1 minute');
  expect(one('en', event(1, 'CLOCK_CHANGED'))).toBe('Lares: The clock was changed');
  expect(one('fr', event(1, 'PROTECTION_GAP', 'minutes=12'))).toBe('Lares : Lares n’a pas fonctionné pendant 12 minutes alors que le navigateur était utilisé');
  expect(one('fr', event(1, 'PROTECTION_GAP'))).toBe('Lares : Le navigateur a été utilisé sans que Lares fonctionne');
  expect(one('de', event(1, 'TIMEZONE_CHANGED', 'from=Europe/Berlin;to=America/New_York'))).toBe('Lares: Die Zeitzone wurde von Europe/Berlin auf America/New_York geändert');
  expect(one('en-GB', event(1, 'PERMISSION_REVOKED'))).toBe('Lares: A permission of Lares was removed');
  expect(one('en', event(1, 'PERMISSION_REVOKED', 'permission=INCOGNITO_ACCESS'))).toBe('Lares: Lares is no longer allowed in private windows');
  expect(one('de', event(1, 'PERMISSION_REVOKED', 'permission=HOST_ACCESS'))).toBe('Lares: Lares hat den Zugriff auf Websites verloren (Countdown, geteilte Ansicht, Bild-im-Bild)');
  expect(one('en', event(1, 'PROTECTION_GAP', 'minutes=25;reason=extension'))).toBe('Lares: Lares was turned off for 25 minutes');
  expect(one('fr', event(1, 'PROTECTION_GAP', 'minutes=1;reason=extension'))).toBe('Lares : Lares a été désactivé pendant 1 minute');
  expect(one('xx', event(1, 'RECOVERY_CODE_USED'))).toBe('Lares: The recovery code was used'); // unknown → English
});

test('test message', () => {
  expect(AlertMessages.test('fr', 'Firefox on Linux')).toEqual({
    title: 'Lares : message de test',
    text: 'Les notifications de Lares sur « Firefox on Linux » fonctionnent. Tu seras informé ici des tentatives de contournement.',
  });
});
