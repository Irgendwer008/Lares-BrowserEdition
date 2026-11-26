// SPDX-License-Identifier: GPL-3.0-or-later
import { ChangePolicy } from '../policy/changePolicy';
import { copyGroup, copyRule, createGroup, createRule, ruleKey, scheduleOf, type Rule, type RuleGroup, type RuleType } from '../policy/rule';
import { createSchedule, isValidSchedule, type Schedule } from '../policy/schedule';
import { UrlMatcher, webAddressToString } from '../policy/urlMatcher';
import type { Unsubscribe } from './appState';
import { backupFile, type BackupFile, type BackupSchedule, type ImportResult } from './backup';
import type { ScheduleStore } from './scheduleRepository';
import type { UnlockGate } from './unlockGate';

/** Persistence for rules (platform storage in production, in-memory in tests). */
export interface RuleStore {
  all(): Promise<Rule[]>;
  get(id: number): Promise<Rule | null>;
  /** Assigns a new id (the given one is ignored). @return the new id. */
  insert(rule: Rule): Promise<number>;
  update(rule: Rule): Promise<void>;
  delete(id: number): Promise<void>;
  subscribe(listener: (rules: readonly Rule[]) => void): Unsubscribe;
}

/** Persistence for rule groups. */
export interface GroupStore {
  all(): Promise<RuleGroup[]>;
  get(id: number): Promise<RuleGroup | null>;
  /** Assigns a new id. @return the new id. */
  insert(group: RuleGroup): Promise<number>;
  update(group: RuleGroup): Promise<void>;
  /** Deletes the group together with all its member rules. */
  deleteWithMembers(id: number): Promise<void>;
  subscribe(listener: (groups: readonly RuleGroup[]) => void): Unsubscribe;
}

export type AddRuleResult =
  | { readonly kind: 'added'; readonly id: number }
  /** The same target is already a rule here (among single rules, or in the same group). */
  | { readonly kind: 'duplicate'; readonly existing: Rule }
  | { readonly kind: 'invalidTarget' };

/**
 * Moves the time already used along with a rule that changes group (see UsageCounter.carryOver)
 * – otherwise moving it into a fresh group with a lower limit would be "tightening" and still
 * start a new quota.
 */
export type UsageTransfer = (ruleId: number, fromGroup: number | null, toGroup: number | null) => Promise<void>;

const NO_USAGE_TRANSFER: UsageTransfer = async () => {};

const PACKAGE_NAME = /^[A-Za-z][A-Za-z0-9_]*(\.[A-Za-z][A-Za-z0-9_]*)+$/;

/**
 * All rule and group changes go through here. They throw CodeRequiredError unless the app is
 * unlocked – every change by default, only loosening ones with "only loosening needs the code"
 * (UnlockGate.checkRuleChange). Creating an empty group restricts nothing and stays free.
 */
export class RuleRepository {
  constructor(
    private readonly store: RuleStore,
    private readonly groupStore: GroupStore,
    private readonly gate: UnlockGate,
    private readonly usage: UsageTransfer = NO_USAGE_TRANSFER,
    /** For the export / import of schedules (null: schedules are left out). */
    private readonly schedules: ScheduleStore | null = null,
  ) {}

  static normalizeTarget(type: RuleType, target: string): string | null {
    if (type === 'APP') {
      const t = target.trim();
      return PACKAGE_NAME.test(t) ? t : null;
    }
    const a = UrlMatcher.normalizeRule(target);
    return a ? webAddressToString(a) : null;
  }

  rules(): Promise<Rule[]> {
    return this.store.all();
  }

  groups(): Promise<RuleGroup[]> {
    return this.groupStore.all();
  }

  // ---- Rules ---------------------------------------------------------------------------------

