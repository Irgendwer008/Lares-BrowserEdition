// SPDX-License-Identifier: GPL-3.0-or-later
// Schedule helpers for the UI (Android: SchedulesScreen.kt helpers).
import { i18n } from '#i18n';
import type { Schedule, WindowMode } from '@/core/policy/schedule';
import { uiLocale } from '@/lib/timeFormat';
import { ui } from './ui.svelte';

/** ISO weekdays (1 = Monday … 7 = Sunday) starting with the locale's first day of the week. */
export function weekDays(locale: string = uiLocale()): number[] {
  let first = 1;
  try {
    const l = new Intl.Locale(locale) as Intl.Locale & { getWeekInfo?: () => { firstDay: number }; weekInfo?: { firstDay: number } };
    first = l.getWeekInfo?.().firstDay ?? l.weekInfo?.firstDay ?? 1;
  } catch {
    // Monday
  }
  return Array.from({ length: 7 }, (_, i) => ((first - 1 + i) % 7) + 1);
}

/** "Mon" / "Monday" / "M" for an ISO weekday. 2024-01-01 was a Monday. */
export function dayName(day: number, style: 'short' | 'long' | 'narrow' = 'short', locale: string = uiLocale()): string {
  return new Intl.DateTimeFormat(locale, { weekday: style }).format(new Date(2024, 0, day));
}

/** "Mon–Fri, Sun" in the order of the locale's week. */
export function dayRanges(days: ReadonlySet<number>): string {
  const order = weekDays();
  const parts: string[] = [];
  for (let i = 0; i < order.length; i++) {
    if (!days.has(order[i]!)) continue;
    let j = i;
    while (j + 1 < order.length && days.has(order[j + 1]!)) j++;
    const first = dayName(order[i]!);
    const last = dayName(order[j]!);
    parts.push(j === i ? first : j === i + 1 ? `${first}, ${last}` : `${first}–${last}`);
    i = j;
  }
  return parts.join(', ');
}

export function modeLabel(mode: WindowMode): string {
  return mode === 'BLOCK' ? i18n.t('scheduleModeBlock') : mode === 'FREE' ? i18n.t('scheduleModeFree') : i18n.t('scheduleModeTimer');
}

function outsideLabel(s: Schedule): string {
  return s.outside === 'TIMER' ? i18n.t('ruleLimitMinutes', s.outsideMinutes) : modeLabel(s.outside);
}

/** Short description, e.g. "4 windows on Mon–Fri · outside: 60 minutes per day". */
export function scheduleSummary(s: Schedule): string {
  if (s.windows.length === 0) return i18n.t('scheduleSummaryNoWindows', [outsideLabel(s)]);
  const days = dayRanges(new Set(s.windows.map((w) => w.day)));
  return i18n.t('scheduleSummary', s.windows.length, [s.windows.length, days, outsideLabel(s)]);
}

/**
 * Opens the week editor for a schedule (null = new) – in a tab, since the popup is too narrow for
 * seven day columns – or, with [listOnly], the schedule list in the popup.
 */
export function openScheduleEditor(id: number | null, listOnly = false): void {
  if (listOnly) {
    ui.go({ name: 'schedules' });
    return;
  }
  if (ui.inTab) {
    ui.go({ name: 'scheduleEditor', scheduleId: id });
    return;
  }
  const url = browser.runtime.getURL(`/popup.html?tab=schedule${id === null ? '' : `&id=${id}`}`);
  void browser.tabs.create({ url }).then(() => window.close());
}

/** "Always blocked" / "30 minutes per day" / "Schedule “School days”" for a rule or group. */
export function modeDescription(limitMinutesPerDay: number | null, scheduleId: number | null | undefined, schedules: readonly Schedule[], perGroup = false): string {
  if (scheduleId != null) return i18n.t('limitScheduleNamed', [schedules.find((s) => s.id === scheduleId)?.name ?? '?']);
  if (limitMinutesPerDay === null) return i18n.t('ruleAlwaysBlocked');
  return perGroup ? i18n.t('groupLimitMinutes', limitMinutesPerDay) : i18n.t('ruleLimitMinutes', limitMinutesPerDay);
}
