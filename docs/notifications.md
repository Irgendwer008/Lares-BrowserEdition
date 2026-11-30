# Guardian notifications

Tamper events go to channels the guardian sets up in Settings → Guardian notifications (only while
"Notify guardian" is on). Each channel has its own message language. All connections use HTTPS.
Same as the Android app (its `docs/notifications.md`), except that there is **no email channel** –
extensions can't open the raw connections SMTP needs.

| Channel | Settings | Request |
|---|---|---|
| Telegram | bot token, chat id ("Detect chat ID" reads it via `getUpdates`) | `POST https://api.telegram.org/bot<token>/sendMessage` (JSON) |
| ntfy | server URL (default `https://ntfy.sh`), topic ("Generate random topic"), optional token | `POST <server>` with JSON (`topic`, `title`, `message`, `tags`) |
| Webhook | HTTPS URL, optional bearer token | `POST <url>` with `{"app":"Lares","title":…,"message":…,"timestamp":…}` |
| Matrix | homeserver URL, room id (`!…:server`), access token | `PUT /_matrix/client/v3/rooms/{room}/send/m.room.message/{txnId}` |

## Implementation
- `core/alerts/alertChannels.ts` – channel config / draft, validation (HTTPS, Telegram token and chat
  id formats, Matrix room id).
- `core/alerts/alertChannelRepository.ts` – add (free), edit / delete (need the guardian code); the
  secret is stored encrypted with the device key (`WebCryptoCipher`).
- `core/alerts/alertMessages.ts` – message texts in the channel's language (en / de / fr), with
  plurals via `Intl.PluralRules` and dates via `Intl.DateTimeFormat`. These texts live in code, not in
  `src/locales`, because the browser's i18n API only returns the UI language.
- `core/alerts/alertDelivery.ts` – sends undelivered tamper events: one message per channel (several
  events as a list), a per-channel cursor (`deliveredUpTo`) so a failing channel never causes
  duplicates on the others, an event counts as delivered once every channel has it. Events recorded
  while "Notify guardian" is off (or without channels) are never sent later.
- `platform/networkAlertSender.ts` – `fetch`, HTTPS only, `redirect: 'error'` (credentials never go
  to another host), no cookies, 15 s timeout; `deviceLabel()` names the browser in messages, e.g.
  "Firefox on Linux" (Android: the phone model).
- Background script: delivers when a tamper event is recorded (also from the popup – it listens to
  storage changes) or channels / settings change, and at startup. Failed deliveries are retried with
  an alarm: 30 s, doubling up to 1 hour.

## Permissions
Requests to the services come from the extension. With access to all websites (granted at install in
Chrome, recommended in Firefox) nothing more is needed. Otherwise "Send test message" and "Detect
chat ID" ask for access to that one server; Telegram, ntfy and Matrix also accept cross-origin
requests without it. Saving a channel never asks – in Firefox a permission prompt can close the
popup. If a test fails because the browser blocked the request, the editor says so.

Firefox shows permission prompts below the popup and closes the popup when the prompt is answered.
So the editor keeps its unsaved input in `storage.session` (`popup/channelDraft.ts`: in memory,
cleared on browser restart, not readable by web pages) while it's open; reopening the popup within
15 minutes goes straight back into the editor, with "Sending is allowed now – try again" after a
prompt. Leaving the editor (back, save, delete) forgets the input.

### Firefox: consent to send data
Mozilla counts sending data out of the browser as data transmission, also to services the user set
up. The manifest declares `data_collection_permissions: { required: ['none'], optional:
['technicalAndInteraction'] }` (browser / OS name and what happened to Lares; no websites, no URLs)
and `strict_min_version: 140` (Firefox's built-in consent).
- The user agrees in the install prompt, with "Add notification channel" (asked before anything is
  typed), with "Send test message" / "Detect chat ID" (one prompt together with the server access),
  or with "Agree" on the main screen, which warns while
  notifications are on with a channel but the consent is missing (`SetupIssue` `SENDING_CONSENT`).
- Without the consent nothing is sent (`AlertDelivery` asks `hasSendingConsent()`); pending events
  wait and go out when the consent is given (`permissions.onAdded`). Everything else works without
  it, as Mozilla requires.
- Withdrawing the consent can't be reported to the guardian (that would need sending) – the main
  screen shows the warning instead.
- Chrome has no such consent: `hasSendingConsent()` is always true there.

## Events
Repeated wrong guardian code (3rd wrong code, then every 5th), use of the recovery code, Lares turned
off (with minutes), website or private-window access lost, clock set forward / back (minutes), time
zone changed – see [Unlock & security](unlock-and-security.md#tamper-detection).

## Privacy
A message contains the event, its time and the browser / operating system name. It goes only to the
services the guardian set up – in Firefox only with the user's consent (see above). Nothing goes to
the developers.
