// SPDX-License-Identifier: GPL-3.0-or-later
import type { GrantedPermissions } from '@/core/data/setupRequirements';

type Permissions = Parameters<typeof browser.permissions.request>[0];

/** Host access the countdown content script needs (optional in Firefox MV3, granted at install in Chrome). */
export const HOST_ORIGINS = ['http://*/*', 'https://*/*'];

export const isFirefox = import.meta.env.FIREFOX;

/**
 * Firefox's data consent (manifest `data_collection_permissions`, optional): guardian notifications
 * send technical data (browser / OS name, what happened to Lares) to the user's own services, which
 * Mozilla's policies count as data transmission – it needs the user's opt-in. Chrome has no such
 * consent. The typings don't know `data_collection` yet.
 */
export const SENDING_CONSENT = { data_collection: ['technicalAndInteraction'] } as unknown as Permissions;

/** Whether the user agreed to Lares sending data (always true in Chrome). */
export async function hasSendingConsent(): Promise<boolean> {
  if (!isFirefox) return true;
  return browser.permissions.contains(SENDING_CONSENT).catch(() => false);
}

/**
 * Asks for the sending consent; with [origin] also for access to that server (one prompt). Must be
 * called right in a click handler. Firefox may close the popup for the prompt – the grant still
 * counts.
 */
export function requestSendingConsent(origin: string | null = null): Promise<boolean> {
  const wanted = { ...(isFirefox ? SENDING_CONSENT : {}), ...(origin ? { origins: [origin] } : {}) } as Permissions;
  if (Object.keys(wanted).length === 0) return Promise.resolve(true);
  return browser.permissions.request(wanted).catch(() => false);
}

export async function grantedPermissions(): Promise<GrantedPermissions> {
  const [hostAccess, incognitoAccess, sendingConsent] = await Promise.all([
    browser.permissions.contains({ origins: HOST_ORIGINS }).catch(() => false),
    browser.extension.isAllowedIncognitoAccess().catch(() => false),
    hasSendingConsent(),
  ]);
  return { hostAccess, incognitoAccess, sendingConsent };
}

/** Must be called from a user gesture. */
export function requestHostAccess(): Promise<boolean> {
  return browser.permissions.request({ origins: HOST_ORIGINS });
}

export const ADDONS_URL = 'about:addons';

/**
 * Opens the page where the user can allow private windows: Chrome's extension details, Firefox's
 * add-ons manager. Firefox normally refuses to let extensions open about: pages – then the address
 * is copied so the user can paste it.
 * @return 'opened', or 'copied' if the page couldn't be opened.
 */
export async function openExtensionDetails(): Promise<'opened' | 'copied'> {
  const url = isFirefox ? ADDONS_URL : `chrome://extensions/?id=${browser.runtime.id}`;
  try {
    await browser.tabs.create({ url });
    return 'opened';
  } catch {
    await navigator.clipboard.writeText(url);
    return 'copied';
  }
}