  /**
   * @param groupId add the rule as a member of this group (its limit / schedule then applies).
   * @param scheduleId use this schedule instead of [limitMinutesPerDay].
   */
  async add(
    type: RuleType,
    target: string,
    limitMinutesPerDay: number | null = null,
    groupId: number | null = null,
    scheduleId: number | null = null,
  ): Promise<AddRuleResult> {
    if (limitMinutesPerDay !== null && limitMinutesPerDay < 0) return { kind: 'invalidTarget' };
    const normalized = RuleRepository.normalizeTarget(type, target);
    if (normalized === null) return { kind: 'invalidTarget' };
    let group: RuleGroup | null = null;
    if (groupId !== null) {
      group = await this.groupStore.get(groupId);
      if (group === null) return { kind: 'invalidTarget' };
    }
    const rule = createRule(0, type, normalized, {
      // Keep the group's limit / schedule as the rule's own, in case it's taken out of the group later.
      limitMinutesPerDay: group !== null ? group.limitMinutesPerDay : limitMinutesPerDay,
      groupId,
      scheduleId: group !== null ? scheduleOf(group) : scheduleId,
    });
    // Duplicates only count within the same scope: a target may be a single rule *and* a group
    // member at the same time – then both limits apply (whichever is reached first blocks).
    const key = ruleKey(rule);
    const existing = (await this.store.all()).find((r) => ruleKey(r) === key && r.groupId === groupId);
    if (existing) return { kind: 'duplicate', existing };
    await this.gate.checkRuleChange('TIGHTENING');
    return { kind: 'added', id: await this.store.insert(rule) };
  }

  /**
   * Adds several rules at once (templates). Targets that already exist in the same scope
   * (single rules, or the same group) are skipped.
   * @return how many rules were added.
   */
  async addAll(
    targets: readonly (readonly [RuleType, string])[],
    limitMinutesPerDay: number | null,
    groupId: number | null = null,
    scheduleId: number | null = null,
  ): Promise<number> {
    let count = 0;
    for (const [type, target] of targets) {
      if ((await this.add(type, target, limitMinutesPerDay, groupId, scheduleId)).kind === 'added') count++;
    }
    return count;
  }

  /** Changes limit / schedule / enabled state / target / group of an existing rule. */
  async update(rule: Rule): Promise<void> {
    const old = await this.store.get(rule.id);
    if (old === null) throw new Error(`unknown rule ${rule.id}`);
    const normalized = RuleRepository.normalizeTarget(rule.type, rule.target);
    if (normalized === null) throw new Error('invalid target');
    const next = copyRule(rule, { target: normalized });
    if (next.groupId !== null && (await this.groupStore.get(next.groupId)) === null) throw new Error(`unknown group ${next.groupId}`);
    await this.gate.checkRuleChange(ChangePolicy.classifyInGroups(old, next, await this.groupMap()));
    await this.store.update(next);
    if (old.groupId !== next.groupId) await this.usage(next.id, old.groupId, next.groupId);
  }

  async setEnabled(id: number, enabled: boolean): Promise<void> {
    const old = await this.store.get(id);
    if (old !== null) await this.update({ ...old, enabled });
  }

  /** Mode (limit / schedule) and on/off in one atomic change (one policy check for both). */
  async updateRule(id: number, limitMinutesPerDay: number | null, enabled: boolean, scheduleId: number | null = null): Promise<void> {
    const old = await this.store.get(id);
    if (old !== null) await this.update(copyRule(old, { limitMinutesPerDay, enabled, scheduleId }));
  }

  /**
   * Moves a rule into a group, or out of it ([groupId] = null). If the destination already has a
   * rule for the same target, nothing happens (no duplicates, and removing this one could loosen).
   */
  async setGroup(id: number, groupId: number | null): Promise<void> {
    const old = await this.store.get(id);
    if (old === null) return;
    const key = ruleKey(old);
    if ((await this.store.all()).some((r) => r.id !== id && r.groupId === groupId && ruleKey(r) === key)) return;
    await this.update({ ...old, groupId });
  }

