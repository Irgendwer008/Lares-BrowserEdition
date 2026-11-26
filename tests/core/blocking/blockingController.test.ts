// SPDX-License-Identifier: GPL-3.0-or-later
import { beforeEach, describe, expect, test } from 'vitest';
import {
  BlockingController,
  type BlockInfo,
  type BlockingHost,
  type CountingSegment,
  type Page,
  type SegmentStore,
  type UsageStore,
} from '@/core/blocking/blockingController';
import type { UsageSnapshot } from '@/core/blocking/usageCounter';
import { defaultAppState } from '@/core/data/appState';
import { createGroup, createRule } from '@/core/policy/rule';
import { createSchedule, scheduleWindow, type ScheduleWindow, type WindowMode } from '@/core/policy/schedule';
import { TimedSession } from '@/core/policy/timedSession';
import { FakeClock, FakeGroupStore, FakeRuleStore, FakeScheduleStore, FakeStateStore } from '../../testing/fakes';

class FakeHost implements BlockingHost {
  fg: Page[] = [];
  others: Page[] = [];
  blocked: { tabId: number; info: BlockInfo }[] = [];
  countdowns = new Map<number, number | null>();
  warnings = new Map<string, number | null>();

  async foreground(): Promise<Page[]> {
    return [...this.fg];
  }
  async openPages(): Promise<Page[]> {
    return [...this.fg, ...this.others];
  }
  async block(tabId: number, info: BlockInfo): Promise<void> {
    this.blocked.push({ tabId, info });
  }
  async countdown(tabId: number, remainingMillis: number | null): Promise<void> {
    this.countdowns.set(tabId, remainingMillis);
  }
  async warning(subject: string, remainingMillis: number | null): Promise<void> {
    this.warnings.set(subject, remainingMillis);
  }
}

class MemoryUsage implements UsageStore {
  value: UsageSnapshot | null = null;
  async load() {
    return this.value;
  }
  async save(s: UsageSnapshot) {
    this.value = s;
  }
}

class MemorySegments implements SegmentStore {
  value: CountingSegment | null = null;
  async get() {
    return this.value;
  }
  async set(s: CountingSegment | null) {
    this.value = s;
  }
}

const MIN = 60_000;
// 2027-01-15 12:00 UTC – far from midnight, so periods don't end during the tests.
const NOON = Date.UTC(2027, 0, 15, 12, 0);

let clock: FakeClock;
let state: FakeStateStore;
let rules: FakeRuleStore;
let groups: FakeGroupStore;
let usage: MemoryUsage;
let segments: MemorySegments;
let host: FakeHost;
let controller: BlockingController;

beforeEach(() => {
  clock = new FakeClock(NOON);
  state = new FakeStateStore(defaultAppState({ settings: { setupComplete: true } }));
  rules = new FakeRuleStore();
  groups = new FakeGroupStore(rules);
  usage = new MemoryUsage();
  segments = new MemorySegments();
  host = new FakeHost();
  controller = new BlockingController(clock, state, rules, groups, usage, segments, host, () => 'UTC');
});

const page = (tabId: number, url: string): Page => ({ tabId, url });

describe('blocking', () => {
  test('always-blocked site in the foreground is blocked', async () => {
    await rules.insert(createRule(0, 'WEBSITE', 'reddit.com'));
    host.fg = [page(1, 'https://www.reddit.com/r/all')];
    await controller.sync();
    expect(host.blocked).toEqual([{ tabId: 1, info: { url: 'https://www.reddit.com/r/all', reason: 'ALWAYS_ON', subject: 'reddit.com', resetAtMillis: null, schedule: false, untilMillis: null } }]);
    expect(segments.value).toBeNull();
  });

  test('blocked background tabs are blocked too, each once', async () => {
    await rules.insert(createRule(0, 'WEBSITE', 'reddit.com'));
    host.fg = [page(1, 'https://reddit.com/')];
    host.others = [page(2, 'https://example.org/'), page(3, 'https://old.reddit.com/')];
    await controller.sync();
    expect(host.blocked.map((b) => b.tabId)).toEqual([1, 3]);
  });

  test('nothing is blocked before setup is complete', async () => {
    await state.update((s) => ({ ...s, settings: { ...s.settings, setupComplete: false } }));
    await rules.insert(createRule(0, 'WEBSITE', 'reddit.com'));
    host.fg = [page(1, 'https://reddit.com/')];
    await controller.sync();
    expect(host.blocked).toEqual([]);
  });

  test('a pause suspends blocking', async () => {
    await rules.insert(createRule(0, 'WEBSITE', 'reddit.com'));
    await state.update((s) => ({ ...s, unlock: { ...s.unlock, pause: TimedSession.start(15 * MIN, clock) } }));
    host.fg = [page(1, 'https://reddit.com/')];
    await controller.sync();
    expect(host.blocked).toEqual([]);
  });

  test('disabled rules and other sites are allowed', async () => {
    await rules.insert(createRule(0, 'WEBSITE', 'reddit.com', { enabled: false }));
    host.fg = [page(1, 'https://reddit.com/')];
    host.others = [page(2, 'https://example.org/')];
    await controller.sync();
    expect(host.blocked).toEqual([]);
  });
});

