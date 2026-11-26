// SPDX-License-Identifier: GPL-3.0-or-later
import { instantOfLocal, localMillisOf, systemZone, type LocalMillis } from '../time/zonedTime';
import { effectiveRule, scheduleOf, type Rule, type RuleGroup } from './rule';
import { ALWAYS_BLOCKED, dailyLimitSchedule, segmentAt, type Schedule, type Segment, type WindowMode } from './schedule';
import { UrlMatcher } from './urlMatcher';

/** Time used per rule / group id in the current usage period (JSON-friendly). */
export type MillisById = Readonly<Record<number, number>>;

/** Time used per window budget (key: PolicyEngine.windowUsageKey), JSON-friendly. */
export type MillisByKey = Readonly<Record<string, number>>;

/** Everything the engine needs to know about the current state. Built by the platform layer. */
export interface PolicySnapshot {
  readonly rules: readonly Rule[];
  /** Time already used in the current usage period, per standalone rule id. */
  readonly usedMillis?: MillisById;
  readonly groups?: ReadonlyMap<number, RuleGroup>;
  /** Summed time of all members in the current usage period, per group id. */
  readonly groupUsedMillis?: MillisById;
  readonly pauseActive?: boolean;
  readonly schedules?: ReadonlyMap<number, Schedule>;
  /** Now (epoch millis) – needed for schedules (without it, rules with a schedule are blocked). */
  readonly nowMillis?: number | null;
  /** End of the current usage period (epoch millis; when the "outside" budgets restart). */
  readonly periodEndMillis?: number | null;
  /** Time used per window budget, keyed by PolicyEngine.windowUsageKey. */
  readonly windowUsedMillis?: MillisByKey;
  /** IANA time zone the schedules are read in (default: the system zone). */
  readonly zone?: string;
}

/**
 * Android also has UNSUPPORTED_BROWSER (browsers whose URL bar can't be read) and
 * PROTECTED_SETTINGS (settings guard); neither exists in the browser.
 * SCHEDULE: a schedule blocks right now (a "full block" window, or full block outside the windows).
 */
export type BlockReason = 'ALWAYS_ON' | 'LIMIT_REACHED' | 'SCHEDULE';

/**
 * `countedRuleIds`: standalone rules with a daily limit (or a schedule's "outside" timer) whose
 *   time is consumed while the page stays in the foreground (sorted ascending).
 * `remainingMillis`: time until something blocks (smallest remaining budget, or a schedule
 *   switching to "full block"), or null.
 * `countedGroupIds`: groups whose shared time is consumed (each group counts once, even if
 *   several members match), sorted ascending.
 * `countedWindowKeys`: window budgets consumed (PolicyEngine.windowUsageKey), sorted.
 * `restrictedOwners`: rules / groups (PolicyEngine.ownerKey) behind `remainingMillis` (identifies
 *   the countdown / warning), sorted.
 */
export interface AllowDecision {
  readonly kind: 'allow';
  readonly countedRuleIds: readonly number[];
  readonly remainingMillis: number | null;
  readonly countedGroupIds: readonly number[];
  readonly countedWindowKeys: readonly string[];
  readonly restrictedOwners: readonly string[];
}

/** `untilMillis`: when it's available again according to a schedule (epoch millis; null: not from a schedule / unknown). */
export interface BlockDecision {
  readonly kind: 'block';
  readonly reason: BlockReason;
  readonly ruleId: number | null;
  readonly groupId: number | null;
  readonly untilMillis: number | null;
}

export type Decision = AllowDecision | BlockDecision;

const sortedNumbers = (ids: readonly number[]) => [...new Set(ids)].sort((a, b) => a - b);
const sortedStrings = (keys: readonly string[]) => [...new Set(keys)].sort();

/** @param restrictedOwners default: the counted rules and groups (what a daily limit restricts). */
export function allow(
  countedRuleIds: readonly number[] = [],
  remainingMillis: number | null = null,
  countedGroupIds: readonly number[] = [],
  countedWindowKeys: readonly string[] = [],
  restrictedOwners?: readonly string[],
): AllowDecision {
  const owners = restrictedOwners ?? [...countedRuleIds.map((id) => ownerKey(id, null)), ...countedGroupIds.map((id) => ownerKey(0, id))];
  return {
    kind: 'allow',
    countedRuleIds: sortedNumbers(countedRuleIds),
    remainingMillis,
    countedGroupIds: sortedNumbers(countedGroupIds),
    countedWindowKeys: sortedStrings(countedWindowKeys),
    restrictedOwners: sortedStrings(owners),
  };
}

