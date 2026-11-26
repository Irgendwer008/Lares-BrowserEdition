// SPDX-License-Identifier: GPL-3.0-or-later
import type { StateStore } from '../data/appState';
import type { TamperLog } from '../data/tamperLog';
import { Mutex } from '../unlock/mutex';
import type { AlertChannelRepository } from './alertChannelRepository';
import type { AlertSender } from './alertChannels';
import { AlertMessages } from './alertMessages';

/**
 * Delivers undelivered tamper events to every guardian channel (Android: AlertDelivery).
 * - Each channel remembers up to which event it got everything (`deliveredUpTo`), so a failing
 *   channel never causes duplicates on the others; it catches up on its own.
 * - Several pending events go out as one message.
 * - An event counts as delivered once every channel has it.
 * - Events recorded while "Notify guardian" is off (or without channels) are never sent later.
 * - Without the user's consent to sending data (Firefox) nothing is sent: the events wait until
 *   it's given (the caller delivers again then).
 */
export class AlertDelivery {
  private readonly mutex = new Mutex();

  constructor(
    private readonly store: StateStore,
    private readonly tamperLog: TamperLog,
    private readonly channels: AlertChannelRepository,
    private readonly sender: AlertSender,
    /** What the guardian recognizes this browser by, e.g. "Firefox on Linux". */
    private readonly device: () => Promise<string>,
    /** Whether the user agreed to Lares sending data (Firefox's data consent). */
    private readonly consent: () => Promise<boolean> = async () => true,
  ) {}

  /** @return true if nothing is left to send (false = retry later). */
  deliver(): Promise<boolean> {
    return this.mutex.withLock(() => this.deliverLocked());
  }

  private async deliverLocked(): Promise<boolean> {
    const pending = (await this.tamperLog.undelivered()).sort((a, b) => a.id - b.id);
    if (pending.length === 0) return true;
    const settings = (await this.store.current()).settings;
    if (!settings.protections.includes('GUARDIAN_ALERTS') || settings.alertChannels.length === 0) {
      for (const e of pending) await this.tamperLog.markDelivered(e.id);
      return true;
    }
    if (!(await this.consent())) return true; // waits for the consent – no retries meanwhile
    const device = await this.device();
    let allSent = true;
    for (const channel of settings.alertChannels) {
      const events = pending.filter((e) => e.id > channel.deliveredUpTo);
      if (events.length === 0) continue;
      const { title, text } = AlertMessages.events(channel.language, device, events);
      try {
        await this.sender.send(await this.channels.draftOf(channel), title, text);
      } catch {
        allSent = false;
        continue;
      }
      const upTo = Math.max(...events.map((e) => e.id));
      await this.store.update((s) => ({
        ...s,
        settings: {
          ...s.settings,
          alertChannels: s.settings.alertChannels.map((c) => (c.id === channel.id ? { ...c, deliveredUpTo: Math.max(c.deliveredUpTo, upTo) } : c)),
        },
      }));
    }
    const channels = (await this.store.current()).settings.alertChannels;
    const everywhere = channels.length === 0 ? Infinity : Math.min(...channels.map((c) => c.deliveredUpTo));
    for (const e of pending) if (e.id <= everywhere) await this.tamperLog.markDelivered(e.id);
    return allSent;
  }
}
