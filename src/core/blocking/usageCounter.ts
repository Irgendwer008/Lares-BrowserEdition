// SPDX-License-Identifier: GPL-3.0-or-later
import { ownerKey, type AllowDecision, type MillisById, type MillisByKey } from '../policy/policyEngine';
import { parseIsoDate } from '../time/zonedTime';

/** Time used in one usage period (keyed by the period's start, see ResetSchedule). JSON-friendly. */
export interface UsageSnapshot {
  readonly periodStartMillis: number;
  readonly periodEndMillis: number;
  readonly ruleMillis: MillisById;
  readonly groupMillis: MillisById;
  /**
   * Schedule window budgets (PolicyEngine.windowUsageKey). Not tied to the usage period: a
   * window's budget belongs to the window (keyed by its start date), also when it runs across the
   * daily reset – carried into the next period's snapshot. Missing in older stored data.
   */
  readonly windowMillis?: MillisByKey;
}

export function usageSnapshot(
  periodStartMillis: number,
  periodEndMillis: number,
  ruleMillis: MillisById = {},
  groupMillis: MillisById = {},
  windowMillis: MillisByKey = {},
): UsageSnapshot {
  return { periodStartMillis, periodEndMillis, ruleMillis, groupMillis, windowMillis };
}

function plusEach<K extends number | string>(map: Readonly<Record<K, number>>, ids: readonly K[], millis: number): Readonly<Record<K, number>> {
  if (ids.length === 0) return map;
  const out = { ...map } as Record<K, number>;
  for (const id of new Set(ids)) out[id] = (out[id] ?? 0) + millis;
  return out;
}

/** Start date (days since 1970-01-01) of a window budget key ("r12|7/w3@2026-11-25"), or null. */
export function windowKeyDate(key: string): number | null {
  return parseIsoDate(key.slice(key.lastIndexOf('@') + 1));
}

/**
 * Accumulates time for the rules / groups an allow decision counts. A group counts once per tick
 * even if several of its members match.
 */
export class UsageCounter {
  constructor(private current: UsageSnapshot) {}

  get snapshot(): UsageSnapshot {
    return this.current;
  }

  /** Adds [millis] to everything [decision] counts. @return true if anything changed. */
  add(decision: Pick<AllowDecision, 'countedRuleIds' | 'countedGroupIds' | 'countedWindowKeys'>, millis: number): boolean {
    const windows = decision.countedWindowKeys;
    if (millis <= 0 || (decision.countedRuleIds.length === 0 && decision.countedGroupIds.length === 0 && windows.length === 0)) return false;
    this.current = {
      ...this.current,
      ruleMillis: plusEach(this.current.ruleMillis, decision.countedRuleIds, millis),
      groupMillis: plusEach(this.current.groupMillis, decision.countedGroupIds, millis),
      windowMillis: plusEach(this.current.windowMillis ?? {}, windows, millis),
    };
    return true;
  }

  /**
   * A rule moves between counters (standalone ↔ group, group ↔ group): the destination never
   * has less time used than the source had, so moving can't start a fresh quota.
   * @return true if anything changed.
   */
  carryOver(ruleId: number, fromGroup: number | null, toGroup: number | null): boolean {
    if (fromGroup === toGroup) return false;
    const windowsChanged = this.carryOverWindows(ownerKey(ruleId, fromGroup), ownerKey(ruleId, toGroup));
    const s = this.current;
    const used = (fromGroup === null ? s.ruleMillis[ruleId] : s.groupMillis[fromGroup]) ?? 0;
    if (used <= 0) return windowsChanged;
    const target = (toGroup === null ? s.ruleMillis[ruleId] : s.groupMillis[toGroup]) ?? 0;
    if (target >= used) return windowsChanged;
    this.current =
      toGroup === null ? { ...s, ruleMillis: { ...s.ruleMillis, [ruleId]: used } } : { ...s, groupMillis: { ...s.groupMillis, [toGroup]: used } };
    return true;
  }