export function block(reason: BlockReason, ruleId: number | null = null, groupId: number | null = null, untilMillis: number | null = null): BlockDecision {
  return { kind: 'block', reason, ruleId, groupId, untilMillis };
}

/** "r12" for a standalone rule, "g3" for a group (whose budgets its members share). */
export function ownerKey(ruleId: number, groupId: number | null): string {
  return groupId !== null ? `g${groupId}` : `r${ruleId}`;
}

/** "r12|7/w3@2026-11-25": a window budget ([budgetKey], see scheduleBudgetKey) of an owner. */
export function windowUsageKey(owner: string, budgetKey: string): string {
  return `${owner}|${budgetKey}`;
}

/**
 * What restricts a rule right now: its schedule's current segment, or "always blocked" / the
 * daily limit as a schedule without windows. `schedule` is null for "always blocked" / daily
 * limit (and for an unknown schedule, which blocks).
 */
export interface Restriction {
  readonly rule: Rule;
  readonly groupId: number | null;
  readonly owner: string;
  readonly schedule: Schedule | null;
  readonly segment: Segment;
}

/** What a schedule means for a rule / group right now (main screen: "Blocked until 17:00" …). */
export interface ScheduleStatus {
  readonly mode: WindowMode;
  /** Epoch millis; null if unknown / never. */
  readonly untilMillis: number | null;
  /** TIMER: time used of [budgetMinutes]. */
  readonly usedMillis: number;
  readonly budgetMinutes: number;
}

const NO_GROUPS: ReadonlyMap<number, RuleGroup> = new Map();
const NO_SCHEDULES: ReadonlyMap<number, Schedule> = new Map();
/** Segments to look ahead for "available again" (a week has at most a few dozen). */
const MAX_SEGMENTS = 40;

/** Local-time view of the snapshot. */
interface Context {
  readonly snapshot: PolicySnapshot;
  readonly zone: string;
  readonly now: LocalMillis | null;
  readonly periodEnd: LocalMillis | null;
}

function contextOf(snapshot: PolicySnapshot): Context {
  const zone = snapshot.zone ?? systemZone();
  const now = snapshot.nowMillis ?? null;
  const end = snapshot.periodEndMillis ?? null;
  return { snapshot, zone, now: now === null ? null : localMillisOf(now, zone), periodEnd: end === null ? null : localMillisOf(end, zone) };
}

/**
 * Pure decision logic: (URL, state) → allow / block.
 *
 * Browser port: on Android the input is the foreground app plus, for supported browsers, the URL.
 * Here there is no foreground app – only the URL – so app rules (kept for backup compatibility),
 * exempt apps and the "unsupported browser" step are gone. Website rules always apply (no
 * separate "website blocking" switch: in the extension that is the whole point).
 * Local times (`LocalMillis`) as in schedule.ts; decisions carry instants (epoch millis).
 */