  async remove(id: number): Promise<void> {
    const old = await this.store.get(id);
    if (old === null) return;
    await this.gate.checkRuleChange(ChangePolicy.classifyInGroups(old, null, await this.groupMap()));
    await this.store.delete(id);
  }

  // ---- Groups --------------------------------------------------------------------------------

  /** Creating a group is free (it restricts nothing until members are added). */
  async createGroup(name: string, limitMinutesPerDay: number | null, scheduleId: number | null = null): Promise<number> {
    if (name.trim().length === 0) throw new Error('name must not be blank');
    return this.groupStore.insert(createGroup(0, name.trim(), { limitMinutesPerDay, scheduleId }));
  }

  /** Creates a group and adds [targets] as members. @return the group id. */
  async createGroupWith(
    name: string,
    limitMinutesPerDay: number | null,
    targets: readonly (readonly [RuleType, string])[],
    scheduleId: number | null = null,
  ): Promise<number> {
    // Checked first, so no empty group is left behind if the code is needed for the members.
    if (targets.length > 0) await this.gate.checkRuleChange('TIGHTENING');
    const id = await this.createGroup(name, limitMinutesPerDay, scheduleId);
    await this.addAll(targets, limitMinutesPerDay, id);
    return id;
  }

  async updateGroup(group: RuleGroup): Promise<void> {
    if (group.name.trim().length === 0) throw new Error('name must not be blank');
    const old = await this.groupStore.get(group.id);
    if (old === null) throw new Error(`unknown group ${group.id}`);
    await this.gate.checkRuleChange(ChangePolicy.classifyGroup(old, group, await this.hasActiveMembers(group.id)));
    await this.groupStore.update(copyGroup(group, { name: group.name.trim() }));
  }

  async setGroupEnabled(id: number, enabled: boolean): Promise<void> {
    const old = await this.groupStore.get(id);
    if (old !== null) await this.updateGroup({ ...old, enabled });
  }

  /** Deletes the group and its members (loosening if the group restricts anything). */
  async deleteGroup(id: number): Promise<void> {
    const old = await this.groupStore.get(id);
    if (old === null) return;
    await this.gate.checkRuleChange(ChangePolicy.classifyGroup(old, null, await this.hasActiveMembers(id)));
    await this.groupStore.deleteWithMembers(id);
  }

  // ---- Backup --------------------------------------------------------------------------------

  /** Rules, groups and schedules (incl. imported APP rules); the caller adds `guardianTotp` if wanted. */
  async exportBackup(): Promise<BackupFile> {
    const groups = await this.groupStore.all();
    const names = new Map(groups.map((g) => [g.id, g.name]));
    const scheduleList = this.schedules !== null ? await this.schedules.all() : [];
    const scheduleNames = new Map(scheduleList.map((s) => [s.id, s.name]));
    const scheduleName = (id: number | null) => (id !== null ? (scheduleNames.get(id) ?? null) : null);
    // With a schedule the limit is written as null (= always blocked): older versions that don't
    // know schedules fall back to the strictest mode.
    const limitFor = (limit: number | null, scheduleId: number | null) => (scheduleId !== null ? null : limit);
    return backupFile({
      groups: groups.map((g) => ({
        name: g.name,
        limitMinutesPerDay: limitFor(g.limitMinutesPerDay, scheduleOf(g)),
        enabled: g.enabled,
        schedule: scheduleName(scheduleOf(g)),
      })),
      rules: (await this.store.all()).map((r) => ({
        type: r.type,
        target: r.target,
        limitMinutesPerDay: limitFor(r.limitMinutesPerDay, scheduleOf(r)),
        enabled: r.enabled,
        group: r.groupId !== null ? (names.get(r.groupId) ?? null) : null,
        schedule: scheduleName(scheduleOf(r)),
      })),
      schedules: scheduleList.map((s) => ({ name: s.name, outside: s.outside, outsideMinutes: s.outsideMinutes, windows: s.windows })),
    });
  }

