// SPDX-License-Identifier: GPL-3.0-or-later
import { epochDayOfLocal, isoDate, isoDayOfWeek, MILLIS_PER_DAY, type LocalMillis } from '../time/zonedTime';

/** What applies inside a window, or outside all windows of a schedule. */
export type WindowMode =
  /** Blocked the whole time. */
  | 'BLOCK'
  /** A time budget (ScheduleWindow.minutes / Schedule.outsideMinutes). */
  | 'TIMER'
  /** Not restricted. */
  | 'FREE';
export const WINDOW_MODES: readonly WindowMode[] = ['BLOCK', 'TIMER', 'FREE'];

export const MINUTES_PER_DAY = 24 * 60;
const MINUTES_PER_WEEK = 7 * MINUTES_PER_DAY;
const MINUTE = 60_000;

/**
 * One time window of a [Schedule] on a weekday. It may cross midnight (start + length > 24 h) and
 * then belongs to its start day (e.g. Mon 22:00 for 9 h = Monday night until Tuesday 07:00).
 *
 * `id`: unique within the schedule (references, budgets, editor).
 * `day`: weekday the window starts on (ISO: 1 = Monday … 7 = Sunday).
 * `startMinute`: minute of the day the window starts (0 until 1439).
 * `lengthMinutes`: 1 until 1440.
 * `minutes`: budget for TIMER.
 * `shareGroup`: TIMER windows of the same day with the same value share one budget (that of the
 *   window with the lowest id; the editor keeps them equal).
 */
export interface ScheduleWindow {
  readonly id: number;
  readonly day: number;
  readonly startMinute: number;
  readonly lengthMinutes: number;
  readonly mode: WindowMode;
  readonly minutes: number;
  readonly shareGroup: number | null;
}

export function scheduleWindow(
  id: number,
  day: number,
  startMinute: number,
  lengthMinutes: number,
  mode: WindowMode,
  minutes = 0,
  shareGroup: number | null = null,
): ScheduleWindow {
  return { id, day, startMinute, lengthMinutes, mode, minutes, shareGroup };
}

export function windowEndMinute(w: ScheduleWindow): number {
  return w.startMinute + w.lengthMinutes;
}

const isIntIn = (v: number, min: number, max: number) => Number.isInteger(v) && v >= min && v <= max;

export function isValidWindow(w: ScheduleWindow): boolean {
  return (
    isIntIn(w.day, 1, 7) &&
    isIntIn(w.startMinute, 0, MINUTES_PER_DAY - 1) &&
    isIntIn(w.lengthMinutes, 1, MINUTES_PER_DAY) &&
    isIntIn(w.minutes, 0, MINUTES_PER_DAY) &&
    (w.shareGroup === null || w.mode === 'TIMER')
  );
}

/**
 * Named weekly time table that rules and groups can use instead of "always blocked" / a daily limit:
 * time windows per weekday (`windows`) and what applies outside them (`outside`). "Always blocked"
 * and "daily limit" are the same as a schedule without windows ([ALWAYS_BLOCKED], [dailyLimitSchedule]).
 *
 * `outsideMinutes`: budget for all time outside the windows in one usage period, for TIMER.
 */
export interface Schedule {
  readonly id: number;
  readonly name: string;
  readonly windows: readonly ScheduleWindow[];
  readonly outside: WindowMode;
  readonly outsideMinutes: number;
}

/** Creates a schedule with the Kotlin defaults (no windows, free outside). */
export function createSchedule(
  id: number,
  name: string,
  opts: { windows?: readonly ScheduleWindow[]; outside?: WindowMode; outsideMinutes?: number } = {},
): Schedule {
  return { id, name, windows: opts.windows ?? [], outside: opts.outside ?? 'FREE', outsideMinutes: opts.outsideMinutes ?? 0 };
}

/** "Always blocked" as a schedule. */
export const ALWAYS_BLOCKED: Schedule = createSchedule(0, '', { outside: 'BLOCK' });

/** "Daily limit" as a schedule. */
export function dailyLimitSchedule(minutes: number): Schedule {
  return createSchedule(0, '', { outside: 'TIMER', outsideMinutes: minutes });
}

/**
 * What applies at a moment.
 * `start` / `end`: when it began / ends (local; null: no windows at all – the same forever).
 * `minutes`: budget for TIMER.
 * `budgetKey`: identifies a window budget (schedule, window or shared group, start date); null
 *   for the "outside" time, whose budget is the usage period's (like a daily limit).
 */
export interface Segment {
  readonly mode: WindowMode;
  readonly start: LocalMillis | null;
  readonly end: LocalMillis | null;
  readonly minutes: number;
  readonly budgetKey: string | null;
  readonly window: ScheduleWindow | null;
}

const weekStart = (w: ScheduleWindow) => (w.day - 1) * MINUTES_PER_DAY + w.startMinute;