export const PolicyEngine = {
  /** @param url the page's URL, or null if there is none (then nothing is blocked). */
  evaluate(url: string | null, snapshot: PolicySnapshot): Decision {
    if (snapshot.pauseActive) return allow();
    if (url === null) return allow();
    const address = UrlMatcher.parse(url);
    if (address === null) return allow();

    const ctx = contextOf(snapshot);
    const groups = snapshot.groups ?? NO_GROUPS;
    const matching: Restriction[] = [];
    for (const rule of snapshot.rules) {
      const active = effectiveRule(rule, groups);
      if (active === null || active.type !== 'WEBSITE') continue;
      const target = UrlMatcher.normalizeRule(active.target);
      if (target !== null && UrlMatcher.matchesAddress(address, target)) matching.push(PolicyEngine.restriction(active, snapshot));
    }

    const blocked = matching.find((r) => r.segment.mode === 'BLOCK');
    if (blocked) {
      const reason = blocked.schedule !== null || scheduleOf(blocked.rule) !== null ? 'SCHEDULE' : 'ALWAYS_ON';
      const until = blocked.schedule === null ? null : availableAtLocal(blocked.schedule, blocked.segment.end, outsideUsedUp(blocked, ctx), ctx.periodEnd);
      return block(reason, blocked.rule.id, blocked.groupId, toInstant(until, ctx));
    }

    let minRemaining: number | null = null;
    const countedRules: number[] = [];
    const countedGroups: number[] = [];
    const countedWindows: string[] = [];
    const owners: string[] = [];
    for (const r of matching) {
      let remaining: number | null = null;
      if (r.segment.mode === 'TIMER') {
        const key = r.segment.budgetKey;
        const used = key !== null ? (snapshot.windowUsedMillis?.[windowUsageKey(r.owner, key)] ?? 0) : periodUsed(r, snapshot);
        const budgetLeft = r.segment.minutes * 60_000 - used;
        if (budgetLeft <= 0) {
          // A used-up window: free again when it ends (whatever follows); the used-up "outside"
          // budget: at the next window or the period's end.
          const until =
            r.schedule === null
              ? null
              : key !== null
                ? availableAtLocal(r.schedule, r.segment.end, outsideUsedUp(r, ctx), ctx.periodEnd)
                : availableAtLocal(r.schedule, ctx.now, true, ctx.periodEnd);
          return block('LIMIT_REACHED', r.rule.id, r.groupId, toInstant(until, ctx));
        }
        remaining = budgetLeft;
        if (key !== null) countedWindows.push(windowUsageKey(r.owner, key));
        else if (r.groupId !== null) countedGroups.push(r.groupId);
        else countedRules.push(r.rule.id);
      }
      // The schedule blocks at the end of this segment (full block, or a used-up budget follows).
      const end = r.segment.end;
      if (r.schedule !== null && snapshot.nowMillis != null && end !== null && blocksAt(r, end, ctx)) {
        const untilEnd = instantOfLocal(end, ctx.zone) - snapshot.nowMillis;
        remaining = Math.min(remaining ?? untilEnd, untilEnd);
      }
      if (remaining !== null) {
        minRemaining = Math.min(minRemaining ?? remaining, remaining);
        owners.push(r.owner);
      }
    }
    return allow(countedRules, minRemaining, countedGroups, countedWindows, owners);
  },

  remainingMillis(rule: Rule, usedMillis: number): number {
    if (rule.limitMinutesPerDay === null) return 0;
    return rule.limitMinutesPerDay * 60_000 - usedMillis;
  },

  /**
   * What restricts [rule] (as enforced, see effectiveRule) right now. An unknown schedule (or no
   * time in the snapshot) blocks.
   */
  restriction(rule: Rule, snapshot: PolicySnapshot): Restriction {
    const groupId = groupOf(rule, snapshot.groups ?? NO_GROUPS);
    const owner = ownerKey(rule.id, groupId);
    const scheduleId = scheduleOf(rule);
    if (scheduleId !== null) {
      const schedule = (snapshot.schedules ?? NO_SCHEDULES).get(scheduleId);
      const now = snapshot.nowMillis ?? null;
      if (schedule === undefined || now === null) return { rule, groupId, owner, schedule: null, segment: segmentAt(ALWAYS_BLOCKED, 0) };
      return { rule, groupId, owner, schedule, segment: segmentAt(schedule, localMillisOf(now, snapshot.zone ?? systemZone())) };
    }
    const asSchedule = rule.limitMinutesPerDay !== null ? dailyLimitSchedule(rule.limitMinutesPerDay) : ALWAYS_BLOCKED;
    return { rule, groupId, owner, schedule: null, segment: segmentAt(asSchedule, 0) };
  },

  /**
   * When [schedule] allows use again, starting the search at [fromMillis]: the first segment that
   * is free or has a fresh budget. [outsideExhausted]: the "outside" budget is used up until
   * [periodEndMillis]. Epoch millis; null if unknown (no end in sight within a week).
   */
  availableAt(schedule: Schedule, fromMillis: number | null, outsideExhausted: boolean, periodEndMillis: number | null, zone: string): number | null {
    const from = fromMillis === null ? null : localMillisOf(fromMillis, zone);
    const end = periodEndMillis === null ? null : localMillisOf(periodEndMillis, zone);
    const local = availableAtLocal(schedule, from, outsideExhausted, end);
    return local === null ? null : instantOfLocal(local, zone);
  },

  /**
   * What [scheduleId] means right now for a rule / group (main screen): blocked until …, free
   * until …, or a timer with its use. Null if it has no schedule; an unknown schedule is blocked.
   * @param owner ownerKey of the rule / group. @param periodUsedMillis its time this period
   *   (the "outside" budget). @param windowUsedMillis UsageSnapshot.windowMillis.
   */
  scheduleStatus(
    scheduleId: number | null,
    owner: string,
    periodUsedMillis: number,
    schedules: ReadonlyMap<number, Schedule>,
    windowUsedMillis: MillisByKey | undefined,
    periodEndMillis: number | null,
    nowMillis: number,
    zone: string,
  ): ScheduleStatus | null {
    if (scheduleId === null) return null;
    const schedule = schedules.get(scheduleId);
    if (schedule === undefined) return { mode: 'BLOCK', untilMillis: null, usedMillis: 0, budgetMinutes: 0 };
    const periodEnd = periodEndMillis === null ? null : localMillisOf(periodEndMillis, zone);
    const seg = segmentAt(schedule, localMillisOf(nowMillis, zone));
    const instant = (local: LocalMillis | null) => (local === null ? null : instantOfLocal(local, zone));
    switch (seg.mode) {
      case 'BLOCK':
        return { mode: 'BLOCK', untilMillis: instant(availableAtLocal(schedule, seg.end, false, periodEnd)), usedMillis: 0, budgetMinutes: 0 };
      case 'FREE':
        return { mode: 'FREE', untilMillis: instant(seg.end), usedMillis: 0, budgetMinutes: 0 };
      case 'TIMER': {
        const key = seg.budgetKey;
        const used = key !== null ? (windowUsedMillis?.[windowUsageKey(owner, key)] ?? 0) : periodUsedMillis;
        // The "outside" budget restarts with the period.
        const candidates = [seg.end, key === null ? periodEnd : null].filter((t): t is number => t !== null);
        return { mode: 'TIMER', untilMillis: instant(candidates.length > 0 ? Math.min(...candidates) : null), usedMillis: used, budgetMinutes: seg.minutes };
      }
    }
  },

  /**
   * When the segment of any active schedule that [snapshot]'s rules use changes next (epoch
   * millis), or null – the browser has no 1 s loop, so the engine checks again then.
   */
  nextSegmentChange(snapshot: PolicySnapshot): number | null {
    if (snapshot.pauseActive || snapshot.nowMillis == null) return null;
    const groups = snapshot.groups ?? NO_GROUPS;
    const zone = snapshot.zone ?? systemZone();
    let next: number | null = null;
    const seen = new Set<number>();
    for (const rule of snapshot.rules) {
      const active = effectiveRule(rule, groups);
      const id = active === null || active.type !== 'WEBSITE' ? null : scheduleOf(active);
      if (id === null || seen.has(id)) continue;
      seen.add(id);
      const end = PolicyEngine.restriction(active!, snapshot).segment.end;
      if (end === null) continue;
      const at = instantOfLocal(end, zone);
      if (next === null || at < next) next = at;
    }
    return next;
  },
};

