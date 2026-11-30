# Unlock & security

The rules are the Android app's (see its `docs/unlock-and-security.md`); this page lists them
briefly and describes the browser differences.

## Guardian code
Chosen during setup by the guardian:
- **Password** – at least 4 characters, stored as PBKDF2-HMAC-SHA256 hash (310 000 iterations,
  `pbkdf2-sha256$iter$salt$hash`, identical to Android).
- **Authenticator app (TOTP)** – RFC 6238, 30 s, 6 digits, ±1 step. Lares shows a QR code and the
  key; the secret is stored only after the guardian entered a matching code, encrypted with the
  browser's device key (see [Architecture](architecture.md#secrets)). Each code works once; codes
  older than the newest step seen are rejected (no replay after setting the clock back).

Secret fields are excluded from autofill and password managers (`autocomplete="off"` plus the
ignore attributes of 1Password, LastPass and Bitwarden).

## Recovery code
20 characters (Crockford Base32, 100 bits), shown once after setting up a code, with **Copy** and
**Save as file**. Stored only as a salted SHA-256 hash. Using it unlocks once, is recorded as a
tamper event, and forces setting up a new code. Setup only completes after the guardian confirms
having stored it.

## Wrong codes
The 3rd wrong code in a row starts a 1-minute waiting time, doubling with every further wrong code
up to 24 hours. A browser restart starts a running waiting time over in full.

## Unlocked mode and pause
- A correct code unlocks for **10 minutes**; every change is allowed. "Lock now" ends it early. The
  first setup ends in unlocked mode, so the first rules can be set up.
- A **pause** (5 min / 15 min / 1 h / custom, started only while unlocked) suspends all blocking and
  keeps running after locking.
- Both end when the **browser restarts** (Android: on reboot).

## Tighten vs. loosen
Like Android 1.2: **every change to rules and groups needs the code by default**
(`UnlockGate.checkRuleChange`); the setting "Only loosening needs the code"
(`AppSettings.onlyLooseningNeedsCode`, changing it needs the code both ways) restores the old
behavior. Creating an empty group stays free. With that setting, adding rules, groups and members,
lowering limits, switching to *always blocked* and switching things on need no code. Removing or
disabling, raising a limit, taking a member out of a group, deleting a group, switching to / from /
between schedules, changing the reset time and changing the guardian code always need it.
**Every schedule change** (create, edit, delete – only unused ones can be deleted) needs the code,
also with "Only loosening". In the UI such a change asks for the code and is applied right after a
correct one.

## Moving to / from the phone
Rules export / import use the Android file format, incl. schedules (import only adds; it needs the
code by default as a rule change, not with "Only loosening" – but always if the file contains new
schedules; a rule with a schedule is exported with `limitMinutesPerDay: null`, so older versions
fall back to "always blocked"). With an
authenticator code, the export can include the TOTP secret encrypted with the recovery code
(`TotpTransfer`, AES-256-GCM, compatible with Android) – checked in both directions with the
Android app's code (see [Development](development.md#compatibility-with-the-android-app)). Taking
over the authenticator code works both ways, as in the Android app:
- **First setup → "Restore from export"** (on the method screen; continues in a tab, since the file
  picker would close the popup): pick the file, enter the old device's recovery code → rules and the
  same authenticator code (and recovery code); setup completes, unlocked for 10 minutes. Without a
  package in the file, or when cancelled, the rules stay imported and a code is set up as usual.
- **Settings → Import rules** with a package that isn't this browser's own: while unlocked, Lares
  asks "Keep current" or "Use the file's" (then the recovery code); while locked, a note says the
  current code stays.

Passwords don't move (only a hash exists).

## Tamper protection in the browser
An extension can't stop the user from disabling or removing it, using a private window, another
profile or another browser. The browser edition therefore:
- **Loose by default:** blocking works as long as the extension runs; the main screen warns while
  Lares isn't allowed in private windows. While unlocked, the guardian can **ignore** that warning
  (after a confirmation; `ignorePrivateWindows`): no warning, and losing private-window access is no
  longer reported. Settings → "Warn about private windows" turns it back on (free; off needs the
  code).
- **Enforced installation (opt-in, documented):** with admin rights on the computer, the extension
  can be force-installed through browser policies – then it can't be disabled or removed by the user:
  - Chrome / Brave / Edge: `ExtensionInstallForcelist` (and `IncognitoModeAvailability` to disable
    private windows).
  - Firefox / Zen: `policies.json` with `ExtensionSettings` → `installation_mode: "force_installed"`
    (and `DisablePrivateBrowsing`).
- **Detection afterwards**, reported through [guardian notifications](notifications.md) – see
  "Tamper detection" below.

## Tamper detection
`core/protection/protectionMonitor.ts`, run by the background script at every start, every 30 s
(alarm) and when permissions change. Events are recorded only while Lares is set up and **locked**
(changes in unlocked mode are the guardian's); the bookkeeping (`storage.local` → `protection`) is
updated always, so nothing done while unlocked is reported later.

| Event | Detected when | Notes |
|---|---|---|
| **Turned off** (`PROTECTION_GAP`, `reason=extension`) | The background script starts with empty session storage although the browser didn't start, install or update (no `runtime.onStartup` / `onInstalled` within 3 s) – the add-on was turned off and on again, or reloaded. Reports the minutes since the last heartbeat (from 1 minute). | Browser restarts, sleep and the normal suspension of the background script are never reported – a browser has no clean-shutdown signal, so gaps within a session can't be told apart from sleep. |
| **Permission lost** (`PERMISSION_REVOKED`) | Website access or "allowed in private windows" was working at the last check and is gone now. | Never granted = setup issue, not tampering. Chrome reloads the add-on when private-window access changes; the permission check still reports it. |
| **Clock changed** (`CLOCK_CHANGED`) | wall clock − monotonic clock moved by more than 2 minutes within a browser session. | Setting the clock back is always caught; setting it forward only while the background script runs (see known weaknesses). |
| **Time zone changed** (`TIMEZONE_CHANGED`) | The system time zone differs from the last check. | |
| **Repeated wrong code**, **recovery code used** | By the unlock logic (see above). | |

Not detectable: uninstalling (nothing runs afterwards; `runtime.setUninstallURL` would need a
server), browser sessions without Lares (other profiles / browsers), and an add-on that stays turned
off – it's reported once it runs again. Enforced installation (above) prevents the first and last.

### Known weaknesses
- The monotonic clock can be advanced by setting the system clock forward while the background
  script is suspended; this can shorten a wrong-code waiting time. Clock-change detection only
  notices it while the background script runs (see above).
- The device key is software-only; a user with access to the browser profile and dev tools could use
  it, but would still need the guardian code to loosen anything through Lares.
