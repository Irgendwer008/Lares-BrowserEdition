// SPDX-License-Identifier: GPL-3.0-or-later
// Pure editing logic of the schedule week editor (Android: SchedulesScreen.kt helpers + applyWindow).
import { isValidSchedule, MINUTES_PER_DAY, scheduleWindow, windowEndMinute, type Schedule, type ScheduleWindow, type WindowMode } from '@/core/policy/schedule';

export const SNAP_MINUTES = 15;
export const DEFAULT_LENGTH = 60;
export const DEFAULT_MINUTES = 30;
export const MAX_NAME = 40;

/** Rounds to 15 minutes ([floor]: down, e.g. for the clicked spot). */
export function snap(minutes: number, floor = false): number {
  return floor ? Math.floor(minutes / SNAP_MINUTES) * SNAP_MINUTES : Math.round(minutes / SNAP_MINUTES) * SNAP_MINUTES;
}

/** ISO weekday after [day] (Sunday → Monday). */
export const nextDay = (day: number, n = 1) => ((((day - 1 + n) % 7) + 7) % 7) + 1;

/** One drawn piece of a window in a day column (a window across midnight has two). */
export interface Piece {
  readonly window: ScheduleWindow;
  readonly fromMinute: number;
  readonly toMinute: number;
  readonly isStart: boolean;
  readonly isEnd: boolean;
}

export function piecesFor(schedule: Schedule, day: number): Piece[] {
  const pieces: Piece[] = [];
  for (const w of schedule.windows) {
    const end = windowEndMinute(w);
    if (w.day === day) pieces.push({ window: w, fromMinute: w.startMinute, toMinute: Math.min(end, MINUTES_PER_DAY), isStart: true, isEnd: end <= MINUTES_PER_DAY });
    if (nextDay(w.day) === day && end > MINUTES_PER_DAY) pieces.push({ window: w, fromMinute: 0, toMinute: end - MINUTES_PER_DAY, isStart: false, isEnd: true });
  }
  return pieces;
}

/** A new 1-hour window at the clicked spot (shorter if the next window is closer), or null if there's no room. */
export function newWindowAt(schedule: Schedule, day: number, minute: number): ScheduleWindow | null {
  const id = Math.max(0, ...schedule.windows.map((w) => w.id)) + 1;
  const start = Math.min(Math.max(minute, 0), MINUTES_PER_DAY - SNAP_MINUTES);
  for (const length of [DEFAULT_LENGTH, 45, 30, SNAP_MINUTES]) {
    const w = scheduleWindow(id, day, start, length, 'BLOCK');
    if (isValidSchedule({ ...schedule, windows: [...schedule.windows, w] })) return w;
  }
  return null;
}

/** A shared timer group left with one window is dissolved. */
export function dissolveSingleShares(schedule: Schedule): Schedule {
  const counts = new Map<number, number>();
  for (const w of schedule.windows) if (w.shareGroup !== null) counts.set(w.shareGroup, (counts.get(w.shareGroup) ?? 0) + 1);
  return { ...schedule, windows: schedule.windows.map((w) => (w.shareGroup !== null && counts.get(w.shareGroup) === 1 ? { ...w, shareGroup: null } : w)) };
}

export function removeWindow(schedule: Schedule, id: number): Schedule {
  return dissolveSingleShares({ ...schedule, windows: schedule.windows.filter((w) => w.id !== id) });
}

/** Letter for a shared timer group: A, B, … in the order of the groups. */
export function shareMarker(schedule: Schedule, group: number): string {
  const groups = [...new Set(schedule.windows.map((w) => w.shareGroup).filter((g): g is number => g !== null))].sort((a, b) => a - b);
  return String.fromCharCode(65 + (Math.max(0, groups.indexOf(group)) % 26));
}

/**
 * Puts the edited window into [schedule]: day, times, mode, budget, the shared timer, and copies
 * to other days (a copy that would overlap is skipped). Sharing: the window keeps its group (or
 * gets a new one); the ticked windows join it (leaving any other group), windows of the group that
 * aren't ticked any more leave it; all members get the entered budget. Without sharing the window
 * leaves its group, the rest of the group stays.
 * @return the new schedule and the number of skipped copies, or null if the window itself overlaps.
 */
