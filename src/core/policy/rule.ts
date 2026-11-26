// SPDX-License-Identifier: GPL-3.0-or-later
import { UrlMatcher, webAddressToString } from './urlMatcher';

/**
 * `APP` rules only exist so backups from the Android app import (and export) cleanly; the
 * extension neither shows nor enforces them (see CLAUDE.md, "Browser-specific decisions").
 */
export type RuleType = 'APP' | 'WEBSITE';
export const RULE_TYPES: readonly RuleType[] = ['APP', 'WEBSITE'];

/**
 * A blocked website (target = domain, optionally with a path prefix, e.g. `youtube.com/shorts`)
 * or – imported from Android, ignored here – app (target = package name).
 *
 * `limitMinutesPerDay`: `null` = always blocked, otherwise allowed minutes per usage day.
 *   Ignored while the rule belongs to a group (the group's limit applies) or uses a schedule.
 * `groupId`: group this rule belongs to, or null for a standalone rule.
 * `scheduleId`: the Schedule that applies instead of `limitMinutesPerDay`, or null. Missing in
 *   data stored before schedules existed (= null).
 */
export interface Rule {
  readonly id: number;
  readonly type: RuleType;
  readonly target: string;
  readonly limitMinutesPerDay: number | null;
  readonly enabled: boolean;
  readonly groupId: number | null;
  readonly scheduleId?: number | null;
}

function checkLimit(limit: number | null): void {
  if (limit !== null && !(limit >= 0)) throw new RangeError('limit must be >= 0');
}

/** Creates a rule with the Kotlin defaults (always on, enabled, standalone). */
export function createRule(
  id: number,
  type: RuleType,
  target: string,
  opts: { limitMinutesPerDay?: number | null; enabled?: boolean; groupId?: number | null; scheduleId?: number | null } = {},
): Rule {
  const rule: Rule = {
    id,
    type,
    target,
    limitMinutesPerDay: opts.limitMinutesPerDay ?? null,
    enabled: opts.enabled ?? true,
    groupId: opts.groupId ?? null,
    scheduleId: opts.scheduleId ?? null,
  };
  checkLimit(rule.limitMinutesPerDay);
  return rule;
}

/** Copy with changes (validated like the Kotlin `copy`). */
export function copyRule(rule: Rule, changes: Partial<Rule>): Rule {
  const r = { ...rule, ...changes };
  checkLimit(r.limitMinutesPerDay);
  return r;
}

/** The schedule a rule or group uses (null: always blocked / daily limit; also for old data). */
export function scheduleOf(item: { readonly scheduleId?: number | null }): number | null {
  return item.scheduleId ?? null;
}

/** Always blocked: no daily limit and no schedule. */
export function isAlwaysOn(rule: Rule): boolean {
  return rule.limitMinutesPerDay === null && scheduleOf(rule) === null;
}

/** Identity of the blocked target independent of the database id (duplicate detection, import). */
export function ruleKey(rule: Pick<Rule, 'type' | 'target'>): string {
  const normalized =
    rule.type === 'APP'
      ? rule.target.trim()
      : (() => {
          const a = UrlMatcher.normalizeRule(rule.target);
          return a ? webAddressToString(a) : rule.target.trim().toLowerCase();
        })();
  return `${rule.type}:${normalized}`;
}

/**
 * Several websites sharing one limit: their time is summed up, and the group switch turns all
 * members on or off at once.
 *
 * `limitMinutesPerDay`: `null` = always blocked, otherwise combined minutes per usage day.
 * `scheduleId`: the Schedule that applies instead of `limitMinutesPerDay`, or null (missing in
 *   older stored data = null).
 */
export interface RuleGroup {
  readonly id: number;
  readonly name: string;
  readonly limitMinutesPerDay: number | null;
  readonly enabled: boolean;
  readonly scheduleId?: number | null;
}

export function createGroup(
  id: number,
  name: string,
  opts: { limitMinutesPerDay?: number | null; enabled?: boolean; scheduleId?: number | null } = {},
): RuleGroup {
  const group: RuleGroup = {
    id,
    name,
    limitMinutesPerDay: opts.limitMinutesPerDay ?? null,
    enabled: opts.enabled ?? true,
    scheduleId: opts.scheduleId ?? null,
  };
  checkLimit(group.limitMinutesPerDay);
  return group;
}

export function copyGroup(group: RuleGroup, changes: Partial<RuleGroup>): RuleGroup {
  const g = { ...group, ...changes };
  checkLimit(g.limitMinutesPerDay);
  return g;
}

/**
 * The rule as it is actually enforced: inside a group, the group's switch, limit and schedule apply.
 * Returns null if the rule is not active at all.
 */
export function effectiveRule(rule: Rule, groups: ReadonlyMap<number, RuleGroup>): Rule | null {
  if (!rule.enabled) return null;
  const group = rule.groupId !== null ? groups.get(rule.groupId) : undefined;
  if (group === undefined) return rule;
  if (!group.enabled) return null;
  return { ...rule, limitMinutesPerDay: group.limitMinutesPerDay, scheduleId: scheduleOf(group) };
}
