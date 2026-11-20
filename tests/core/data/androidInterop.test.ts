// SPDX-License-Identifier: GPL-3.0-or-later
// Import of a real export file written by the Android app (its own BackupCodec / TotpTransfer,
// via a JVM unit test). The reverse direction – a browser export imported by the Android app's
// code – was checked the same way; see docs/development.md ("Compatibility with the Android app").
import fs from 'node:fs';
import { expect, test } from 'vitest';
import { BackupCodec } from '@/core/data/backup';
import { RuleRepository } from '@/core/data/ruleRepository';
import { UnlockGate } from '@/core/data/unlockGate';
import { PolicyEngine } from '@/core/policy/policyEngine';
import { RecoveryCode } from '@/core/unlock/recoveryCode';
import { TotpTransfer } from '@/core/unlock/totpTransfer';
import { FakeClock, FakeGroupStore, FakeRuleStore, FakeStateStore } from '../../testing/fakes';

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