export function applyWindow(
  schedule: Schedule,
  edited: ScheduleWindow,
  start: number,
  length: number,
  mode: WindowMode,
  minutes: number,
  sharedWith: ReadonlySet<number>,
  copyDays: ReadonlySet<number>,
): { schedule: Schedule; skipped: number } | null {
  const oldGroup = schedule.windows.find((w) => w.id === edited.id)?.shareGroup ?? null;
  const group = sharedWith.size === 0 ? null : oldGroup !== null ? oldGroup : Math.max(0, ...schedule.windows.map((w) => w.shareGroup ?? 0)) + 1;
  const window: ScheduleWindow = { ...edited, startMinute: start, lengthMinutes: length, mode, minutes: mode === 'TIMER' ? minutes : 0, shareGroup: group };
  const windows = [...schedule.windows.filter((w) => w.id !== window.id), window].map((w) => {
    if (w.id === window.id) return w;
    if (group !== null && sharedWith.has(w.id)) return { ...w, shareGroup: group, minutes };
    // Still in its group: members not ticked any more leave it. Leaving the group itself (sharing
    // switched off, other day): the others keep sharing among themselves.
    if (group !== null && w.shareGroup === group) return { ...w, shareGroup: null };
    return w;
  });
  let result = dissolveSingleShares({ ...schedule, windows });
  if (!isValidSchedule(result)) return null;
  let skipped = 0;
  let nextId = Math.max(0, ...result.windows.map((w) => w.id)) + 1;
  for (const day of copyDays) {
    const copy: ScheduleWindow = { ...window, id: nextId, day, shareGroup: null };
    const candidate = { ...result, windows: [...result.windows, copy] };
    if (isValidSchedule(candidate)) {
      result = candidate;
      nextId++;
    } else skipped++;
  }
  return { schedule: result, skipped };
}

/** Moves a window by [dayShift] columns and [minuteShift] (snapped), wrapping over midnight / the week. */
export function movedWindow(w: ScheduleWindow, dayShift: number, minuteShift: number): ScheduleWindow {
  let start = w.startMinute + snap(minuteShift);
  let day = nextDay(w.day, dayShift);
  while (start < 0) {
    start += MINUTES_PER_DAY;
    day = nextDay(day, -1);
  }
  while (start >= MINUTES_PER_DAY) {
    start -= MINUTES_PER_DAY;
    day = nextDay(day, 1);
  }
  return { ...w, day, startMinute: start };
}

/** Replaces a window if the result is valid. @return the new schedule, or null (overlap). */
export function withWindow(schedule: Schedule, changed: ScheduleWindow): Schedule | null {
  const updated = { ...schedule, windows: schedule.windows.map((w) => (w.id === changed.id ? changed : w)) };
  return isValidSchedule(updated) ? updated : null;
}

/**
 * A window drawn by pressing at [pressMinute] and dragging to [currentMinute] on [day] (calendar
 * style): from the press point down or up to the pointer, snapped to 15 minutes, at least 15
 * minutes, within the day. It stops at a neighbouring window instead of overlapping it.
 * @return the new window (mode BLOCK, like a click), or null if the press point isn't free.
 */
export function drawnWindow(schedule: Schedule, day: number, pressMinute: number, currentMinute: number): ScheduleWindow | null {
  const id = Math.max(0, ...schedule.windows.map((w) => w.id)) + 1;
  const anchor = Math.min(Math.max(snap(pressMinute, true), 0), MINUTES_PER_DAY - SNAP_MINUTES);
  const current = Math.min(Math.max(currentMinute, 0), MINUTES_PER_DAY);
  const valid = (start: number, end: number) => {
    const w = scheduleWindow(id, day, start, end - start, 'BLOCK');
    return isValidSchedule({ ...schedule, windows: [...schedule.windows, w] }) ? w : null;
  };
  if (current >= anchor) {
    // Downwards: the end follows the pointer (rounded up), shortened until it fits.
    for (let end = Math.max(anchor + SNAP_MINUTES, Math.ceil(current / SNAP_MINUTES) * SNAP_MINUTES); end > anchor; end -= SNAP_MINUTES) {
      const w = valid(anchor, Math.min(end, MINUTES_PER_DAY));
      if (w) return w;
    }
    return null;
  }
  // Upwards: the start follows the pointer, the end is the press point's slot.
  const end = anchor + SNAP_MINUTES;
  for (let start = snap(current, true); start < end; start += SNAP_MINUTES) {
    const w = valid(start, end);
    if (w) return w;
  }
  return null;
}

/** One "share the timer with" option: a single window, or a whole group that already shares one. */
export interface ShareOption {
  readonly ids: readonly number[];
  readonly windows: readonly ScheduleWindow[];
  /** The existing shared timer group, or null for a single window. */
  readonly group: number | null;
}

/**
 * The "share with" options for [candidates] (timers of the same day): windows that already share a
 * timer form one option – ticking it joins the whole group (ticking one of its windows alone would
 * pull just that window out of the group and leave its partner on its own).
 */
export function shareOptions(candidates: readonly ScheduleWindow[]): ShareOption[] {
  const options: ShareOption[] = [];
  const groups = new Map<number, ScheduleWindow[]>();
  for (const w of [...candidates].sort((a, b) => a.startMinute - b.startMinute)) {
    if (w.shareGroup === null) options.push({ ids: [w.id], windows: [w], group: null });
    else {
      const list = groups.get(w.shareGroup);
      if (list) list.push(w);
      else {
        const created = [w];
        groups.set(w.shareGroup, created);
        options.push({ ids: [], windows: created, group: w.shareGroup });
      }
    }
  }
  return options.map((o) => (o.group === null ? o : { ...o, ids: o.windows.map((w) => w.id) }));
}
