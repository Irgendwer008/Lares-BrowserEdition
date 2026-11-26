# User interface

The whole UI lives in the **toolbar popup** (like Bitwarden) – there is no options page. Where a
popup can't work (file import: the file picker would close it), the same UI opens in a tab
(`popup.html?tab=settings`). The popup is 470 CSS px wide at zoom 0.9 (423 px on screen; browsers allow popups up to 800 × 600 px); tabs use the browser's own zoom. `body` is set to 14 px – Chrome gives extension pages 75 % by default.

## Screens (`entrypoints/popup/`)
| Screen / dialog | Contents | Android |
|---|---|---|
| `SetupScreen` | Welcome → skippable 4-page tour (`setup/TourPage`: what Lares blocks, the three modes, schedules with an example week, the guardian code) → "Over to your guardian" → guardian code method (or "Restore from export", in a tab) → password or authenticator (QR) → recovery code → done. Stage circles at the bottom (`setup/SetupProgress`), the tour as one circle that splits into one numbered circle per page while the tour is shown (no separate page dots); every step has the same height (600 px, longer steps scroll above the pinned circles). Modes: first setup, after the recovery code was used, change from the settings | `SetupScreen` |
| `HomeScreen` | Wordmark, settings button, status card (protection on / unlocked with time left / paused), setup issues (private windows – with "Ignore" while unlocked, after a confirmation – and website access), groups (expandable, usage bar, switch, edit), single rules, "Add" button | `HomeScreen` |
| `AddRuleScreen` | Tabs: templates (as group or single rules, limit), website (+ limit), new group. "Add to group" mode from a group card | `AddRuleScreen` |
| `SettingsScreen` | Guardian code, "Only loosening needs the code", schedules, reset time, countdown, warnings, export / import (+ include authenticator code), notify guardian + notification channels, about, privacy, license, open-source libraries | `SettingsScreen` |
| `ChannelScreen` | Add / edit a guardian notification channel: service, help, fields, message language, test message, detect chat id, random topic, delete | `ChannelEditorScreen` |
| `SchedulesScreen` | Schedule list (summary, who uses it); new / edit opens the week editor in a tab | `SchedulesScreen` |
| `ScheduleEditorScreen` | Week editor in a tab: name, mode outside the windows, 7-day grid (locale's first weekday, "now" line, opens at the current time); hovering an empty spot previews the new window (dashed), click empty = new window, drag over empty time = draw a window (stops at neighbours), click = edit, drag = move (also to another day), drag top / bottom edge = resize – the block snaps to 15 minutes and whole day columns while dragging; save (needs the code), delete (only unused), cancel with confirmation. Opened from the popup, saving / deleting closes the tab and opens the Lares popup again (via the background script; Lares in a tab where the browser doesn't allow that); cancelling just closes it. Pure logic in `lib/scheduleEditing.ts` | `ScheduleEditorScreen` |
| `WindowDialog` | One window: days (several at once – the window stays on its own day while selected, the others get copies; replaces Android's "copy to"), start / end (may cross midnight), mode, minutes, share the timer with timers of the same day (only with one day selected; windows that already share a timer are one option, so joining keeps the whole group together), delete | `WindowDialog` |
| `ModePicker` | Always blocked / daily limit / schedule (dropdown, summary, create / manage) for rules, groups and templates | mode selection |
| `ScheduleState` | "Blocked until 17:00" / "Timer until 17:00" + bar / "Free until 21:00" on the main screen | main-screen state |
| `PrivacyScreen` | Privacy policy (`privacyBody`, same content as `docs/privacy-policy.md`, shorter) | privacy screen |
| `LicensesScreen` | Lares' license (GPL summary + full text from `LICENSE`) or the shipped libraries with version, author, license, links and license text (`lib/licenses.ts`) | license screen, AboutLibraries |
| `TotpTakeOverDialog` | Recovery code entry to take over another device's authenticator code (setup "Restore from export", settings import) | `TotpRestoreDialog` |
| `UnlockDialog` | Code entry with attempts left / waiting time | `UnlockDialog` |
| `PauseDialog` | 5 min / 15 min / 1 h / custom | pause dialog |
| `RuleDialog` | Active switch, limit, add to group / take out of group, remove | rule dialog |
| `GroupDialog` | Name, limit, delete; after creating from the add screen continues with adding members | group dialog |

Navigation state, dialogs, snackbar and the "needs the code → unlock → retry" flow are in
`ui.svelte.ts`. `ui.go()` keeps a short history; `ui.back(fallback)` returns to the previous screen
with its open dialog (schedule list, schedule editor opened from the add screen or a dialog).
Screens with a form (add screen, rule and group dialogs) `keep()` what was entered and `restore()`
it when shown again via `back()`.

## Design system
- **Colors:** the Android app's Material 3 schemes (`ui/theme/Theme.kt`), light and dark following
  the system, as CSS variables in `lib/theme.css` (`--primary`, `--primary-container`,
  `--surface-variant` …). Material You (wallpaper colors) doesn't exist in browsers.
- **Components** (`lib/ui/`): `Button` (filled / tonal / outlined / text), `IconButton`, `Switch`,
  `TextField` (outlined), `TimeField` (time of day as hour / minute number fields in the language's 12 / 24-hour format, AM / PM choice; digits only, 0–23 or 1–12 and 0–59, applied on leaving the field or Enter, ↑ / ↓ step; as an end time `endOfDay` also allows 24:00 with a 24-hour clock – windows ending at midnight show 24:00), `Dialog`, `OptionCard`, `TopBar`, `UsageBar`, `LetterIcon`, `Wordmark`,
  `LaresMark`.
- **Icons:** the Material icons the Android app uses, extracted from its `res/drawable/ic_*.xml`
  (`lib/ui/icons.ts`).
- **Logo:** the serif "Lares" wordmark and "L" mark from the Android vector drawables.
- Matching details: usage pill = `surfaceVariant` track, `primaryContainer` fill (`errorContainer`
  when used up), 18 px high; "Add" = extended FAB in `primaryContainer`; status card in
  `surfaceContainerHighest`; letter icons in template brand colors.

## Errors
Unexpected errors are shown in a red box at the bottom of the popup instead of leaving it blank.