/** The group whose limit applies to [rule] (null for standalone rules or unknown groups). */
function groupOf(rule: Rule, groups: ReadonlyMap<number, RuleGroup>): number | null {
  return rule.groupId !== null && groups.has(rule.groupId) ? rule.groupId : null;
}

function toInstant(local: LocalMillis | null, ctx: Context): number | null {
  return local === null ? null : instantOfLocal(local, ctx.zone);
}

/** Time [r]'s owner used in the current usage period (the "outside" / daily budget). */
function periodUsed(r: Restriction, snapshot: PolicySnapshot): number {
  return r.groupId !== null ? (snapshot.groupUsedMillis?.[r.groupId] ?? 0) : (snapshot.usedMillis?.[r.rule.id] ?? 0);
}

/** The schedule's "outside" timer is used up for this period. */
function outsideUsedUp(r: Restriction, ctx: Context): boolean {
  const s = r.schedule;
  return s !== null && s.outside === 'TIMER' && periodUsed(r, ctx.snapshot) >= s.outsideMinutes * 60_000;
}

/** Whether [r]'s schedule blocks right at [time]: full block, or a timer without time left. */
function blocksAt(r: Restriction, time: LocalMillis, ctx: Context): boolean {
  if (r.schedule === null) return false;
  const next = segmentAt(r.schedule, time);
  switch (next.mode) {
    case 'BLOCK':
      return true;
    case 'FREE':
      return false;
    case 'TIMER': {
      const key = next.budgetKey;
      const used = key !== null ? (ctx.snapshot.windowUsedMillis?.[windowUsageKey(r.owner, key)] ?? 0) : periodUsed(r, ctx.snapshot);
      return used >= next.minutes * 60_000;
    }
  }
}

/** PolicyEngine.availableAt in local time. */
function availableAtLocal(schedule: Schedule, from: LocalMillis | null, outsideExhausted: boolean, periodEnd: LocalMillis | null): LocalMillis | null {
  let t = from;
  if (t === null) return null;
  for (let i = 0; i < MAX_SEGMENTS; i++) {
    const seg = segmentAt(schedule, t);
    const outsideGone = seg.mode === 'TIMER' && seg.budgetKey === null && outsideExhausted && (periodEnd === null || t < periodEnd);
    const isBlocked = seg.mode === 'BLOCK' || (seg.mode === 'TIMER' && (seg.minutes === 0 || outsideGone));
    if (!isBlocked) return t;
    const budgetBack = periodEnd !== null && outsideGone && periodEnd > t ? periodEnd : null;
    const candidates = [seg.end, budgetBack].filter((x): x is number => x !== null);
    if (candidates.length === 0) return null;
    t = Math.min(...candidates);
  }
  return null;
}