describe('daily limits', () => {
  test('time in the foreground counts until the limit, then the page is blocked', async () => {
    const id = await rules.insert(createRule(0, 'WEBSITE', 'youtube.com', { limitMinutesPerDay: 2 }));
    host.fg = [page(1, 'https://www.youtube.com/watch?v=x')];
    expect((await controller.sync()).nextCheckInMillis).toBe(2 * MIN);

    clock.advance(MIN);
    expect((await controller.sync()).nextCheckInMillis).toBe(MIN);
    expect(usage.value!.ruleMillis[id]).toBe(MIN);

    clock.advance(MIN);
    await controller.sync();
    expect(host.blocked).toHaveLength(1);
    expect(host.blocked[0]!.info.reason).toBe('LIMIT_REACHED');
    expect(host.blocked[0]!.info.resetAtMillis).toBe(Date.UTC(2027, 0, 16));
  });

  test('time only counts while the page is in the foreground', async () => {
    const id = await rules.insert(createRule(0, 'WEBSITE', 'youtube.com', { limitMinutesPerDay: 10 }));
    host.fg = [page(1, 'https://youtube.com/')];
    await controller.sync();
    clock.advance(MIN);
    host.fg = [page(2, 'https://example.org/')];
    await controller.sync();
    clock.advance(5 * MIN);
    host.fg = []; // e.g. browser lost focus
    await controller.sync();
    expect(usage.value!.ruleMillis[id]).toBe(MIN);
  });

  test('long gaps (sleep, suspended worker) are capped', async () => {
    const id = await rules.insert(createRule(0, 'WEBSITE', 'youtube.com', { limitMinutesPerDay: 60 }));
    host.fg = [page(1, 'https://youtube.com/')];
    await controller.sync();
    clock.advance(30 * MIN);
    await controller.sync();
    expect(usage.value!.ruleMillis[id]).toBe(BlockingController.MAX_SEGMENT_MILLIS);
  });

  test('a browser restart drops the open segment', async () => {
    const id = await rules.insert(createRule(0, 'WEBSITE', 'youtube.com', { limitMinutesPerDay: 60 }));
    host.fg = [page(1, 'https://youtube.com/')];
    await controller.sync();
    clock.advance(MIN);
    clock.boot = 2;
    await controller.sync();
    expect(usage.value?.ruleMillis[id] ?? 0).toBe(0);
  });

  test('group members share one limit', async () => {
    const g = await groups.insert(createGroup(0, 'Video', { limitMinutesPerDay: 2 }));
    await rules.insert(createRule(0, 'WEBSITE', 'youtube.com', { groupId: g }));
    await rules.insert(createRule(0, 'WEBSITE', 'twitch.tv', { groupId: g }));
    host.fg = [page(1, 'https://youtube.com/')];
    await controller.sync();
    clock.advance(MIN);
    host.fg = [page(1, 'https://twitch.tv/')];
    await controller.sync();
    clock.advance(MIN);
    await controller.sync();
    expect(usage.value!.groupMillis[g]).toBe(2 * MIN);
    expect(host.blocked.at(-1)!.info).toMatchObject({ reason: 'LIMIT_REACHED', subject: 'Video' });
  });

  test('usage starts over in a new period', async () => {
    const id = await rules.insert(createRule(0, 'WEBSITE', 'youtube.com', { limitMinutesPerDay: 60 }));
    host.fg = [page(1, 'https://youtube.com/')];
    await controller.sync();
    clock.advance(MIN);
    await controller.sync();
    expect(usage.value!.ruleMillis[id]).toBe(MIN);

    clock.advance(12 * 60 * MIN); // past midnight
    await controller.sync();
    expect(usage.value!.periodStartMillis).toBe(Date.UTC(2027, 0, 16));
    expect(usage.value!.ruleMillis[id] ?? 0).toBe(0);
  });

  test('next check comes at the period end at the latest', async () => {
    clock.wall = Date.UTC(2027, 0, 15, 23, 58);
    await rules.insert(createRule(0, 'WEBSITE', 'youtube.com', { limitMinutesPerDay: 30 }));
    host.fg = [page(1, 'https://youtube.com/')];
    expect((await controller.sync()).nextCheckInMillis).toBe(2 * MIN);
  });
});