function overlapsCyclic(a: readonly [number, number], b: readonly [number, number]): boolean {
  for (const shift of [-1, 0, 1]) {
    const bs = b[0] + shift * MINUTES_PER_WEEK;
    const be = b[1] + shift * MINUTES_PER_WEEK;
    if (a[0] < be && bs < a[1]) return true;
  }
  return false;
}

/** Valid windows that don't overlap (also across midnight and from Sunday into Monday). */
export function isValidSchedule(s: Schedule): boolean {
  if (!isIntIn(s.outsideMinutes, 0, MINUTES_PER_DAY) || !s.windows.every(isValidWindow)) return false;
  if (new Set(s.windows.map((w) => w.id)).size !== s.windows.length) return false;
  const intervals = s.windows.map((w) => [weekStart(w), weekStart(w) + w.lengthMinutes] as const);
  for (let i = 0; i < intervals.length; i++) {
    for (let j = i + 1; j < intervals.length; j++) if (overlapsCyclic(intervals[i]!, intervals[j]!)) return false;
  }
  // Shared budgets only between windows of the same day.
  const days = new Map<number, number>();
  for (const w of s.windows) {
    if (w.shareGroup === null) continue;
    const d = days.get(w.shareGroup);
    if (d !== undefined && d !== w.day) return false;
    days.set(w.shareGroup, w.day);
  }
  return true;
}

/** The budget of [window] (shared: the lowest window id of its group decides). */
export function windowBudgetMinutes(s: Schedule, window: ScheduleWindow): number {
  const group = window.shareGroup;
  if (group === null) return window.minutes;
  let lowest: ScheduleWindow | null = null;
  for (const w of s.windows) if (w.shareGroup === group && w.day === window.day && (lowest === null || w.id < lowest.id)) lowest = w;
  return lowest?.minutes ?? window.minutes;
}

/** "7/w3@2026-11-25" (window 3 of schedule 7) or "7/s1@…" (shared timer 1): another schedule never shares it. */
export function scheduleBudgetKey(scheduleId: number, window: ScheduleWindow, startEpochDay: number): string {
  return `${scheduleId}/${window.shareGroup !== null ? `s${window.shareGroup}` : `w${window.id}`}@${isoDate(startEpochDay)}`;
}

const dayStart = (epochDay: number): LocalMillis => epochDay * MILLIS_PER_DAY;

/** Start of the instance of [window] that contains [now], if any (today's or yesterday's). */
function instanceStartCovering(w: ScheduleWindow, now: LocalMillis): LocalMillis | null {
  const today = epochDayOfLocal(now);
  for (let back = 0; back <= 1; back++) {
    const date = today - back;
    if (isoDayOfWeek(date) !== w.day) continue;
    const start = dayStart(date) + w.startMinute * MINUTE;
    if (now >= start && now < start + w.lengthMinutes * MINUTE) return start;
  }
  return null;
}

/** Next start of any window after [now] (null if there are no windows). */
function nextWindowStart(s: Schedule, now: LocalMillis): LocalMillis | null {
  const today = epochDayOfLocal(now);
  let best: LocalMillis | null = null;
  for (const w of s.windows) {
    for (let k = 0; k <= 7; k++) {
      const date = today + k;
      if (isoDayOfWeek(date) !== w.day) continue;
      const t = dayStart(date) + w.startMinute * MINUTE;
      if (t > now) {
        if (best === null || t < best) best = t;
        break;
      }
    }
  }
  return best;
}

/** Last end of any window before [now] (null if there are no windows). */
function previousWindowEnd(s: Schedule, now: LocalMillis): LocalMillis | null {
  const today = epochDayOfLocal(now);
  let best: LocalMillis | null = null;
  for (const w of s.windows) {
    for (let k = -1; k <= 8; k++) {
      const date = today - k;
      if (isoDayOfWeek(date) !== w.day) continue;
      const t = dayStart(date) + windowEndMinute(w) * MINUTE;
      if (t <= now) {
        if (best === null || t > best) best = t;
        break;
      }
    }
  }
  return best;
}

/** What applies at [now] (local time, see LocalMillis / localMillisOf). */
export function segmentAt(s: Schedule, now: LocalMillis): Segment {
  for (const w of s.windows) {
    const start = instanceStartCovering(w, now);
    if (start === null) continue;
    return {
      mode: w.mode,
      start,
      end: start + w.lengthMinutes * MINUTE,
      minutes: windowBudgetMinutes(s, w),
      budgetKey: w.mode === 'TIMER' ? scheduleBudgetKey(s.id, w, epochDayOfLocal(start)) : null,
      window: w,
    };
  }
  return { mode: s.outside, start: previousWindowEnd(s, now), end: nextWindowStart(s, now), minutes: s.outsideMinutes, budgetKey: null, window: null };
}
