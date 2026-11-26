// SPDX-License-Identifier: GPL-3.0-or-later
import { beforeEach, describe, expect, test } from 'vitest';
import { CodeRequiredError, defaultAppState } from '@/core/data/appState';
import { BackupCodec } from '@/core/data/backup';
import { RuleRepository } from '@/core/data/ruleRepository';
import { InvalidScheduleError, ScheduleInUseError, ScheduleRepository } from '@/core/data/scheduleRepository';
import { UnlockGate } from '@/core/data/unlockGate';
import { createSchedule, scheduleWindow, type Schedule } from '@/core/policy/schedule';
import { TimedSession } from '@/core/policy/timedSession';
import { expectThrows, FakeClock, FakeGroupStore, FakeRuleStore, FakeScheduleStore, FakeStateStore } from '../../testing/fakes';

const school: Schedule = createSchedule(0, 'School', {
  windows: [scheduleWindow(1, 1, 9 * 60, 8 * 60, 'BLOCK'), scheduleWindow(2, 1, 18 * 60, 60, 'TIMER', 20)],
  outside: 'TIMER',
  outsideMinutes: 60,
});

async function caught(block: () => Promise<unknown>): Promise<unknown> {
  try {
    await block();
  } catch (e) {
    return e;
  }
  return null;
}

