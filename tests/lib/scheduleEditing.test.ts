// SPDX-License-Identifier: GPL-3.0-or-later
// Ported from the Android app's ApplyWindowTest, plus the other editor helpers.
import { describe, expect, test } from 'vitest';
import { createSchedule, scheduleWindow, windowBudgetMinutes } from '@/core/policy/schedule';
import { applyWindow, drawnWindow, movedWindow, newWindowAt, piecesFor, removeWindow, shareMarker, shareOptions, withWindow } from '@/lib/scheduleEditing';

const x = scheduleWindow(1, 1, 9 * 60, 60, 'TIMER', 15, 1);
const y = scheduleWindow(2, 1, 11 * 60, 60, 'TIMER', 15, 1);
const base = createSchedule(1, 's', { windows: [x, y] });
const byId = (s: typeof base) => new Map(s.windows.map((w) => [w.id, w]));

describe('applyWindow (Android ApplyWindowTest)', () => {
  test('sharing with a window of another group only moves that window', () => {
    const w = scheduleWindow(3, 1, 14 * 60, 60, 'TIMER');
    const r = applyWindow(base, w, 14 * 60, 60, 'TIMER', 20, new Set([1]), new Set())!;
    expect(r.skipped).toBe(0);
    const m = byId(r.schedule);
    expect(m.get(3)!.shareGroup).toBe(m.get(1)!.shareGroup);
    expect(m.get(2)!.shareGroup).toBeNull(); // not ticked: left alone (its group had only it left → dissolved)
    expect(windowBudgetMinutes(r.schedule, m.get(1)!)).toBe(20);
    expect(windowBudgetMinutes(r.schedule, m.get(3)!)).toBe(20);
  });

  test('leaving a group keeps the others together', () => {
    const z = scheduleWindow(3, 1, 14 * 60, 60, 'TIMER', 15, 1);
    const s = { ...base, windows: [...base.windows, z] };
    const m = byId(applyWindow(s, x, 9 * 60, 60, 'TIMER', 15, new Set(), new Set())!.schedule);
    expect(m.get(1)!.shareGroup).toBeNull();
    expect(m.get(2)!.shareGroup).toBe(1);
    expect(m.get(3)!.shareGroup).toBe(1);
  });

  test('overlap is rejected and overlapping copies are skipped', () => {
    expect(applyWindow(base, x, 10 * 60 + 30, 60, 'BLOCK', 0, new Set(), new Set())).toBeNull();
    const blocker = scheduleWindow(9, 2, 9 * 60, 60, 'BLOCK');
    const withBlocker = { ...base, windows: [...base.windows, blocker] };
    const r = applyWindow(withBlocker, y, 11 * 60, 60, 'TIMER', 15, new Set(), new Set([2, 3]))!;
    expect(r.skipped).toBe(0); // Tuesday 11:00 doesn't overlap 09:00–10:00
    expect(r.schedule.windows).toHaveLength(5);
    expect(applyWindow(withBlocker, x, 9 * 60, 60, 'TIMER', 15, new Set(), new Set([2]))!.skipped).toBe(1);
  });
});

