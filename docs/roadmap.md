# Status & roadmap

## Works (1.0.0)
- Website rules: always blocked or daily limit; groups with shared limits; templates.
- Blocking engine: block page, early blocking on navigation, time counting for visible pages
  (incl. split view), idle / lock detection, daily reset with monotonic periods.
- Countdown in the last 5 minutes; optional warning notifications.
- Media with sound and picture-in-picture (Chrome) count toward limits, also in the background.
- Setup: password or authenticator app (QR), recovery code (copy / save), first setup ends unlocked;
  "Restore from export" takes over rules and the authenticator code of a phone or another browser.
- Import with an authenticator code: keep the current code or take over the file's (recovery code).
- Unlock dialog with waiting times; unlocked mode (10 min); pause; tighten / loosen rules with
  "enter code and retry".
- Settings: change guardian code, reset time, countdown, warnings, export / import (Android format),
  about, license (GPL full text), open-source libraries with their license texts.
- Setup issues: private windows not allowed (required, can be ignored by the guardian), website
  access (recommended), Firefox's consent to send guardian notifications (required while they're on).
- Guardian notifications: Telegram, ntfy, webhook, Matrix – editor with test message, Telegram
  chat-id detection, random ntfy topic; delivery with per-channel cursor and retries.
- Tamper detection: add-on turned off (minutes), website / private-window access lost, clock and
  time-zone changes – reported to the guardian.
- Privacy policy: screen in the settings (en / de / fr) and `docs/privacy-policy.md` for the stores.
- Android 1.2: schedules (week editor in a tab with drag & drop, shared timers, copy to days; mode
  picker for rules, groups and templates; state on the main screen and block page; export /
  import), code for every rule change with "Only loosening needs the code", the setup tour.
- English, German, French; light and dark.

Checked: 235 unit tests (all core logic, incl. the ported Android tests and schedule editing), type
check, both builds, Mozilla's add-on linter, automated walkthroughs of the popup, end-to-end tests in
Chromium (blocking, schedules, code rule, notifications, tamper detection, import / export) and
rules files exchanged with the Android app's own code in both directions (incl. schedules).

## Next
1. Store releases: addons.mozilla.org ([submission guide](amo-submission.md)), then the Chrome Web
   Store.
2. **Enforced installation guide** – step-by-step policies for Chrome / Firefox / Zen.

## Ideas / later
- Remember already shown warnings across background-script restarts (now they may be shown again).
- `declarativeNetRequest` rules for always-blocked sites (blocking without waking the background
  script).

## Known limits
See [Blocking](blocking.md#known-limits) and
[Unlock & security](unlock-and-security.md#known-weaknesses).
