// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, test } from 'vitest';
import { defaultAppState } from '@/core/data/appState';
import { BackupCodec, backupFile, backupGroup, backupRule, backupSchedule } from '@/core/data/backup';
import { RuleRepository } from '@/core/data/ruleRepository';
import { UnlockGate } from '@/core/data/unlockGate';
import { scheduleWindow } from '@/core/policy/schedule';
import { FakeClock, FakeGroupStore, FakeRuleStore, FakeStateStore } from '../../testing/fakes';

describe('Backup', () => {
  const state = new FakeStateStore(defaultAppState({ unlock: { method: 'PASSWORD', passwordHash: 'x' }, settings: { setupComplete: true, onlyLooseningNeedsCode: true } }));
  const gate = new UnlockGate(state, new FakeClock());

  function newRepo(): [RuleRepository, FakeRuleStore] {
    const store = new FakeRuleStore();
    return [new RuleRepository(store, new FakeGroupStore(store), gate), store];
  }

  test('export / import round trip', async () => {
    const [source] = newRepo();
    const g = await source.createGroup('Social', 30);
    await source.add('WEBSITE', 'instagram.com', null, g);
    await source.add('WEBSITE', 'reddit.com', 15);
    await source.add('APP', 'com.instagram.android'); // phone rules survive a round trip
    const json = BackupCodec.encode(await source.exportBackup());
    expect(json.includes('passwordHash') || json.includes('secret')).toBe(false);

    const [target, targetStore] = newRepo();
    expect(await target.importBackup(BackupCodec.decode(json))).toEqual({ groupsAdded: 1, rulesAdded: 3, skipped: 0 });
    expect(new Set((await targetStore.all()).map((r) => r.target))).toEqual(new Set(['instagram.com', 'reddit.com', 'com.instagram.android']));
  });

  test('JSON matches the Android export (field names, defaults, nulls)', () => {
    const json = BackupCodec.encode(backupFile({ groups: [backupGroup('Social', { limitMinutesPerDay: 30 })], rules: [backupRule('WEBSITE', 'reddit.com', { group: 'Social' })] }));
    expect(JSON.parse(json)).toEqual({
      format: 'lares-rules',
      groups: [{ name: 'Social', limitMinutesPerDay: 30, enabled: true, schedule: null }],
      rules: [{ type: 'WEBSITE', target: 'reddit.com', limitMinutesPerDay: null, enabled: true, group: 'Social', schedule: null }],
      guardianTotp: null,
      schedules: [],
    });
    expect(json.startsWith('{\n    "format": "lares-rules",')).toBe(true);
  });

  test('schedules in the JSON match the Android export', () => {
    const json = BackupCodec.encode(
      backupFile({
        groups: [backupGroup('Social', { schedule: 'School' })],
        rules: [backupRule('WEBSITE', 'reddit.com', { schedule: 'School' })],
        schedules: [backupSchedule('School', { outside: 'TIMER', outsideMinutes: 60, windows: [scheduleWindow(1, 1, 540, 480, 'BLOCK'), scheduleWindow(2, 2, 960, 60, 'TIMER', 15, 1)] })],
      }),
    );
    expect(JSON.parse(json)).toEqual({
      format: 'lares-rules',
      groups: [{ name: 'Social', limitMinutesPerDay: null, enabled: true, schedule: 'School' }],
      rules: [{ type: 'WEBSITE', target: 'reddit.com', limitMinutesPerDay: null, enabled: true, group: null, schedule: 'School' }],
      guardianTotp: null,
      schedules: [
        {
          name: 'School',
          outside: 'TIMER',
          outsideMinutes: 60,
          windows: [
            { id: 1, day: 1, startMinute: 540, lengthMinutes: 480, mode: 'BLOCK', minutes: 0, shareGroup: null },
            { id: 2, day: 2, startMinute: 960, lengthMinutes: 60, mode: 'TIMER', minutes: 15, shareGroup: 1 },
          ],
        },
      ],
    });
    expect(BackupCodec.decode(json)).toEqual(JSON.parse(json));
    // kotlinx defaults: outside BLOCK, minutes 0, shareGroup null.
    const minimal = BackupCodec.decode('{"schedules":[{"name":"x","windows":[{"id":1,"day":3,"startMinute":0,"lengthMinutes":30,"mode":"FREE"}]}]}');
    expect(minimal.schedules).toEqual([backupSchedule('x', { windows: [scheduleWindow(1, 3, 0, 30, 'FREE')] })]);
    expect(() => BackupCodec.decode('{"schedules":[{"name":"x","outside":"MAYBE"}]}')).toThrow();
    expect(() => BackupCodec.decode('{"schedules":[{"name":"x","windows":[{"id":1}]}]}')).toThrow();
  });

  test('decodes an Android export with defaults omitted and unknown keys', () => {
    const android = `{"format":"lares-rules","rules":[{"type":"APP","target":"com.reddit.frontpage","extra":1},
      {"type":"WEBSITE","target":"reddit.com","limitMinutesPerDay":20,"enabled":false,"group":null}],"futureField":true}`;
    expect(BackupCodec.decode(android)).toEqual(
      backupFile({
        rules: [backupRule('APP', 'com.reddit.frontpage'), backupRule('WEBSITE', 'reddit.com', { limitMinutesPerDay: 20, enabled: false })],
      }),
    );
  });

  test('import only adds and never loosens', async () => {
    const [repo, store] = newRepo();
    const existingGroup = await repo.createGroup('Social', 10);
    await repo.add('WEBSITE', 'reddit.com'); // always blocked
    const backup = backupFile({
      groups: [backupGroup('Social', { limitMinutesPerDay: 999 })],
      rules: [
        backupRule('WEBSITE', 'reddit.com', { limitMinutesPerDay: 999 }), // already there → skipped
        backupRule('WEBSITE', 'instagram.com', { group: 'Social' }),
        backupRule('WEBSITE', 'not a url'),
      ],
    });
    expect(await repo.importBackup(backup)).toEqual({ groupsAdded: 0, rulesAdded: 1, skipped: 2 });
    expect((await store.all()).find((r) => r.target === 'reddit.com')!.limitMinutesPerDay).toBeNull(); // still always blocked
    expect((await store.all()).find((r) => r.target === 'instagram.com')!.groupId).toBe(existingGroup);
  });

  test('rejects foreign files', () => {
    expect(() => BackupCodec.decode('{"format":"something-else"}')).toThrow();
    expect(() => BackupCodec.decode('hello')).toThrow();
    expect(() => BackupCodec.decode('[]')).toThrow();
    expect(() => BackupCodec.decode('{"rules":[{"type":"PHONE","target":"x"}]}')).toThrow();
    expect(() => BackupCodec.decode('{"rules":[{"type":"WEBSITE"}]}')).toThrow();
    expect(() => BackupCodec.decode('{"rules":[{"type":"WEBSITE","target":"a.com","enabled":null}]}')).toThrow();
  });
});
