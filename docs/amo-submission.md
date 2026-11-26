# Publishing on addons.mozilla.org (AMO)

What a submission needs, based on Mozilla's Extension Workshop (add-on policies, source code
submission, listing guide, distribution agreement), as of November 2026. Mozilla's revised policies
and distribution agreement take effect on 1 December 2026 – re-read them before the first upload.

## Once
- A Mozilla account (no disposable email address) with two-factor sign-in, logged in at
  https://addons.mozilla.org/developers/ with a display name.
- Accept the Firefox Add-on Distribution Agreement and the Add-on Policies at the first upload.

## Every release
1. Version raised in `package.json`, [release checklist](release-checklist.md) done.
2. `npm run zip:firefox` → `.output/lares-browser-<version>-firefox.zip` (the add-on) and
   `.output/lares-browser-<version>-sources.zip` (the source code for the review).
3. Developer Hub → Submit a New Add-on → "On this site" (listed) → upload the add-on zip, platforms:
   **desktop only** (Lares isn't made for Firefox for Android).
4. "Do you need to submit source code?" → **Yes**, upload the sources zip (the build is bundled and
   minified by Vite).
5. Paste the notes for reviewers below (adjust the version numbers).
6. First upload only: fill in the listing (below), license **GPL-3.0-or-later**, privacy policy =
   the text of [privacy-policy.md](privacy-policy.md), support site
   https://github.com/Irgendwer008/Lares-BrowserEdition/issues plus a support email address.

## What the manifest declares
- `data_collection_permissions: { required: ['none'], optional: ['technicalAndInteraction'] }`:
  nothing goes to the developers; guardian notifications (optional, to services the user sets up)
  send the browser / OS name and what happened to Lares. Nothing is sent without the consent, the
  rest works without it ([notifications](notifications.md#firefox-consent-to-send-data)).
  Mozilla's documents don't cover user-configured services explicitly – if a reviewer sees it
  differently, ask on Mozilla's add-ons forum (https://discourse.mozilla.org/c/add-ons/35).
- `strict_min_version: 140.0` – Firefox's built-in data consent. The linter's note
  `KEY_FIREFOX_ANDROID_UNSUPPORTED_BY_MIN_VERSION` is about Firefox for Android and can be ignored
  (desktop only).
- Access to all websites, `tabs`, `webNavigation`, `idle`, `alarms`, `notifications`, `storage` –
  reasons in the notes below.

## Notes for reviewers (paste and adjust)

```text
Lares blocks distracting websites – always, after a daily time limit or by a weekly schedule.
Loosening a rule needs a "guardian code" (a password or authenticator code held by a trusted
person). Source: https://github.com/Irgendwer008/Lares-BrowserEdition (GPL-3.0-or-later), port of
the Android app https://github.com/Irgendwer008/Lares.

BUILD
- Ubuntu 24.04 works; built with Node.js 26.13.1 / npm 11.20.0 (Node 22 or newer is required by
  WXT; Node 24 works too).
- Unzip the sources, then:  npm ci && npm run build:firefox
- Output: .output/firefox-mv3 (identical to the submitted package). npm ci runs "wxt prepare"
  automatically (postinstall).
- Tools: WXT 0.21 (Vite) and Svelte 5. Unmodified npm libraries in the bundle: svelte, uqr (QR code
  for the authenticator setup), @wxt-dev/browser, @wxt-dev/i18n – versions in package-lock.json.

TESTING
1. Install, open the toolbar popup. Setup: "Continue" → "Skip tour" → "Let’s start" → choose "Password" → enter a
   password twice → note the recovery code → finish. Lares starts unlocked for 10 minutes.
2. "Add" → website example.com → "Always blocked" → Add. Open https://example.com → the Lares block
   page appears.
3. Add wikipedia.org with a daily limit of 1 minute → a countdown appears on the page; after the
   minute the page is blocked.
4. "Lock now" on the main screen: changes now ask for the password from step 1.

PERMISSIONS
- Access to all websites: blocking any site the user adds, the countdown before a limit runs out
  (content script), and reporting which tab is visible (split view) so only visible pages count.
  No page content is read or stored.
- tabs, webNavigation: see which site a tab shows, block it before it loads.
- idle: stop counting time after 5 minutes without input.
- alarms: wake the background script for limits, daily resets and retries.
- notifications: "5 minutes left" warnings.
- storage: rules, settings and usage counters, locally.

DATA
Nothing is sent to the developers. Optional "guardian notifications" send a short text (e.g. "Lares
was turned off for 25 minutes", plus the browser / OS name, no websites) to a service the user
configures (Telegram, ntfy, Matrix or their own webhook) – declared as optional
technicalAndInteraction data; nothing is sent without that consent.

LINTER WARNINGS
- UNSAFE_VAR_ASSIGNMENT (innerHTML): Svelte's compiled template code and {@html} of the SVG QR code
  that uqr generates locally from the authenticator secret – no remote or user-typed HTML.
- KEY_FIREFOX_ANDROID_UNSUPPORTED_BY_MIN_VERSION: desktop only.

Lares can't prevent its own removal – disabling or removing it stays possible in about:addons; it
can only tell the guardian afterwards (if notifications are set up).
```

## Listing

Categories (max. 2): **Productivity**, **Privacy & Security** (or "Other"). Icon: `public/icon/64.png`
(also 32 / 128). Screenshots: 1280×800 (1.6:1) – e.g. the main screen with rules, the block page,
the week editor, the setup's guardian step; shown at full size, so a zoomed browser window works
better than a tiny popup.

### English
**Name:** Lares

**Summary** (max. 250 characters):
> Block distracting websites – always, after a daily time limit or by a weekly schedule. Loosening
> a rule needs a code that only a trusted person knows. Open source, no account, no tracking.

**Description:**
> Lares helps you stay away from distracting websites. Choose how each site is limited:
>
> - **Always blocked**
> - **Daily time limit** – e.g. 30 minutes a day, shared across a group of sites if you like
> - **Schedule** – a weekly timetable with blocked times and time budgets
>
> **The guardian code.** Making rules stricter is always possible. Loosening them – removing a
> site, raising a limit, pausing – needs a code that only your *guardian* knows: a trusted person
> who sets a password or an authenticator app. When you set the code yourself, it simply adds a
> moment to think before giving in.
>
> **Guardian notifications (optional).** Lares can tell your guardian when it was turned off or
> the code was entered wrong several times – through Telegram, ntfy, Matrix or a webhook you set up.
>
> **Also:** a countdown on the page before a limit runs out, counting in split view and for
> background video, a recovery code, templates and groups, backups compatible with the Lares
> Android app, English / German / French, light and dark mode.
>
> **What Lares can't do:** a browser extension can always be turned off or removed in the add-ons
> manager. Lares notices it afterwards and can tell your guardian, but it can't prevent it.
>
> **Privacy:** no account, no analytics, no ads. Everything stays in your browser; nothing is sent
> to the developers. Guardian notifications go only to the services you set up, and only after you
> agree in Firefox.
>
> Free software (GPL-3.0-or-later): https://github.com/Irgendwer008/Lares-BrowserEdition

### Deutsch
**Zusammenfassung:**
> Sperrt ablenkende Websites – immer, nach einem Tageslimit oder nach Wochenplan. Lockern braucht
> einen Code, den nur eine Vertrauensperson kennt. Open Source, kein Konto, kein Tracking.

**Beschreibung:**
> Lares hilft dir, ablenkende Websites zu meiden. Du wählst für jede Seite, wie sie begrenzt wird:
>
> - **Immer gesperrt**
> - **Tageslimit** – z. B. 30 Minuten am Tag, auf Wunsch geteilt in einer Gruppe von Seiten
> - **Zeitplan** – ein Wochenplan mit Sperrzeiten und Zeitbudgets
>
> **Der Guardian-Code.** Strenger machen geht immer. Lockern – eine Seite entfernen, ein Limit
> erhöhen, pausieren – braucht einen Code, den nur dein *Guardian* kennt: eine Vertrauensperson,
> die ein Passwort oder eine Authenticator-App einrichtet. Setzt du den Code selbst, gibt er dir
> einen Moment zum Nachdenken, bevor du nachgibst.
>
> **Guardian-Benachrichtigungen (optional).** Lares kann deinem Guardian Bescheid geben, wenn es
> ausgeschaltet oder der Code mehrmals falsch eingegeben wurde – über Telegram, ntfy, Matrix oder
> einen Webhook, den du einrichtest.
>
> **Außerdem:** ein Countdown auf der Seite, bevor ein Limit abläuft, Zählen in der geteilten
> Ansicht und bei Videos im Hintergrund, ein Wiederherstellungscode, Vorlagen und Gruppen,
> Sicherungen kompatibel mit der Lares-Android-App, Deutsch / Englisch / Französisch, helles und
> dunkles Design.
>
> **Was Lares nicht kann:** Eine Browser-Erweiterung lässt sich in der Add-on-Verwaltung immer
> ausschalten oder entfernen. Lares bemerkt das danach und kann deinem Guardian Bescheid geben,
> aber es nicht verhindern.
>
> **Datenschutz:** kein Konto, keine Statistiken, keine Werbung. Alles bleibt in deinem Browser;
> nichts geht an die Entwickler. Guardian-Benachrichtigungen gehen nur an die Dienste, die du
> einrichtest, und in Firefox erst nach deiner Zustimmung.
>
> Freie Software (GPL-3.0-or-later): https://github.com/Irgendwer008/Lares-BrowserEdition

### Français
**Résumé :**
> Bloque les sites qui te distraient – toujours, après une limite quotidienne ou selon un planning
> hebdomadaire. Assouplir une règle demande un code que seule une personne de confiance connaît.
> Open source, sans compte, sans pistage.

**Description :**
> Lares t’aide à rester loin des sites qui te distraient. Pour chaque site, tu choisis la limite :
>
> - **Toujours bloqué**
> - **Limite quotidienne** – p. ex. 30 minutes par jour, partagée entre plusieurs sites si tu veux
> - **Planning** – un emploi du temps hebdomadaire avec des plages bloquées et des budgets de temps
>
> **Le code du gardien.** Rendre les règles plus strictes est toujours possible. Les assouplir –
> retirer un site, augmenter une limite, faire une pause – demande un code que seul ton *gardien*
> connaît : une personne de confiance qui définit un mot de passe ou une application
> d’authentification. Si tu définis le code toi-même, il t’accorde un moment de réflexion avant de
> céder.
>
> **Notifications au gardien (facultatives).** Lares peut prévenir ton gardien quand il a été
> désactivé ou que le code a été mal saisi plusieurs fois – via Telegram, ntfy, Matrix ou un
> webhook que tu configures.
>
> **Et aussi :** un compte à rebours sur la page avant la fin d’une limite, le comptage en vue
> partagée et pour les vidéos en arrière-plan, un code de récupération, des modèles et des groupes,
> des sauvegardes compatibles avec l’application Android Lares, anglais / allemand / français,
> thèmes clair et sombre.
>
> **Ce que Lares ne peut pas faire :** une extension peut toujours être désactivée ou supprimée
> dans le gestionnaire de modules. Lares le remarque ensuite et peut prévenir ton gardien, mais ne
> peut pas l’empêcher.
>
> **Vie privée :** pas de compte, pas de statistiques, pas de publicité. Tout reste dans ton
> navigateur ; rien n’est envoyé aux développeurs. Les notifications au gardien ne vont qu’aux
> services que tu configures, et dans Firefox seulement après ton accord.
>
> Logiciel libre (GPL-3.0-or-later) : https://github.com/Irgendwer008/Lares-BrowserEdition