  /**
   * Imports by **adding only**: groups that don't exist yet (matched by name) are created, rules
   * that don't exist yet in their scope are added. Nothing existing is removed or loosened, so it
   * only needs the code if every rule change does. Existing groups keep their own limit.
   * Schedules that don't exist yet (by name) are added too – that always needs the code; a
   * reference to a schedule that isn't there (or invalid) becomes "always blocked".
   */
  async importBackup(backup: BackupFile): Promise<ImportResult> {
    // Adding rules is a rule change (needs the code unless "only loosening needs the code").
    if (backup.rules.length > 0) await this.gate.checkRuleChange('TIGHTENING');
    const scheduleIds = await this.importSchedules(backup.schedules);
    const scheduleFor = (name: string | null) => (name !== null ? (scheduleIds.get(name.trim().toLowerCase()) ?? null) : null);
    const existing = new Map((await this.groupStore.all()).map((g) => [g.name.trim(), g.id]));
    let groupsAdded = 0;
    for (const g of backup.groups) {
      const name = g.name.trim();
      if (name.length === 0 || existing.has(name)) continue;
      const limit = g.schedule !== null || g.limitMinutesPerDay === null ? null : Math.max(g.limitMinutesPerDay, 0);
      existing.set(name, await this.groupStore.insert(createGroup(0, name, { limitMinutesPerDay: limit, enabled: g.enabled, scheduleId: scheduleFor(g.schedule) })));
      groupsAdded++;
    }
    let added = 0;
    let skipped = 0;
    for (const r of backup.rules) {
      const groupId = r.group !== null ? (existing.get(r.group.trim()) ?? null) : null;
      const target = RuleRepository.normalizeTarget(r.type, r.target);
      const key = target !== null ? ruleKey({ type: r.type, target }) : null;
      const duplicate = key !== null && (await this.store.all()).some((x) => x.groupId === groupId && ruleKey(x) === key);
      if (target === null || duplicate || (r.limitMinutesPerDay ?? 0) < 0) {
        skipped++;
        continue;
      }
      // Inserting directly keeps a disabled rule disabled (adding a disabled rule restricts nothing).
      const limit = r.schedule !== null ? null : r.limitMinutesPerDay;
      await this.store.insert(createRule(0, r.type, target, { limitMinutesPerDay: limit, enabled: r.enabled, groupId, scheduleId: scheduleFor(r.schedule) }));
      added++;
    }
    return { groupsAdded, rulesAdded: added, skipped };
  }

  /** @return lower-case name → id for all schedules (existing ones are kept as they are). */
  private async importSchedules(imported: readonly BackupSchedule[]): Promise<Map<string, number>> {
    const store = this.schedules;
    if (store === null) return new Map();
    const ids = new Map((await store.all()).map((s) => [s.name.trim().toLowerCase(), s.id]));
    const fresh = new Map<string, Schedule>();
    for (const b of imported) {
      const s = createSchedule(0, b.name.trim(), { windows: b.windows, outside: b.outside, outsideMinutes: b.outsideMinutes });
      const lower = s.name.toLowerCase();
      if (s.name.length === 0 || ids.has(lower) || fresh.has(lower) || !isValidSchedule(s)) continue;
      fresh.set(lower, s);
    }
    if (fresh.size > 0) await this.gate.check('LOOSENING'); // every schedule change needs the code
    for (const [lower, s] of fresh) ids.set(lower, await store.insert(s));
    return ids;
  }

  private async groupMap(): Promise<Map<number, RuleGroup>> {
    return new Map((await this.groupStore.all()).map((g) => [g.id, g]));
  }

  private async hasActiveMembers(groupId: number): Promise<boolean> {
    return (await this.store.all()).some((r) => r.groupId === groupId && r.enabled);
  }
}
