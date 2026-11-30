# Release checklist – manual test in Firefox / Zen

Most of Lares is covered by unit tests and automated walkthroughs in Chromium. The points below
behave differently in Firefox-based browsers or can't be automated there – check them by hand in
Zen (or Firefox) before every release. Use a **separate profile** (`about:profiles`).

## Preparation
- [ ] Version in `package.json` raised (Firefox caches an add-on's texts per version – a new
      version also makes new texts show up).
- [ ] `npm test`, `npm run check`, `npm run build:firefox` pass; `npx web-ext lint -s .output/firefox-mv3`
      reports no errors.
- [ ] `npm run zip:firefox`, then load `.output/lares-browser-<version>-firefox.zip` via
      `about:debugging#/runtime/this-firefox` → "Load Temporary Add-on…".
- [ ] `about:addons` → Lares → Permissions: allow access to all websites; "Run in Private Windows":
      leave **off** for now (tested below).

## 1. Setup
- [ ] Setup starts (welcome → tour with 4 numbered circles → guardian → code). All texts are filled
      in (no empty buttons or labels), all steps have the same height.
- [ ] Set up a **password**, copy / save the recovery code, finish. The main screen shows
      "Unlocked · 9:59 left".

## 2. Private windows
- [ ] The main screen warns "Private windows aren't blocked". "Open add-ons page" opens
      `about:addons`, or says the address was copied (then paste it).
- [ ] While unlocked: "Ignore" → confirmation → the warning disappears. Settings → "Warn about
      private windows" back on → warning is back.
- [ ] Allow Lares in private windows in `about:addons`; the warning disappears after reopening the
      popup.

## 3. Blocking and counting
- [ ] Add `example.com` as always blocked → opening it shows the Lares block page.
- [ ] Add a site with a **2-minute** limit (e.g. `wikipedia.org`), use it: the usage bar grows,
      the countdown appears in the page's top-right corner and moves away from the mouse pointer;
      after 2 minutes the page is blocked ("The daily limit is used up…").
- [ ] **Split view (Zen):** a limited site in one half and another site in the other – the
      limited site's time still counts while the other half is focused.
- [ ] **Background media:** play a video with sound on a limited site, switch to another tab –
      its usage bar keeps growing. Muted: it doesn't.
- [ ] Private window (now allowed): a blocked site is blocked there too.

## 4. Schedules
- [ ] Settings → Schedules → "New schedule": the week editor opens in a tab.
- [ ] Hovering an empty spot shows the dashed preview; dragging draws a window; dragging a window
      moves it (snaps to 15 minutes / day columns); dragging an edge resizes it.
- [ ] Window dialog: several days selectable, time as number fields (try 25, 24:30, 24:00),
      a timer shared with two existing windows keeps all three together ("· A").
- [ ] **Save works** (no "DataCloneError"), the tab closes and the Lares popup opens again (or
      Lares opens in a tab).
- [ ] Give a site that schedule with a "Full block" window covering now: the main screen shows
      "Blocked until …", the site shows "Blocked by its schedule right now. Available again at …".
- [ ] "Manage schedules" from the add screen and back: the add screen keeps the website and mode.

## 5. Guardian code
- [ ] "Lock now"; adding a website asks for the code, then adds it. Wrong code 3× → waiting time.
- [ ] Settings → "Only loosening needs the code" on (needs the code): adding works without it.
- [ ] Moving a rule with used time into a new group (rule dialog): the group's bar starts at the
      used time, not at 0.

## 6. Guardian notifications and tamper detection
- [ ] Settings → "Notify guardian" on, add a channel (e.g. ntfy with a random topic, subscribed
      in the ntfy app or https://ntfy.sh/&lt;topic&gt;), "Send test message" arrives.
- [ ] Lock Lares, enter a wrong code 3× → the guardian gets "The guardian code was entered wrong
      3 times in a row".
- [ ] While locked: turn Lares **off** in `about:addons` for 2–3 minutes, then on → the guardian
      gets "Lares was turned off for 2 minutes" (or 3).
- [ ] While locked: remove the private-window permission → "Lares is no longer allowed in private
      windows".
- [ ] Restart Zen normally → **no** "turned off" message.
- [ ] Data consent: `about:addons` → Lares → Permissions → turn off the data sharing ("technical and
      interaction data") → the main screen warns "Guardian notifications can't be sent"; a wrong
      code 3× sends nothing. "Agree" → the waiting message arrives.
- [ ] Without the consent: "Add notification channel" asks for it first. Type a channel, "Send test
      message" (consent or server access prompt closes the popup) → reopening Lares shows the editor
      with everything typed so far.

## 7. Import / export
- [ ] Export rules → the file downloads. Import a phone export (Settings → Import, opens in a
      tab): rules, groups, schedules arrive; with an authenticator code the take-over dialog
      appears while unlocked.

## 8. Languages and looks
- [ ] Zen in German (or French): texts translated, times in 24-hour format, nothing cut off.
- [ ] Dark mode: popup, block page and week editor readable.