describe('countdown and warnings', () => {
  test('countdown appears in the last 5 minutes when switched on', async () => {
    await rules.insert(createRule(0, 'WEBSITE', 'youtube.com', { limitMinutesPerDay: 6 }));
    host.fg = [page(1, 'https://youtube.com/')];
    await controller.sync();
    expect(host.countdowns.get(1) ?? null).toBeNull();
    clock.advance(MIN);
    await controller.sync();
    expect(host.countdowns.get(1)).toBe(5 * MIN);
    host.fg = [page(2, 'https://example.org/')];
    await controller.sync();
    expect(host.countdowns.get(1)).toBeNull(); // hidden when leaving the tab
  });

  test('countdown stays hidden when switched off', async () => {
    await state.update((s) => ({ ...s, settings: { ...s.settings, limitTimer: false } }));
    await rules.insert(createRule(0, 'WEBSITE', 'youtube.com', { limitMinutesPerDay: 1 }));
    host.fg = [page(1, 'https://youtube.com/')];
    await controller.sync();
    expect(host.countdowns.get(1) ?? null).toBeNull();
  });

  test('warning shows at 5 minutes and is removed when leaving the site', async () => {
    await state.update((s) => ({ ...s, settings: { ...s.settings, warnFiveMinutes: true } }));
    await rules.insert(createRule(0, 'WEBSITE', 'youtube.com', { limitMinutesPerDay: 5 }));
    host.fg = [page(1, 'https://youtube.com/')];
    await controller.sync();
    expect([...host.warnings.values()]).toEqual([5 * MIN]);
    host.fg = [page(1, 'https://example.org/')];
    await controller.sync();
    expect([...host.warnings.values()]).toEqual([null]);
  });
});

describe('navigation check', () => {
  test('a blocked page is blocked as soon as it starts loading', async () => {
    await rules.insert(createRule(0, 'WEBSITE', 'reddit.com'));
    await controller.sync(); // tracks the period
    await controller.checkNavigation(page(4, 'https://reddit.com/'));
    expect(host.blocked.map((b) => b.tabId)).toEqual([4]);
  });

  test('used-up limits block on navigation, others are let through', async () => {
    await rules.insert(createRule(0, 'WEBSITE', 'youtube.com', { limitMinutesPerDay: 1 }));
    host.fg = [page(1, 'https://youtube.com/')];
    await controller.sync();
    clock.advance(MIN);
    host.fg = [page(1, 'https://example.org/')];
    await controller.sync();
    await controller.checkNavigation(page(2, 'https://example.org/'));
    await controller.checkNavigation(page(3, 'https://youtube.com/feed'));
    expect(host.blocked.map((b) => b.tabId)).toEqual([3]);
  });
});