  /** The same for schedule window budgets: the new owner's budgets are at least the old owner's. */
  private carryOverWindows(fromOwner: string, toOwner: string): boolean {
    const windows = this.current.windowMillis ?? {};
    const moved: Record<string, number> = {};
    let any = false;
    for (const [key, used] of Object.entries(windows)) {
      if (!key.startsWith(`${fromOwner}|`)) continue;
      const target = `${toOwner}|${key.slice(key.indexOf('|') + 1)}`;
      if (used > (windows[target] ?? 0)) {
        moved[target] = used;
        any = true;
      }
    }
    if (!any) return false;
    this.current = { ...this.current, windowMillis: { ...windows, ...moved } };
    return true;
  }

  /**
   * Forgets window budgets of windows that started before [epochDay] (windows last at most 24 h,
   * so budgets of windows that started two days ago are done). Keys without a date are kept.
   * @return true if anything was dropped.
   */
  dropWindowsBefore(epochDay: number): boolean {
    const windows = this.current.windowMillis ?? {};
    const kept: Record<string, number> = {};
    let dropped = false;
    for (const [key, used] of Object.entries(windows)) {
      const date = windowKeyDate(key);
      if (date !== null && date < epochDay) dropped = true;
      else kept[key] = used;
    }
    if (dropped) this.current = { ...this.current, windowMillis: kept };
    return dropped;
  }
}

export type WarningChange = { readonly kind: 'show'; readonly thresholdMillis: number } | { readonly kind: 'remove' };

const FIVE_MINUTES = 5 * 60_000;
const ONE_MINUTE = 60_000;

/**
 * Decides which optional "limit almost reached" warning each limit should show: the smallest
 * enabled threshold the remaining time is at or below. Only changes are reported, so the
 * notification follows the remaining time – also when it grows again (e.g. a higher limit):
 * back to the 5-minute warning, or gone above 5 minutes (and the warnings fire again later).
 */
export class LimitWarnings {
  static readonly FIVE_MINUTES = FIVE_MINUTES;
  static readonly ONE_MINUTE = ONE_MINUTE;
  /** The countdown is shown during the last 5 minutes. */
  static readonly TIMER_THRESHOLD = FIVE_MINUTES;

  private readonly shown = new Map<string, number>();

  /**
   * @param subject identifies what is counted (e.g. the counted rule / group ids).
   * @param thresholds enabled thresholds in millis (e.g. 5 min, 1 min); empty = warnings off.
   * @return what to do with the subject's notification, or null if nothing changed.
   */
  update(subject: string, remainingMillis: number, thresholds: Iterable<number>): WarningChange | null {
    let wanted: number | undefined;
    for (const t of thresholds) if (remainingMillis >= 1 && remainingMillis <= t && (wanted === undefined || t < wanted)) wanted = t;
    if (wanted === this.shown.get(subject)) return null;
    if (wanted === undefined) {
      this.shown.delete(subject);
      return { kind: 'remove' };
    }
    this.shown.set(subject, wanted);
    return { kind: 'show', thresholdMillis: wanted };
  }

  /** Subjects not in [current] lose their warning. @return those that had one (to remove it). */
  removeAllExcept(current: ReadonlySet<string>): Set<string> {
    const gone = new Set([...this.shown.keys()].filter((k) => !current.has(k)));
    for (const k of gone) this.shown.delete(k);
    return gone;
  }

  /** New period: forget everything. @return the subjects whose warning was shown (to remove it). */
  reset(): Set<string> {
    const all = new Set(this.shown.keys());
    this.shown.clear();
    return all;
  }

  /** The rules / groups behind the countdown, plus the window budgets (a new window = a new warning). */
  static subjectOf(decision: AllowDecision): string {
    return 'o' + [...decision.restrictedOwners].sort().join(',') + 'w' + [...decision.countedWindowKeys].sort().join(',');
  }
}