describe('ScheduleRepository', () => {
  let clock: FakeClock;
  let state: FakeStateStore;
  let gate: UnlockGate;
  let ruleStore: FakeRuleStore;
  let groupStore: FakeGroupStore;
  let scheduleStore: FakeScheduleStore;
  let schedules: ScheduleRepository;
  let rules: RuleRepository;

  beforeEach(() => {
    clock = new FakeClock();
    // "Only loosening" on: schedules need the code anyway.
    state = new FakeStateStore(defaultAppState({ unlock: { method: 'PASSWORD', passwordHash: 'x' }, settings: { setupComplete: true, onlyLooseningNeedsCode: true } }));
    gate = new UnlockGate(state, clock);
    ruleStore = new FakeRuleStore();
    groupStore = new FakeGroupStore(ruleStore);
    scheduleStore = new FakeScheduleStore();
    schedules = new ScheduleRepository(scheduleStore, ruleStore, groupStore, gate);
    rules = new RuleRepository(ruleStore, groupStore, gate, undefined, scheduleStore);
  });

  const unlock = () => state.update((s) => ({ ...s, unlock: { ...s.unlock, unlockedSession: TimedSession.start(60_000, clock) } }));
  const lock = () => state.update((s) => ({ ...s, unlock: { ...s.unlock, unlockedSession: null } }));

  test('every schedule change needs the code', async () => {
    await expectThrows(() => schedules.create(school), CodeRequiredError);
    await unlock();
    const id = await schedules.create(school);
    await lock();
    await expectThrows(() => schedules.update({ ...school, id, outsideMinutes: 30 }), CodeRequiredError); // even stricter
    await expectThrows(() => schedules.delete(id), CodeRequiredError); // even unused
    expect((await scheduleStore.all()).length).toBe(1);
  });

  test('validation, and deleting only when unused', async () => {
    await unlock();
    const id = await schedules.create(school);
    expect(((await caught(() => schedules.create({ ...school, name: ' school ' }))) as InvalidScheduleError).reason).toBe('DUPLICATE_NAME');
    expect(((await caught(() => schedules.create({ ...school, name: '  ' }))) as InvalidScheduleError).reason).toBe('BLANK_NAME');
    const bad = { ...school, name: 'Bad', windows: [...school.windows, scheduleWindow(3, 1, 10 * 60, 60, 'FREE')] };
    expect(((await caught(() => schedules.create(bad))) as InvalidScheduleError).reason).toBe('INVALID_WINDOWS');

    await rules.add('WEBSITE', 'instagram.com', null, null, id);
    const inUse = (await caught(() => schedules.delete(id))) as ScheduleInUseError;
    expect(inUse).toBeInstanceOf(ScheduleInUseError);
    expect(inUse.usedBy).toEqual(['instagram.com']);
  });

  test('windows are saved sorted, the name trimmed', async () => {
    await unlock();
    const id = await schedules.create({ ...school, name: ' Late ', windows: [...school.windows].reverse() });
    const saved = (await schedules.get(id))!;
    expect(saved.name).toBe('Late');
    expect(saved.windows.map((w) => w.id)).toEqual([1, 2]);
  });

  test('export and import keep schedules, and fall back for old versions', async () => {
    await unlock();
    const id = await schedules.create(school);
    await rules.add('WEBSITE', 'instagram.com', 30, null, id);
    const groupId = await rules.createGroup('Social', 45, id);
    await rules.add('WEBSITE', 'reddit.com', null, groupId);
    const backup = await rules.exportBackup();
    const text = BackupCodec.encode(backup);

    // Older versions read the limit: null = always blocked (never less strict).
    expect(backup.rules.find((r) => r.target === 'instagram.com')!.limitMinutesPerDay).toBeNull();
    expect(backup.groups[0]!.limitMinutesPerDay).toBeNull();
    expect(backup.groups[0]!.schedule).toBe('School');
    expect(backup.rules.find((r) => r.target === 'reddit.com')!.schedule).toBe('School'); // the member's copy

    // A fresh browser.
    const ruleStore2 = new FakeRuleStore();
    const groupStore2 = new FakeGroupStore(ruleStore2);
    const scheduleStore2 = new FakeScheduleStore();
    const rules2 = new RuleRepository(ruleStore2, groupStore2, gate, undefined, scheduleStore2);
    await rules2.importBackup(BackupCodec.decode(text));
    const [imported] = await scheduleStore2.all();
    expect(imported!.windows).toEqual(school.windows);
    expect((await ruleStore2.all()).find((r) => r.target === 'instagram.com')!.scheduleId).toBe(imported!.id);
    expect((await groupStore2.all())[0]!.scheduleId).toBe(imported!.id);

    // Importing schedules needs the code even with "only loosening".
    await lock();
    const store3 = new FakeRuleStore();
    const rules3 = new RuleRepository(store3, new FakeGroupStore(store3), gate, undefined, new FakeScheduleStore());
    await expectThrows(() => rules3.importBackup(BackupCodec.decode(text)), CodeRequiredError);
    // Schedules already there (by name) are kept and need nothing.
    expect((await rules2.importBackup(BackupCodec.decode(text))).skipped).toBe(2);
  });

  test('a reference to a missing schedule becomes always blocked', async () => {
    const text = '{"format":"lares-rules","rules":[{"type":"WEBSITE","target":"reddit.com","limitMinutesPerDay":20,"schedule":"Gone"}]}';
    await rules.importBackup(BackupCodec.decode(text));
    expect((await ruleStore.all())[0]).toMatchObject({ limitMinutesPerDay: null, scheduleId: null });
  });

  test('older files without schedules still import', async () => {
    const old = '{"format":"lares-rules","rules":[{"type":"WEBSITE","target":"instagram.com","limitMinutesPerDay":20}]}';
    expect((await rules.importBackup(BackupCodec.decode(old))).rulesAdded).toBe(1);
    expect((await ruleStore.all())[0]!.scheduleId).toBeNull();
  });

  test('members follow the group, so their old schedule can be deleted', async () => {
    await unlock();
    const s1 = await schedules.create(school);
    const s2 = await schedules.create({ ...school, name: 'Weekend' });
    const g = await rules.createGroup('Social', null, s1);
    await rules.add('WEBSITE', 'instagram.com', null, g); // keeps a copy of s1
    expect((await ruleStore.all())[0]!.scheduleId).toBe(s1);
    await rules.updateGroup({ ...(await groupStore.get(g))!, scheduleId: s2 });
    await schedules.delete(s1); // not "in use" by the member
    expect(await scheduleStore.get(s1)).toBeNull();
  });
});
