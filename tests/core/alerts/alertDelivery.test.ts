// SPDX-License-Identifier: GPL-3.0-or-later
import { beforeEach, expect, test } from 'vitest';
import { AlertChannelRepository } from '@/core/alerts/alertChannelRepository';
import { AlertDelivery } from '@/core/alerts/alertDelivery';
import { channelDraft, type AlertSender, type ChannelDraft } from '@/core/alerts/alertChannels';
import { defaultAppState } from '@/core/data/appState';
import { UnlockGate } from '@/core/data/unlockGate';
import { FakeCipher, FakeClock, FakeStateStore, FakeTamperLog } from '../../testing/fakes';

class FakeSender implements AlertSender {
  sent: { to: string; title: string; text: string }[] = [];
  failing = new Set<string>();
  async send(draft: ChannelDraft, title: string, text: string): Promise<void> {
    if (this.failing.has(draft.address)) throw new Error('offline');
    this.sent.push({ to: draft.address, title, text });
  }
  async detectTelegramChatId(): Promise<string> {
    return '1';
  }
}

let store: FakeStateStore;
let log: FakeTamperLog;
let channels: AlertChannelRepository;
let sender: FakeSender;
let delivery: AlertDelivery;

const telegram = (chat: string) => channelDraft('TELEGRAM', { address: chat, secret: '123456:ABCDEFGHIJKLMNOPQRSTUVWX' });

beforeEach(async () => {
  store = new FakeStateStore(defaultAppState({ settings: { protections: ['GUARDIAN_ALERTS'] } }));
  log = new FakeTamperLog();
  channels = new AlertChannelRepository(store, new UnlockGate(store, new FakeClock()), new FakeCipher());
  sender = new FakeSender();
  delivery = new AlertDelivery(store, log, channels, sender, async () => 'Firefox on Linux');
});

test('pending events go to every channel as one message and are marked delivered', async () => {
  await channels.add(telegram('1'));
  await channels.add(telegram('2'));
  await log.record('REPEATED_WRONG_CODE', 'failures=3');
  await log.record('RECOVERY_CODE_USED');
  expect(await delivery.deliver()).toBe(true);
  expect(sender.sent.map((s) => [s.to, s.title])).toEqual([
    ['1', 'Lares: 2 protection events'],
    ['2', 'Lares: 2 protection events'],
  ]);
  expect(await log.undelivered()).toEqual([]);
  expect(await delivery.deliver()).toBe(true);
  expect(sender.sent).toHaveLength(2); // nothing sent twice
});

test('a failing channel catches up later without duplicates on the others', async () => {
  await channels.add(telegram('1'));
  await channels.add(telegram('2'));
  sender.failing.add('2');
  await log.record('RECOVERY_CODE_USED');
  expect(await delivery.deliver()).toBe(false);
  expect(await log.undelivered()).toHaveLength(1); // not on every channel yet

  await log.record('REPEATED_WRONG_CODE', 'failures=3');
  sender.failing.clear();
  expect(await delivery.deliver()).toBe(true);
  expect(sender.sent.map((s) => [s.to, s.title])).toEqual([
    ['1', 'Lares: The recovery code was used'],
    ['1', 'Lares: The guardian code was entered wrong 3 times in a row'],
    ['2', 'Lares: 2 protection events'],
  ]);
  expect(await log.undelivered()).toEqual([]);
});

test('events recorded while notifications are off are never sent', async () => {
  await channels.add(telegram('1'));
  await store.update((s) => ({ ...s, settings: { ...s.settings, protections: [] } }));
  await log.record('RECOVERY_CODE_USED');
  expect(await delivery.deliver()).toBe(true);
  await store.update((s) => ({ ...s, settings: { ...s.settings, protections: ['GUARDIAN_ALERTS'] } }));
  expect(await delivery.deliver()).toBe(true);
  expect(sender.sent).toEqual([]);
});

test('without channels events are dropped', async () => {
  await log.record('RECOVERY_CODE_USED');
  expect(await delivery.deliver()).toBe(true);
  expect(await log.undelivered()).toEqual([]);
});

test('without the sending consent nothing goes out – the events wait for it', async () => {
  let consent = false;
  delivery = new AlertDelivery(store, log, channels, sender, async () => 'Firefox on Linux', async () => consent);
  await channels.add(telegram('1'));
  await log.record('RECOVERY_CODE_USED');
  expect(await delivery.deliver()).toBe(true); // no retries while waiting
  expect(sender.sent).toEqual([]);
  expect(await log.undelivered()).toHaveLength(1);
  consent = true;
  expect(await delivery.deliver()).toBe(true);
  expect(sender.sent.map((s) => s.to)).toEqual(['1']);
  expect(await log.undelivered()).toEqual([]);
});
