// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, test } from 'vitest';
import { ALWAYS_BLOCKED, createSchedule, dailyLimitSchedule, isValidSchedule, scheduleWindow, segmentAt, type Schedule } from '@/core/policy/schedule';
import { instantOfLocal, isoDate, isoDayOfWeek, localMillisOf, parseIsoDate, type LocalMillis } from '@/core/time/zonedTime';

/** `LocalDateTime.parse(s)` as LocalMillis. 2026-11-23 is a Monday. */
const at = (s: string): LocalMillis => Date.parse(`${s}Z`);

const school: Schedule = createSchedule(1, 'School', {
  windows: [
    scheduleWindow(1, 1, 9 * 60, 8 * 60, 'BLOCK'),
    scheduleWindow(2, 1, 22 * 60, 9 * 60, 'BLOCK'), // Mon night → Tue 07:00
    scheduleWindow(3, 2, 16 * 60, 60, 'TIMER', 15, 1),
    scheduleWindow(4, 2, 18 * 60, 60, 'TIMER', 15, 1),
    scheduleWindow(5, 6, 10 * 60, 120, 'FREE'),
  ],
  outside: 'TIMER',
  outsideMinutes: 60,
});

describe('Schedule', () => {
  test('segments inside and outside', () => {
    const inside = segmentAt(school, at('2026-11-23T10:00'));
    expect(inside.mode).toBe('BLOCK');
    expect(inside.end).toBe(at('2026-11-23T17:00'));

    const outside = segmentAt(school, at('2026-11-23T18:00'));
    expect(outside.mode).toBe('TIMER');
    expect(outside.budgetKey).toBeNull(); // the period's budget
    expect(outside.minutes).toBe(60);
    expect(outside.start).toBe(at('2026-11-23T17:00'));
    expect(outside.end).toBe(at('2026-11-23T22:00'));
  });

  test('a window crossing midnight belongs to its start day', () => {
    const tuesdayMorning = segmentAt(school, at('2026-11-24T06:30'));
    expect(tuesdayMorning.mode).toBe('BLOCK');
    expect(tuesdayMorning.window?.id).toBe(2);
    expect(tuesdayMorning.start).toBe(at('2026-11-23T22:00'));
    expect(tuesdayMorning.end).toBe(at('2026-11-24T07:00'));
    expect(segmentAt(school, at('2026-11-24T07:00')).mode).toBe('TIMER'); // ended
  });

  test('shared timers use one budget per day', () => {
    const a = segmentAt(school, at('2026-11-24T16:30'));
    const b = segmentAt(school, at('2026-11-24T18:30'));
    expect(a.budgetKey).toBe('1/s1@2026-11-24');
    expect(b.budgetKey).toBe(a.budgetKey);
    expect(b.minutes).toBe(15);
    // Next week: a new budget.
    expect(segmentAt(school, at('2026-12-01T16:30')).budgetKey).toBe('1/s1@2026-12-01');
  });

  test('the outside segment reaches from the last window end to the next window start, across the week', () => {
    // Saturday 12:00 (free window ended) → Monday 09:00.
    const weekend = segmentAt(school, at('2026-11-28T13:00'));
    expect(weekend.start).toBe(at('2026-11-28T12:00'));
    expect(weekend.end).toBe(at('2026-11-30T09:00'));
  });

  test('no windows is the same forever', () => {
    const s = segmentAt(dailyLimitSchedule(30), at('2026-11-23T12:00'));
    expect(s.mode).toBe('TIMER');
    expect(s.start).toBeNull();
    expect(s.end).toBeNull();
    expect(segmentAt(ALWAYS_BLOCKED, at('2026-11-23T12:00')).mode).toBe('BLOCK');
  });

  test('validation', () => {
    const plus = (...w: ReturnType<typeof scheduleWindow>[]) => ({ ...school, windows: [...school.windows, ...w] });
    expect(isValidSchedule(school)).toBe(true);
    // Overlap with the Monday night window (spills into Tuesday until 07:00).
    expect(isValidSchedule(plus(scheduleWindow(9, 2, 6 * 60, 60, 'FREE')))).toBe(false);
    // Sunday night into Monday ends 08:00 < 09:00: fine; until 10:00 it overlaps.
    expect(isValidSchedule(plus(scheduleWindow(9, 7, 23 * 60, 9 * 60, 'BLOCK')))).toBe(true);
    expect(isValidSchedule(plus(scheduleWindow(9, 7, 23 * 60, 11 * 60, 'BLOCK')))).toBe(false);
    // Shared budget across days is not allowed.
    expect(isValidSchedule(plus(scheduleWindow(9, 3, 16 * 60, 60, 'TIMER', 15, 1)))).toBe(false);
    // Duplicate ids, bad ranges, a shared non-timer.
    expect(isValidSchedule(plus(scheduleWindow(1, 4, 0, 60, 'FREE')))).toBe(false);
    expect(isValidSchedule(createSchedule(1, 'x', { windows: [scheduleWindow(1, 8, 0, 60, 'FREE')] }))).toBe(false);
    expect(isValidSchedule(createSchedule(1, 'x', { windows: [scheduleWindow(1, 1, 0, 0, 'FREE')] }))).toBe(false);
    expect(isValidSchedule(createSchedule(1, 'x', { windows: [scheduleWindow(1, 1, 0, 60, 'FREE', 0, 2)] }))).toBe(false);
    expect(isValidSchedule(createSchedule(1, 'x', { outsideMinutes: 1441 }))).toBe(false);
  });
});

describe('local date-times', () => {
  test('weekday, ISO date and conversion to instants', () => {
    expect(isoDayOfWeek(0)).toBe(4); // 1970-01-01: Thursday
    expect(isoDayOfWeek(parseIsoDate('2026-11-23')!)).toBe(1);
    expect(isoDayOfWeek(parseIsoDate('2026-11-29')!)).toBe(7);
    expect(isoDate(parseIsoDate('2026-11-25')!)).toBe('2026-11-25');
    expect(parseIsoDate('2026-02-30')).toBeNull();
    expect(parseIsoDate('x')).toBeNull();
    const berlin = 'Europe/Berlin';
    expect(instantOfLocal(at('2026-11-23T10:00'), berlin)).toBe(Date.UTC(2026, 10, 23, 9));
    expect(localMillisOf(Date.UTC(2026, 10, 23, 9, 0, 30), berlin)).toBe(at('2026-11-23T10:00:30'));
    // Gap (clocks go forward 02:00 → 03:00): moved later like java.
    expect(instantOfLocal(at('2027-03-28T02:30'), berlin)).toBe(Date.UTC(2027, 2, 28, 1, 30));
  });
});