describe('split view (several visible pages)', () => {
  test('visible pages of different rules all count', async () => {
    const yt = await rules.insert(createRule(0, 'WEBSITE', 'youtube.com', { limitMinutesPerDay: 30 }));
    const tw = await rules.insert(createRule(0, 'WEBSITE', 'twitch.tv', { limitMinutesPerDay: 30 }));
    host.fg = [page(1, 'https://youtube.com/'), page(2, 'https://twitch.tv/')];
    await controller.sync();
    clock.advance(MIN);
    await controller.sync();
    expect(usage.value!.ruleMillis[yt]).toBe(MIN);
    expect(usage.value!.ruleMillis[tw]).toBe(MIN);
  });

  test('a group visible twice counts once', async () => {
    const g = await groups.insert(createGroup(0, 'Video', { limitMinutesPerDay: 30 }));
    await rules.insert(createRule(0, 'WEBSITE', 'youtube.com', { groupId: g }));
    await rules.insert(createRule(0, 'WEBSITE', 'twitch.tv', { groupId: g }));
    host.fg = [page(1, 'https://youtube.com/'), page(2, 'https://twitch.tv/')];
    await controller.sync();
    clock.advance(MIN);
    await controller.sync();
    expect(usage.value!.groupMillis[g]).toBe(MIN);
  });

  test('a blocked page beside an allowed one is blocked, the other keeps counting', async () => {
    await rules.insert(createRule(0, 'WEBSITE', 'reddit.com'));
    const yt = await rules.insert(createRule(0, 'WEBSITE', 'youtube.com', { limitMinutesPerDay: 30 }));
    host.fg = [page(1, 'https://youtube.com/'), page(2, 'https://reddit.com/')];
    await controller.sync();
    expect(host.blocked.map((b) => b.tabId)).toEqual([2]);
    clock.advance(MIN);
    await controller.sync();
    expect(usage.value!.ruleMillis[yt]).toBe(MIN);
  });

  test('each visible page shows its own countdown; next check at the earliest limit', async () => {
    await rules.insert(createRule(0, 'WEBSITE', 'youtube.com', { limitMinutesPerDay: 3 }));
    await rules.insert(createRule(0, 'WEBSITE', 'twitch.tv', { limitMinutesPerDay: 4 }));
    host.fg = [page(1, 'https://youtube.com/'), page(2, 'https://twitch.tv/')];
    expect((await controller.sync()).nextCheckInMillis).toBe(3 * MIN);
    expect(host.countdowns.get(1)).toBe(3 * MIN);
    expect(host.countdowns.get(2)).toBe(4 * MIN);
    host.fg = [page(2, 'https://twitch.tv/')];
    await controller.sync();
    expect(host.countdowns.get(1)).toBeNull();
  });
});

describe('clock anchor (per browser session)', () => {
  test('the anchor is kept across periods within a session', async () => {
    await controller.sync();
    expect((await state.current()).trackedPeriod).toMatchObject({ anchorWallMillis: NOON, startElapsedMillis: 10_000, startBootId: 1 });
    clock.advance(12 * 60 * MIN); // past midnight
    await controller.sync();
    expect((await state.current()).trackedPeriod).toMatchObject({ startMillis: Date.UTC(2027, 0, 16), anchorWallMillis: NOON, startElapsedMillis: 10_000 });
  });

  test('setting the clock forward does not end the period', async () => {
    const id = await rules.insert(createRule(0, 'WEBSITE', 'youtube.com', { limitMinutesPerDay: 60 }));
    host.fg = [page(1, 'https://youtube.com/')];
    await controller.sync();
    clock.advance(MIN);
    clock.wall += 2 * 24 * 60 * MIN; // only one minute really passed
    await controller.sync();
    expect(usage.value!.periodStartMillis).toBe(Date.UTC(2027, 0, 15));
    expect(usage.value!.ruleMillis[id]).toBe(MIN);
  });

  test('a new session or a period stored without anchor takes a new one', async () => {
    await state.update((s) => ({ ...s, trackedPeriod: { startMillis: Date.UTC(2027, 0, 15), endMillis: Date.UTC(2027, 0, 16), startElapsedMillis: 5, startBootId: 1, anchorWallMillis: null } }));
    await controller.sync();
    expect((await state.current()).trackedPeriod).toMatchObject({ startMillis: Date.UTC(2027, 0, 15), anchorWallMillis: NOON, startElapsedMillis: 10_000 });
    clock.advance(MIN);
    clock.boot = 2;
    clock.elapsed = 3;
    await controller.sync();
    expect((await state.current()).trackedPeriod).toMatchObject({ anchorWallMillis: NOON + MIN, startElapsedMillis: 3, startBootId: 2 });
  });
});

