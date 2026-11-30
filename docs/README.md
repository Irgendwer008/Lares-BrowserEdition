# Lares for the browser – documentation

Lares for the browser is the browser-extension edition of the
[Lares Android app](https://github.com/Irgendwer008/Lares): it blocks distracting websites, always or
after a daily time limit. Tightening is always possible; loosening needs a code that only a trusted
person – the **guardian** – knows.

The Android app's [docs](https://github.com/Irgendwer008/Lares/tree/main/docs) remain the product
spec. These pages describe the browser edition and where it differs.

| Page | Contents |
|---|---|
| [Development](development.md) | Setup, commands, loading the extension in Zen / Firefox / Chrome / Brave, debugging, tests |
| [Architecture](architecture.md) | Project layout, layers, data model, storage, how the pieces talk |
| [Blocking](blocking.md) | How pages are detected, blocked and counted; split view; countdown; known limits |
| [Unlock & security](unlock-and-security.md) | Guardian code, recovery code, unlocked mode, pause, tamper protection |
| [Guardian notifications](notifications.md) | Telegram, ntfy, webhook, Matrix: setup, delivery, retries, permissions |
| [User interface](ui.md) | Popup screens, design system, how it maps to the Android app |
| [Localization](localization.md) | Languages, message files, rules |
| [Decisions](decisions.md) | Browser-specific design decisions and their reasons |
| [Status & roadmap](roadmap.md) | What works, what's missing, known limits |
| [Release checklist](release-checklist.md) | Manual test pass in Firefox / Zen before a release |
| [Publishing on addons.mozilla.org](amo-submission.md) | Submission steps, build notes and notes for reviewers, listing texts |
| [Privacy policy](privacy-policy.md) | What is stored, what is read and why, what is sent – for users and store listings |

## Status
Version 1.0.0, the first release – feature parity with the Android app up to its version 1.2
(minus Android-only features): blocking always, after a daily limit or by a schedule, groups,
templates, guardian code (password / authenticator), recovery code, unlocked mode, pause, settings,
rules export / import (Android-compatible), guardian notifications and tamper detection. See
[roadmap](roadmap.md).
