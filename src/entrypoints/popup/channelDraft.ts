// SPDX-License-Identifier: GPL-3.0-or-later
import type { ChannelDraft } from '@/core/alerts/alertChannels';

/**
 * The channel editor's unsaved input, kept while the editor is open. Firefox closes the popup for a
 * permission prompt (server access, consent to send data) – reopening the popup soon after goes
 * straight back to the editor with everything typed so far.
 * Kept in `storage.session`: in memory only, cleared when the browser closes, not readable by web
 * pages – the input may contain a token.
 */
export interface PendingChannel {
  readonly channelId: string | null;
  /** null: the editor was about to open (consent asked on "Add channel"), nothing typed yet. */
  readonly draft: ChannelDraft | null;
  /** A permission prompt was opened – after it, the editor says what to do next. */
  readonly asked: boolean;
  readonly savedAt: number;
}

const KEY = 'pendingChannel';
/** Older input is dropped: reopening Lares much later should start on the main screen. */
const MAX_AGE_MILLIS = 15 * 60_000;

export function keepChannel(pending: Omit<PendingChannel, 'savedAt'>): Promise<void> {
  // JSON round trip: the draft may be a Svelte state proxy, which storage can't clone.
  return browser.storage.session.set({ [KEY]: JSON.parse(JSON.stringify({ ...pending, savedAt: Date.now() })) }).catch(() => {});
}

export function forgetChannel(): Promise<void> {
  return browser.storage.session.remove(KEY).catch(() => {});
}

/** The input to continue with, if it's recent. */
export async function pendingChannel(): Promise<PendingChannel | null> {
  const items = (await browser.storage.session.get(KEY).catch(() => ({}))) as { [KEY]?: PendingChannel };
  const pending = items[KEY];
  if (!pending || Date.now() - pending.savedAt > MAX_AGE_MILLIS) return null;
  return pending;
}
