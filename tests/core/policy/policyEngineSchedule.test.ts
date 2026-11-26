// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, test } from 'vitest';
import { PolicyEngine, type AllowDecision, type BlockDecision, type PolicySnapshot } from '@/core/policy/policyEngine';
import { createGroup, createRule, type Rule, type RuleGroup } from '@/core/policy/rule';
import { createSchedule, scheduleWindow, type Schedule } from '@/core/policy/schedule';
import { zonedInstant } from '@/core/time/zonedTime';

const zone = 'Europe/Berlin';
const DAY = 86_400_000;
const MIN = 60_000;

/** `LocalDateTime.parse(s)` in Berlin as epoch millis. 2026-11-23 is a Monday. */
function at(s: string): number {
  const [date, time] = s.split('T') as [string, string];
  const [y, mo, d] = date.split('-').map(Number) as [number, number, number];
  const [h, mi] = time.split(':').map(Number) as [number, number];
  return zonedInstant(Math.floor(Date.UTC(y, mo - 1, d) / DAY), h * 60 + mi, zone);
}

const site = 'https://www.instagram.com/';

const evenings: Schedule = createSchedule(7, 'Evenings', {
  windows: [
    scheduleWindow(1, 1, 9 * 60, 8 * 60, 'BLOCK'),
    scheduleWindow(2, 1, 18 * 60, 2 * 60, 'TIMER', 30),
    scheduleWindow(3, 1, 20 * 60, 60, 'FREE'),
  ],
  outside: 'BLOCK',
});

function snapshot(
  now: string,
  opts: { rules?: Rule[]; groups?: Map<number, RuleGroup>; windowUsed?: Record<string, number>; used?: Record<number, number>; schedules?: Schedule[] } = {},
): PolicySnapshot {
  return {
    rules: opts.rules ?? [createRule(1, 'WEBSITE', 'instagram.com', { scheduleId: 7 })],
    groups: opts.groups ?? new Map(),
    usedMillis: opts.used ?? {},
    schedules: new Map((opts.schedules ?? [evenings]).map((s) => [s.id, s])),
    nowMillis: at(now),
    periodEndMillis: at('2026-11-24T00:00'),
    windowUsedMillis: opts.windowUsed ?? {},
    zone,
  };
}

const evalAllow = (s: PolicySnapshot, url = site) => {
  const d = PolicyEngine.evaluate(url, s);
  expect(d.kind).toBe('allow');
  return d as AllowDecision;
};
const evalBlock = (s: PolicySnapshot, url = site) => {
  const d = PolicyEngine.evaluate(url, s);
  expect(d.kind).toBe('block');
  return d as BlockDecision;
};

