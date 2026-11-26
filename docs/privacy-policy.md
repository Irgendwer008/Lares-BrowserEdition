# Privacy Policy – Lares for the browser

_Last updated: 2026-11-25 (schedules)_

Lares is a browser extension (Chrome, Firefox and browsers based on them) that blocks distracting
websites. It works entirely in your browser. The same text, shorter, is in the extension under
Settings → Privacy policy (English, German, French).

## What Lares does not do
- No account, no analytics, no advertising, no tracking, no crash reporting services.
- Nothing is sent to the developers. No data is sold. Nothing is shared with third parties – except
  the notification services you set up yourself (see "Network").

## Data stored in the browser
- Your rules (blocked websites, limits, groups, schedules), the time used per rule in the current day
  (and per schedule window),
  settings and a log of protection events (e.g. "clock changed", with time and details such as the
  time zones) are stored only in the extension's local storage in this browser profile.
- Nothing is stored in the browser's sync storage, so nothing is synced to a browser account.
  Removing the extension deletes all of it.
- No browsing history is stored: Lares keeps the time used per rule, not which pages you visited.
- The guardian code is stored only as a salted hash (password, PBKDF2) or encrypted with a key that
  is generated in the browser and can't be exported (authenticator app; AES-GCM, Web Crypto). An
  authenticator code is additionally stored encrypted with the recovery code, so it can be moved to
  another device with the rules export. The recovery code is stored only as a salted hash.
- Code fields ask the browser and password managers not to save or fill them.

## What Lares looks at, and why
| Permission | Use |
|---|---|
| Tabs, web navigation | Read the address of open tabs and of pages about to load, to compare it with your rules and block or count. Processed in the moment; not stored, not sent. |
| Access to websites (all sites) | Run a small script in web pages that shows the countdown before a limit runs out and reports only whether the page is visible (split view) and whether a video is in picture-in-picture. It doesn't read page content. It reacts to the mouse pointer only to move the countdown out of the way; the position isn't stored or sent. |
| Idle state | Whether you are active at the computer (active / idle / locked), to count time only while you use the browser. |
| Alarms | Regular checks and retries of guardian notifications. |
| Notifications | Optional warnings before a limit runs out. |
| Storage | The data listed above. |
| Private windows (if you allow it) | Apply the rules there too. |

Whether a tab plays sound (the browser's speaker indicator) is used to count media that plays in
the background.

## Network
- Lares connects to the internet only to send guardian notifications, and only to the services
  configured in the settings: Telegram, ntfy, Matrix or a webhook URL. Nothing is sent unless such a
  channel is set up. Setting up Telegram can also read the chat id from your bot ("Detect chat ID").
- A notification contains only its text (e.g. a test message or "Lares was turned off for 25
  minutes"), its time and the name of the browser and operating system (e.g. "Firefox on Linux").
  The data processing of the chosen service is subject to that service's own privacy policy.
- In Firefox nothing is sent before you agree to it (Firefox's data consent, "technical and
  interaction data"). You can withdraw the consent in `about:addons` → Lares → Permissions; then no
  notifications are sent, everything else keeps working.
- Channel tokens are stored encrypted with the browser key described above.
- The block page is part of the extension and loads nothing from the internet. Links in Lares
  (source code, open-source libraries) open in a new tab, which loads them like any page.

## Exported files
Exported rule files contain rules, groups and schedules – no tokens, no usage data. If "Include authenticator
code" is on, they also contain the authenticator (TOTP) secret, encrypted with the recovery code
(useless without it), so the same authenticator app works on another device. Never the password.

## Contact
Source code and issues: https://github.com/Irgendwer008/Lares-BrowserEdition
