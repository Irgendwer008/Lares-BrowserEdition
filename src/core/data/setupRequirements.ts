// SPDX-License-Identifier: GPL-3.0-or-later
import type { AppSettings } from './appState';

/**
 * Something that keeps blocking / protection from working, shown on the main screen.
 *
 * Browser port: Android's NO_BLOCKING_MODE, ACCESSIBILITY, USAGE_ACCESS, OVERLAY, DEVICE_ADMIN and
 * BATTERY_OPTIMIZATION have no browser equivalent. What an extension needs instead:
 * - HOST_ACCESS: access to all sites for the countdown (optional host permission in Firefox MV3,
 *   revocable by the user in both browsers).
 * - INCOGNITO_ACCESS: allowed in private windows – otherwise a private window bypasses every rule.
 * - SENDING_CONSENT (Firefox): guardian notifications are on with a channel, but the user hasn't
 *   agreed to Lares sending data ("technical and interaction data") – nothing goes out until then.
 */
export type SetupIssue = 'HOST_ACCESS' | 'INCOGNITO_ACCESS' | 'SENDING_CONSENT';

/** false = recommendation (Android: battery optimization). */
export const SETUP_ISSUE_REQUIRED: Readonly<Record<SetupIssue, boolean>> = {
  HOST_ACCESS: false, // only the countdown needs it – blocking works without
  INCOGNITO_ACCESS: true,
  SENDING_CONSENT: true, // the guardian isn't told about tampering without it
};

/** What the user has currently granted in the browser. */
export interface GrantedPermissions {
  readonly hostAccess: boolean;
  readonly incognitoAccess: boolean;
  /** Firefox's data consent for sending guardian notifications (always true in Chrome). */
  readonly sendingConsent: boolean;
}

export const SetupRequirements = {
  /** Everything still missing, all at once . */
  missing(settings: AppSettings, granted: GrantedPermissions): SetupIssue[] {
    const issues: SetupIssue[] = [];
    if (!granted.hostAccess) issues.push('HOST_ACCESS');
    // Not listed once the guardian chose to ignore private windows.
    if (!granted.incognitoAccess && !settings.ignorePrivateWindows) issues.push('INCOGNITO_ACCESS');
    const sending = settings.protections.includes('GUARDIAN_ALERTS') && settings.alertChannels.length > 0;
    if (sending && !granted.sendingConsent) issues.push('SENDING_CONSENT');
    return issues;
  },
};