describe('PolicyEngine with schedules', () => {
  test('a full block window says when it is free again', () => {
    const d = evalBlock(snapshot('2026-11-23T10:00'));
    expect(d.reason).toBe('SCHEDULE');
    // 17:00 the window ends, but outside is blocked until the timer window at 18:00.
    expect(d.untilMillis).toBe(at('2026-11-23T18:00'));
  });

  test('a timer window counts its own budget', () => {
    const d = evalAllow(snapshot('2026-11-23T18:10'));
    expect(d.countedWindowKeys).toEqual(['r1|7/w2@2026-11-23']);
    expect(d.countedRuleIds).toEqual([]);
    expect(d.remainingMillis).toBe(30 * MIN);

    const used = evalBlock(snapshot('2026-11-23T18:40', { windowUsed: { 'r1|7/w2@2026-11-23': 30 * MIN } }));
    expect(used.reason).toBe('LIMIT_REACHED');
    expect(used.untilMillis).toBe(at('2026-11-23T20:00')); // the free window follows
  });

  test('countdown before the schedule blocks', () => {
    // Free window 20:00–21:00, then outside = full block: the countdown runs to 21:00.
    const d = evalAllow(snapshot('2026-11-23T20:56'));
    expect(d.remainingMillis).toBe(4 * MIN);
    expect(d.restrictedOwners).toEqual(['r1']);
    expect(d.countedWindowKeys).toEqual([]);
  });

  test("a group's schedule applies to its members, which share the budget", () => {
    const group = createGroup(3, 'Social', { scheduleId: 7 });
    const rules = [createRule(1, 'WEBSITE', 'instagram.com', { groupId: 3 }), createRule(2, 'WEBSITE', 'reddit.com', { groupId: 3 })];
    const d = evalAllow(snapshot('2026-11-23T18:10', { rules, groups: new Map([[3, group]]) }), 'https://reddit.com/');
    expect(d.countedWindowKeys).toEqual(['g3|7/w2@2026-11-23']);
  });

  test('an unknown schedule blocks', () => {
    const d = evalBlock({ ...snapshot('2026-11-23T20:30'), schedules: new Map() });
    expect(d.reason).toBe('SCHEDULE');
    expect(d.untilMillis).toBeNull();
    // So does a missing time.
    expect(evalBlock({ ...snapshot('2026-11-23T20:30'), nowMillis: null }).reason).toBe('SCHEDULE');
  });

  test('a used-up outside timer is free at the next window or the reset', () => {
    const s = createSchedule(8, 'Limit + free evening', { windows: [scheduleWindow(1, 1, 20 * 60, 60, 'FREE')], outside: 'TIMER', outsideMinutes: 60 });
    const opts = { rules: [createRule(1, 'WEBSITE', 'instagram.com', { scheduleId: 8 })], used: { 1: 60 * MIN }, schedules: [s] };
    const d = evalBlock(snapshot('2026-11-23T15:00', opts));
    expect(d.reason).toBe('LIMIT_REACHED');
    expect(d.untilMillis).toBe(at('2026-11-23T20:00'));
    // After the free window: blocked until the period ends.
    expect(evalBlock(snapshot('2026-11-23T22:00', opts)).untilMillis).toBe(at('2026-11-24T00:00'));
  });

  test('the outside timer counts in the period counter like a daily limit', () => {
    const s = createSchedule(8, 'x', { windows: [scheduleWindow(1, 1, 20 * 60, 60, 'FREE')], outside: 'TIMER', outsideMinutes: 60 });
    const d = evalAllow(snapshot('2026-11-23T15:00', { rules: [createRule(1, 'WEBSITE', 'instagram.com', { scheduleId: 8 })], used: { 1: 10 * MIN }, schedules: [s] }));
    expect(d.countedRuleIds).toEqual([1]);
    expect(d.countedWindowKeys).toEqual([]);
    expect(d.remainingMillis).toBe(50 * MIN);
  });

  test('daily limit and always blocked behave as before', () => {
    const rules = [createRule(1, 'WEBSITE', 'instagram.com', { limitMinutesPerDay: 10 }), createRule(2, 'WEBSITE', 'reddit.com')];
    const a = evalAllow(snapshot('2026-11-23T12:00', { rules }));
    expect(a.countedRuleIds).toEqual([1]);
    expect(a.remainingMillis).toBe(10 * MIN);
    const b = evalBlock(snapshot('2026-11-23T12:00', { rules }), 'https://reddit.com/');
    expect(b.reason).toBe('ALWAYS_ON');
    expect(b.untilMillis).toBeNull();
  });

  test('available again considers a used-up outside budget', () => {
    // Block window until 12:00, then the "outside" timer – already used up today.
    const s = createSchedule(9, 'x', {
      windows: [scheduleWindow(1, 1, 9 * 60, 3 * 60, 'BLOCK'), scheduleWindow(2, 1, 20 * 60, 60, 'FREE')],
      outside: 'TIMER',
      outsideMinutes: 30,
    });
    const d = evalBlock(snapshot('2026-11-23T10:00', { rules: [createRule(1, 'WEBSITE', 'instagram.com', { scheduleId: 9 })], used: { 1: 30 * MIN }, schedules: [s] }));
    expect(d.untilMillis).toBe(at('2026-11-23T20:00')); // not 12:00
  });

  test('countdown when the next budget is used up', () => {
    // Free until 18:00, then a timer window whose budget is already used: blocked at 18:00.
    const s = { ...evenings, windows: [...evenings.windows, scheduleWindow(4, 1, 17 * 60, 60, 'FREE')] };
    const d = evalAllow(snapshot('2026-11-23T17:57', { windowUsed: { 'r1|7/w2@2026-11-23': 30 * MIN }, schedules: [s] }));
    expect(d.remainingMillis).toBe(3 * MIN);
  });

  test('countdown across daylight saving is real time', () => {
    // 2027-03-28: clocks go forward at 02:00 in Berlin. 01:50 → block at 03:00 is 10 min away.
    const s = createSchedule(5, 'x', { windows: [scheduleWindow(1, 7, 3 * 60, 60, 'BLOCK')] });
    const snap: PolicySnapshot = { rules: [createRule(1, 'WEBSITE', 'instagram.com', { scheduleId: 5 })], schedules: new Map([[5, s]]), nowMillis: at('2027-03-28T01:50'), zone };
    expect(evalAllow(snap).remainingMillis).toBe(10 * MIN);
  });

  test('schedule status for the main screen', () => {
    const schedules = new Map([[7, evenings]]);
    const status = (now: string, windowUsed: Record<string, number> = {}) =>
      PolicyEngine.scheduleStatus(7, 'r1', 0, schedules, windowUsed, at('2026-11-24T00:00'), at(now), zone);
    expect(status('2026-11-23T10:00')).toEqual({ mode: 'BLOCK', untilMillis: at('2026-11-23T18:00'), usedMillis: 0, budgetMinutes: 0 });
    expect(status('2026-11-23T18:10', { 'r1|7/w2@2026-11-23': 5 * MIN })).toEqual({
      mode: 'TIMER',
      untilMillis: at('2026-11-23T20:00'),
      usedMillis: 5 * MIN,
      budgetMinutes: 30,
    });
    expect(status('2026-11-23T20:10')).toMatchObject({ mode: 'FREE', untilMillis: at('2026-11-23T21:00') });
    expect(PolicyEngine.scheduleStatus(null, 'r1', 0, schedules, {}, null, at('2026-11-23T10:00'), zone)).toBeNull();
    expect(PolicyEngine.scheduleStatus(99, 'r1', 0, schedules, {}, null, at('2026-11-23T10:00'), zone)).toMatchObject({ mode: 'BLOCK', untilMillis: null });
  });

  test('next segment change of the schedules in use', () => {
    expect(PolicyEngine.nextSegmentChange(snapshot('2026-11-23T10:00'))).toBe(at('2026-11-23T17:00'));
    expect(PolicyEngine.nextSegmentChange(snapshot('2026-11-23T20:10'))).toBe(at('2026-11-23T21:00'));
    expect(PolicyEngine.nextSegmentChange(snapshot('2026-11-23T20:10', { rules: [createRule(1, 'WEBSITE', 'instagram.com', { limitMinutesPerDay: 5 })] }))).toBeNull();
  });
});
