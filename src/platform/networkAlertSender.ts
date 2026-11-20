// SPDX-License-Identifier: GPL-3.0-or-later
import { trimDraft, type AlertSender, type ChannelDraft } from '@/core/alerts/alertChannels';

const TIMEOUT_MILLIS = 15_000;

/**
 * Sends guardian notifications over HTTPS (Android: NetworkAlertSender). HTTPS only, redirects are
 * refused (credentials never go to another host), 15 s timeout. See docs/notifications.md.
 */
export class NetworkAlertSender implements AlertSender {
  async send(draft: ChannelDraft, title: string, text: string): Promise<void> {
    const d = trimDraft(draft);
    const bearer: Record<string, string> = d.secret ? { Authorization: `Bearer ${d.secret}` } : {};
    switch (d.type) {
      case 'TELEGRAM':
        await request('POST', `https://api.telegram.org/bot${d.secret}/sendMessage`, { chat_id: d.address, text: `${title}\n\n${text}` });
        return;
      case 'NTFY':
        // JSON publishing (POST to the server root): unlike the Title header it supports UTF-8.
        await request('POST', d.server, { topic: d.address, title, message: text, tags: ['lock'] }, bearer);
        return;
      case 'WEBHOOK':
        await request('POST', d.server, { app: 'Lares', title, message: text, timestamp: Date.now() }, bearer);
        return;
      case 'MATRIX':
        await request(
          'PUT',
          `${d.server}/_matrix/client/v3/rooms/${encodeURIComponent(d.address)}/send/m.room.message/${crypto.randomUUID()}`,
          { msgtype: 'm.text', body: `${title}\n\n${text}` },
          bearer,
        );
        return;
    }
  }

  async detectTelegramChatId(botToken: string): Promise<string> {
    const response = JSON.parse(await request('GET', `https://api.telegram.org/bot${botToken.trim()}/getUpdates`)) as {
      result?: { message?: { chat?: { id?: number } }; channel_post?: { chat?: { id?: number } } }[];
    };
    for (const update of [...(response.result ?? [])].reverse()) {
      const id = (update.message ?? update.channel_post)?.chat?.id;
      if (typeof id === 'number') return String(id);
    }
    throw new Error('no message found');
  }
}

/** @return the response body; throws for non-2xx responses, redirects or non-HTTPS URLs. */
async function request(method: string, url: string, json?: unknown, headers: Record<string, string> = {}): Promise<string> {
  if (!url.toLowerCase().startsWith('https://')) throw new Error('HTTPS required');
  const response = await fetch(url, {
    method,
    headers: json === undefined ? headers : { ...headers, 'Content-Type': 'application/json; charset=utf-8' },
    body: json === undefined ? undefined : JSON.stringify(json),
    redirect: 'error',
    credentials: 'omit',
    cache: 'no-store',
    signal: AbortSignal.timeout(TIMEOUT_MILLIS),
  });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return response.text();
}

/** The origin pattern to request host access for (so the browser allows the request), or null. */
export function channelOrigin(draft: ChannelDraft): string | null {
  const url = draft.type === 'TELEGRAM' ? 'https://api.telegram.org' : draft.server.trim();
  try {
    const u = new URL(url);
    return u.protocol === 'https:' ? `https://${u.host}/*` : null;
  } catch {
    return null;
  }
}

/** What the guardian recognizes this browser by, e.g. "Firefox on Linux" (Android: phone model). */
export async function deviceLabel(): Promise<string> {
  let browserName = 'Browser';
  try {
    const info = await (browser.runtime as unknown as { getBrowserInfo?: () => Promise<{ name: string }> }).getBrowserInfo?.();
    if (info?.name) browserName = info.name;
    else {
      const brands = (navigator as Navigator & { userAgentData?: { brands: { brand: string }[] } }).userAgentData?.brands ?? [];
      const brand = brands.map((b) => b.brand).find((b) => !/not.?a.?brand|chromium/i.test(b)) ?? brands.find((b) => /chromium/i.test(b.brand))?.brand;
      if (brand) browserName = brand;
    }
  } catch {
    // keep the generic name
  }
  const os = (await browser.runtime.getPlatformInfo().catch(() => null))?.os;
  const osName: Record<string, string> = { win: 'Windows', mac: 'macOS', linux: 'Linux', cros: 'ChromeOS', android: 'Android', openbsd: 'OpenBSD', fuchsia: 'Fuchsia' };
  return os && osName[os] ? `${browserName} on ${osName[os]}` : browserName;
}