describe('schedules', () => {
  // NOON (2027-01-15) is a Friday (ISO day 5); the zone is UTC.
  const FRI = 5;
  const at = (hour: number, minute = 0, day = 15) => Date.UTC(2027, 0, day, hour, minute);
  let schedules: FakeScheduleStore;

  beforeEach(() => {
    schedules = new FakeScheduleStore();
    controller = new BlockingController(clock, state, rules, groups, usage, segments, host, () => 'UTC', schedules);
  });

  async function scheduled(windows: ScheduleWindow[], outside: WindowMode = 'FREE', outsideMinutes = 0): Promise<number> {
    const id = await schedules.insert(createSchedule(0, 'S', { windows, outside, outsideMinutes }));
    return rules.insert(createRule(0, 'WEBSITE', 'youtube.com', { scheduleId: id }));
  }

  test('a full-block window blocks and says when it is free again', async () => {
    await scheduled([scheduleWindow(1, FRI, 11 * 60, 2 * 60, 'BLOCK')]);
    host.fg = [page(1, 'https://youtube.com/')];
    await controller.sync();
    expect(host.blocked).toEqual([
      { tabId: 1, info: { url: 'https://youtube.com/', reason: 'SCHEDULE', subject: 'youtube.com', resetAtMillis: null, schedule: true, untilMillis: at(13) } },
    ]);
  });

  test('a window starting blocks background tabs too; the next check is at the segment change', async () => {
    await scheduled([scheduleWindow(1, FRI, 12 * 60 + 30, 30, 'BLOCK')]);
    host.others = [page(2, 'https://youtube.com/')];
    expect((await controller.sync()).nextCheckInMillis).toBe(30 * MIN);
    expect(host.blocked).toEqual([]);
    clock.advance(30 * MIN);
    await controller.sync();
    expect(host.blocked.map((b) => [b.tabId, b.info.reason])).toEqual([[2, 'SCHEDULE']]);
  });

  test('the countdown also runs before a schedule switches to full block', async () => {
    await scheduled([scheduleWindow(1, FRI, 12 * 60, 4, 'FREE')], 'BLOCK');
    host.fg = [page(1, 'https://youtube.com/')];
    expect((await controller.sync()).nextCheckInMillis).toBe(4 * MIN);
    expect(host.countdowns.get(1)).toBe(4 * MIN);
    expect(segments.value).toBeNull(); // nothing is counted
    clock.advance(4 * MIN);
    await controller.sync();
    expect(host.blocked[0]!.info).toMatchObject({ reason: 'SCHEDULE', untilMillis: at(12, 0, 22) }); // next Friday's free window
    expect(host.countdowns.get(1)).toBeNull();
  });

  test('a timer window counts its own budget, also across the daily reset', async () => {
    const id = await scheduled([scheduleWindow(1, FRI, 23 * 60, 2 * 60, 'TIMER', 3)]);
    const key = `r${id}|1/w1@2027-01-15`;
    clock.wall = at(23, 58);
    host.fg = [page(1, 'https://youtube.com/')];
    expect((await controller.sync()).nextCheckInMillis).toBe(2 * MIN); // the period ends first
    expect(segments.value!.countedWindowKeys).toEqual([key]);
    clock.advance(MIN);
    await controller.sync();
    expect(usage.value!.windowMillis).toEqual({ [key]: MIN });
    expect(usage.value!.ruleMillis[id]).toBeUndefined();

    clock.advance(2 * MIN); // 00:01 – a new period, the window's budget stays
    await controller.sync();
    expect(usage.value!.periodStartMillis).toBe(Date.UTC(2027, 0, 16));
    expect(usage.value!.windowMillis![key]).toBe(MIN); // time across the reset isn't counted
    clock.advance(MIN);
    await controller.sync();
    clock.advance(MIN);
    await controller.sync();
    expect(usage.value!.windowMillis![key]).toBe(3 * MIN);
    // Used up: blocked until the window ends.
    expect(host.blocked.at(-1)!.info).toMatchObject({ reason: 'LIMIT_REACHED', schedule: true, resetAtMillis: null, untilMillis: at(1, 0, 16) });
  });

  test('window budgets of a group count once, with the countdown', async () => {
    const sid = await schedules.insert(createSchedule(0, 'S', { windows: [scheduleWindow(1, FRI, 12 * 60, 60, 'TIMER', 5)], outside: 'BLOCK' }));
    const g = await groups.insert(createGroup(0, 'Video', { scheduleId: sid }));
    await rules.insert(createRule(0, 'WEBSITE', 'youtube.com', { groupId: g }));
    await rules.insert(createRule(0, 'WEBSITE', 'twitch.tv', { groupId: g }));
    host.fg = [page(1, 'https://youtube.com/'), page(2, 'https://twitch.tv/')];
    await controller.sync();
    expect(host.countdowns.get(1)).toBe(5 * MIN);
    clock.advance(MIN);
    await controller.sync();
    expect(usage.value!.windowMillis).toEqual({ [`g${g}|${sid}/w1@2027-01-15`]: MIN });
    expect(usage.value!.groupMillis[g]).toBeUndefined();
  });

  test('the outside timer counts like a daily limit', async () => {
    const id = await scheduled([scheduleWindow(1, FRI, 20 * 60, 60, 'FREE')], 'TIMER', 1);
    host.fg = [page(1, 'https://youtube.com/')];
    await controller.sync();
    clock.advance(MIN);
    await controller.sync();
    expect(usage.value!.ruleMillis[id]).toBe(MIN);
    expect(host.blocked.at(-1)!.info).toMatchObject({ reason: 'LIMIT_REACHED', schedule: true, resetAtMillis: null, untilMillis: at(20) });
  });

  test('an unknown schedule blocks', async () => {
    await rules.insert(createRule(0, 'WEBSITE', 'youtube.com', { scheduleId: 42 }));
    host.fg = [page(1, 'https://youtube.com/')];
    await controller.sync();
    expect(host.blocked[0]!.info).toMatchObject({ reason: 'SCHEDULE', schedule: true, untilMillis: null });
  });

  test('window budgets of windows that started over two days ago are dropped', async () => {
    usage.value = { periodStartMillis: Date.UTC(2027, 0, 15), periodEndMillis: Date.UTC(2027, 0, 16), ruleMillis: {}, groupMillis: {}, windowMillis: { 'r1|1/w1@2027-01-12': 1, 'r1|1/w1@2027-01-13': 2 } };
    await controller.sync();
    expect(usage.value.windowMillis).toEqual({ 'r1|1/w1@2027-01-13': 2 });
  });
});

