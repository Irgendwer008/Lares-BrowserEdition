// SPDX-License-Identifier: GPL-3.0-or-later
// Import of a real export file written by the Android app (its own BackupCodec / TotpTransfer,
// via a JVM unit test). The reverse direction – a browser export imported by the Android app's
// code – was checked the same way; see docs/development.md ("Compatibility with the Android app").
import fs from 'node:fs';
import { expect, test } from 'vitest';
import { BackupCodec } from '@/core/data/backup';
import { RuleRepository } from '@/core/data/ruleRepository';
import { ScheduleRepository } from '@/core/data/scheduleRepository';
import { createSchedule, scheduleWindow } from '@/core/policy/schedule';
import { UnlockGate } from '@/core/data/unlockGate';
import { PolicyEngine } from '@/core/policy/policyEngine';
import { RecoveryCode } from '@/core/unlock/recoveryCode';
import { TotpTransfer } from '@/core/unlock/totpTransfer';
import { FakeClock, FakeGroupStore, FakeRuleStore, FakeScheduleStore, FakeStateStore } from '../../testing/fakes';

const file = fs.readFileSync(new URL('../../fixtures/android-export.json', import.meta.url), 'utf8');

test('an Android export imports with groups, limits and app rules', async () => {
  const rules = new FakeRuleStore();
  const groups = new FakeGroupStore(rules);
  const repo = new RuleRepository(rules, groups, new UnlockGate(new FakeStateStore(), new FakeClock()));
  const backup = BackupCodec.decode(file);
  expect(await repo.importBackup(backup)).toEqual({ groupsAdded: 1, rulesAdded: 5, skipped: 0 });

  const [social] = await groups.all();
  expect(social).toMatchObject({ name: 'Social', limitMinutesPerDay: 20, enabled: true });
  expect((await rules.all()).map((r) => [r.type, r.target, r.limitMinutesPerDay, r.groupId])).toEqual([
    ['APP', 'com.instagram.android', 20, social!.id],
    ['WEBSITE', 'instagram.com', 20, social!.id],
    ['WEBSITE', 'tiktok.com', null, null],
    ['WEBSITE', 'youtube.com/shorts', 10, null],
    ['APP', 'com.reddit.frontpage', 5, null],
  ]);

  // Website rules apply; app rules are kept (for the export back to a phone) but never match.
  const snapshot = { rules: await rules.all(), groups: new Map((await groups.all()).map((g) => [g.id, g])) };
  expect(PolicyEngine.evaluate('https://www.tiktok.com/', snapshot).kind).toBe('block');
  expect(PolicyEngine.evaluate('https://www.instagram.com/', snapshot)).toMatchObject({ kind: 'allow', countedGroupIds: [social!.id] });

  // Exporting again keeps the app rules for the phone.
  const again = BackupCodec.decode(BackupCodec.encode(await repo.exportBackup()));
  expect(again.rules.filter((r) => r.type === 'APP').map((r) => r.target)).toEqual(['com.instagram.android', 'com.reddit.frontpage']);
});

test('the authenticator code from the phone opens with its recovery code', async () => {
  const backup = BackupCodec.decode(file);
  const secret = await TotpTransfer.open(backup.guardianTotp!, RecoveryCode.normalize('abcde fghjk mnpqr stvwx')!);
  expect(secret).toEqual(Uint8Array.from({ length: 20 }, (_, i) => i + 1));
  expect(await TotpTransfer.open(backup.guardianTotp!, RecoveryCode.normalize('ABCDE-FGHJK-MNPQR-STVWY')!)).toBeNull();
});