describe('editor helpers', () => {
  test('a window across midnight is drawn in two pieces, Sunday continues on Monday', () => {
    const s = createSchedule(1, 's', { windows: [scheduleWindow(1, 7, 22 * 60, 9 * 60, 'BLOCK')] });
    expect(piecesFor(s, 7).map((p) => [p.fromMinute, p.toMinute, p.isStart, p.isEnd])).toEqual([[22 * 60, 24 * 60, true, false]]);
    expect(piecesFor(s, 1).map((p) => [p.fromMinute, p.toMinute, p.isStart, p.isEnd])).toEqual([[0, 7 * 60, false, true]]);
  });

  test('a new window is shorter when the next one is close, null without room', () => {
    expect(newWindowAt(base, 1, 10 * 60 + 15)!.lengthMinutes).toBe(45); // y starts at 11:00
    expect(newWindowAt(base, 1, 9 * 60)).toBeNull(); // inside x
    expect(newWindowAt(base, 3, 8 * 60)!.id).toBe(3);
  });

  test('moving wraps over midnight and the week; overlaps are refused', () => {
    expect(movedWindow(x, -1, -10 * 60)).toMatchObject({ day: 6, startMinute: 23 * 60 }); // Mon 09:00 → Sat 23:00
    expect(movedWindow(x, 0, 70)).toMatchObject({ day: 1, startMinute: 10 * 60 + 15 }); // 70 min snaps to 75
    expect(withWindow(base, { ...x, startMinute: 10 * 60 + 30 })).toBeNull();
    expect(withWindow(base, { ...x, startMinute: 8 * 60 })).not.toBeNull();
  });

  test('removing a window dissolves a shared group left with one window; markers are A, B, …', () => {
    expect(removeWindow(base, 1).windows.map((w) => w.shareGroup)).toEqual([null]);
    const s = { ...base, windows: [...base.windows, scheduleWindow(3, 2, 60, 30, 'TIMER', 5, 4), scheduleWindow(4, 2, 180, 30, 'TIMER', 5, 4)] };
    expect([shareMarker(s, 1), shareMarker(s, 4)]).toEqual(['A', 'B']);
  });
});

describe('drawing a new window by dragging', () => {
  // base: Monday 09:00–10:00 (x) and 11:00–12:00 (y)
  test('down from the press point, rounded to 15 minutes', () => {
    expect(drawnWindow(base, 3, 8 * 60 + 5, 10 * 60 + 20)).toMatchObject({ day: 3, startMinute: 8 * 60, lengthMinutes: 2 * 60 + 30 });
  });
  test('up from the press point', () => {
    expect(drawnWindow(base, 3, 14 * 60 + 10, 12 * 60 + 40)).toMatchObject({ startMinute: 12 * 60 + 30, lengthMinutes: 2 * 60 - 15 });
  });
  test('stops at a neighbouring window instead of overlapping', () => {
    expect(drawnWindow(base, 1, 10 * 60, 13 * 60)).toMatchObject({ startMinute: 10 * 60, lengthMinutes: 60 }); // ends at y (11:00)
    expect(drawnWindow(base, 1, 10 * 60 + 30, 8 * 60)).toMatchObject({ startMinute: 10 * 60, lengthMinutes: 45 }); // starts after x
  });
  test('at least 15 minutes, within the day, none on a taken spot', () => {
    expect(drawnWindow(base, 3, 8 * 60, 8 * 60)).toMatchObject({ lengthMinutes: 15 });
    expect(drawnWindow(base, 3, 23 * 60, 30 * 60)).toMatchObject({ startMinute: 23 * 60, lengthMinutes: 60 });
    expect(drawnWindow(base, 1, 9 * 60 + 30, 9 * 60 + 50)).toBeNull();
  });
});

describe('share options', () => {
  test('windows that already share a timer are one option; joining it keeps the group together', () => {
    const c = scheduleWindow(3, 1, 14 * 60, 60, 'TIMER', 15);
    const d = scheduleWindow(4, 1, 16 * 60, 60, 'TIMER', 15);
    const options = shareOptions([d, y, x]); // x, y share group 1
    expect(options.map((o) => [o.ids, o.group])).toEqual([
      [[1, 2], 1],
      [[4], null],
    ]);
    // A new window ticking the group option shares with both – nothing drops out.
    const s = { ...base, windows: [...base.windows, d] };
    const r = applyWindow(s, c, 14 * 60, 60, 'TIMER', 15, new Set(options[0]!.ids), new Set())!;
    const groupOf = (id: number) => r.schedule.windows.find((w) => w.id === id)!.shareGroup;
    expect(groupOf(1)).not.toBeNull();
    expect([groupOf(2), groupOf(3)]).toEqual([groupOf(1), groupOf(1)]);
    expect(groupOf(4)).toBeNull();
  });
});