describe('moving a rule between groups', () => {
  /** n minutes of use, synced every minute (as the 30 s alarm does). */
  async function use(n: number) {
    for (let i = 0; i < n; i++) {
      clock.advance(MIN);
      await controller.sync();
    }
  }

  test('the used time goes along – moving into a fresh group does not start a new quota', async () => {
    const id = await rules.insert(createRule(0, 'WEBSITE', 'youtube.com', { limitMinutesPerDay: 30 }));
    const g = await groups.insert(createGroup(0, 'Fresh', { limitMinutesPerDay: 20 }));
    host.fg = [page(1, 'https://youtube.com/')];
    await controller.sync();
    await use(10);
    expect(usage.value!.ruleMillis[id]).toBe(10 * MIN);

    clock.advance(MIN); // not synced yet – still counts for the rule before the move
    await rules.update({ ...(await rules.get(id))!, groupId: g });
    await controller.carryOver(id, null, g);
    expect(usage.value!.groupMillis[g]).toBe(11 * MIN);
    await controller.sync(); // the rule change triggers a sync (storage.onChanged)

    await use(9); // the group's 20 minutes are used up now, not after a fresh 20
    expect(host.blocked.at(-1)?.info.reason).toBe('LIMIT_REACHED');
  });

  test('a target that already used more keeps its time', async () => {
    const id = await rules.insert(createRule(0, 'WEBSITE', 'youtube.com', { limitMinutesPerDay: 30 }));
    const g = await groups.insert(createGroup(0, 'Busy', { limitMinutesPerDay: 60 }));
    await rules.insert(createRule(0, 'WEBSITE', 'twitch.tv', { groupId: g }));
    host.fg = [page(1, 'https://twitch.tv/')];
    await controller.sync();
    await use(15);
    host.fg = [page(1, 'https://youtube.com/')];
    await controller.sync();
    await use(5);
    host.fg = [];
    await controller.sync();
    await controller.carryOver(id, null, g);
    expect(usage.value!.groupMillis[g]).toBe(15 * MIN);
  });
});