test('an Android 1.2 export with a schedule imports with its windows, and the rules use it', async () => {
  const file12 = fs.readFileSync(new URL('../../fixtures/android-export-1.2.json', import.meta.url), 'utf8');
  const rules = new FakeRuleStore();
  const groups = new FakeGroupStore(rules);
  const schedules = new FakeScheduleStore();
  const repo = new RuleRepository(rules, groups, new UnlockGate(new FakeStateStore(), new FakeClock()), undefined, schedules);
  expect(await repo.importBackup(BackupCodec.decode(file12))).toEqual({ groupsAdded: 0, rulesAdded: 2, skipped: 0 });

  const [evenings] = await schedules.all();
  expect(evenings).toMatchObject({ name: 'Evenings', outside: 'BLOCK', outsideMinutes: 0 });
  expect(evenings!.windows.map((w) => [w.day, w.startMinute, w.lengthMinutes, w.mode, w.minutes])).toEqual([
    [1, 20 * 60, 4 * 60, 'TIMER', 45],
    [3, 21 * 60, 10 * 60, 'BLOCK', 0], // across midnight
    [7, 10 * 60, 2 * 60, 'FREE', 0],
  ]);
  expect((await rules.all()).map((r) => [r.type, r.target, r.scheduleId])).toEqual([
    ['WEBSITE', 'twitch.tv', evenings!.id],
    ['APP', 'tv.twitch.android.app', evenings!.id],
  ]);

  // Exporting again gives the same schedule and references back.
  const again = BackupCodec.decode(BackupCodec.encode(await repo.exportBackup()));
  expect(again.schedules).toEqual(BackupCodec.decode(file12).schedules);
  expect(again.rules.map((r) => r.schedule)).toEqual(['Evenings', 'Evenings']);
});

test('the same data exports byte-identical to the Android app (1.2, a61725b)', async () => {
  // tests/fixtures/android-export-1.2-full.json was written by the Android app's RuleRepository /
  // ScheduleRepository / BackupCodec from exactly these steps (a JVM unit test in the Android project).
  const expected = fs.readFileSync(new URL('../../fixtures/android-export-1.2-full.json', import.meta.url), 'utf8');
  const rules = new FakeRuleStore();
  const groups = new FakeGroupStore(rules);
  const schedules = new FakeScheduleStore();
  const gate = new UnlockGate(new FakeStateStore(), new FakeClock());
  const sched = new ScheduleRepository(schedules, rules, groups, gate);
  const repo = new RuleRepository(rules, groups, gate, undefined, schedules);
  const a = await sched.create(
    createSchedule(0, 'School days', {
      outside: 'TIMER',
      outsideMinutes: 60,
      windows: [
        scheduleWindow(1, 1, 480, 360, 'BLOCK'),
        scheduleWindow(2, 2, 900, 60, 'TIMER', 20, 1),
        scheduleWindow(3, 2, 1080, 60, 'TIMER', 20, 1),
        scheduleWindow(4, 5, 1320, 540, 'BLOCK'),
        scheduleWindow(5, 6, 840, 240, 'FREE'),
      ],
    }),
  );
  const b = await sched.create(createSchedule(0, 'Evenings', { outside: 'BLOCK', windows: [scheduleWindow(1, 1, 1200, 240, 'TIMER', 45), scheduleWindow(2, 7, 600, 120, 'FREE')] }));
  const social = await repo.createGroup('Social', null, a);
  const video = await repo.createGroup('Video', 30);
  await repo.add('WEBSITE', 'youtube.com', null, null, a);
  await repo.add('WEBSITE', 'instagram.com', null, social);
  await repo.add('WEBSITE', 'twitch.tv', null, video);
  await repo.add('WEBSITE', 'reddit.com');
  await repo.add('WEBSITE', 'news.ycombinator.com', 15);
  const shorts = await repo.add('WEBSITE', 'youtube.com/shorts', 5);
  if (shorts.kind === 'added') await repo.setEnabled(shorts.id, false);
  await repo.add('APP', 'com.example.app', null, null, b);
  await repo.add('WEBSITE', 'tiktok.com', null, null, b);
  const exported = BackupCodec.encode({ ...(await repo.exportBackup()), guardianTotp: 'lares-totp-v1$fixed' });
  expect(exported).toBe(expected);
  // …and reading it back gives the same file again.
  expect(BackupCodec.encode(BackupCodec.decode(expected))).toBe(expected);
});
