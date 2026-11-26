// SPDX-License-Identifier: GPL-3.0-or-later
import { isValidSchedule, type Schedule } from '../policy/schedule';
import { scheduleOf } from '../policy/rule';
import type { Unsubscribe } from './appState';
import type { GroupStore, RuleStore } from './ruleRepository';
import type { UnlockGate } from './unlockGate';

/** Persistence for schedules (platform storage in production, in-memory in tests). */
export interface ScheduleStore {
  all(): Promise<Schedule[]>;
  get(id: number): Promise<Schedule | null>;
  /** Assigns a new id (the given one is ignored). @return the new id. */
  insert(schedule: Schedule): Promise<number>;
  update(schedule: Schedule): Promise<void>;
  delete(id: number): Promise<void>;
  subscribe(listener: (schedules: readonly Schedule[]) => void): Unsubscribe;
}

export type InvalidScheduleReason = 'BLANK_NAME' | 'DUPLICATE_NAME' | 'INVALID_WINDOWS';

/** Why a schedule can't be saved. */
export class InvalidScheduleError extends Error {
  constructor(readonly reason: InvalidScheduleReason) {
    super(reason);
    this.name = 'InvalidScheduleError';
  }
}

/** A schedule that rules or groups still use can't be deleted. [usedBy]: group names and rule targets. */
export class ScheduleInUseError extends Error {
  constructor(readonly usedBy: readonly string[]) {
    super('schedule in use');
    this.name = 'ScheduleInUseError';
  }
}

/**
 * Schedules are shared by rules and groups, so **every** change to them – creating, editing,
 * deleting, used or not – needs the guardian code (also with "only loosening needs the code").
 */
export class ScheduleRepository {
  constructor(
    private readonly store: ScheduleStore,
    private readonly rules: RuleStore,
    private readonly groups: GroupStore,
    private readonly gate: UnlockGate,
  ) {}

  all(): Promise<Schedule[]> {
    return this.store.all();
  }

  get(id: number): Promise<Schedule | null> {
    return this.store.get(id);
  }

  subscribe(listener: (schedules: readonly Schedule[]) => void): Unsubscribe {
    return this.store.subscribe(listener);
  }

  /** @return the new id. @throws InvalidScheduleError, CodeRequiredError */
  async create(schedule: Schedule): Promise<number> {
    const clean = await this.validated(schedule, null);
    await this.gate.check('LOOSENING');
    return this.store.insert({ ...clean, id: 0 });
  }

  /** @throws InvalidScheduleError, CodeRequiredError */
  async update(schedule: Schedule): Promise<void> {
    if ((await this.store.get(schedule.id)) === null) throw new Error(`unknown schedule ${schedule.id}`);
    const clean = await this.validated(schedule, schedule.id);
    await this.gate.check('LOOSENING');
    await this.store.update(clean);
  }

  /** @throws ScheduleInUseError while rules or groups use it; CodeRequiredError */
  async delete(id: number): Promise<void> {
    if ((await this.store.get(id)) === null) return;
    const users = await this.usedBy(id);
    if (users.length > 0) throw new ScheduleInUseError(users);
    await this.gate.check('LOOSENING');
    await this.store.delete(id);
  }

  /**
   * Names of the groups and targets of the rules that use schedule [id]. Group members don't
   * count – the group's choice applies to them (they only keep a copy for leaving the group).
   */
  async usedBy(id: number): Promise<string[]> {
    const groupList = await this.groups.all();
    const groupIds = new Set(groupList.map((g) => g.id));
    return [
      ...groupList.filter((g) => scheduleOf(g) === id).map((g) => g.name),
      ...(await this.rules.all()).filter((r) => scheduleOf(r) === id && (r.groupId === null || !groupIds.has(r.groupId))).map((r) => r.target),
    ];
  }

  private async validated(schedule: Schedule, ignoreId: number | null): Promise<Schedule> {
    const name = schedule.name.trim();
    if (name.length === 0) throw new InvalidScheduleError('BLANK_NAME');
    const lower = name.toLowerCase();
    if ((await this.store.all()).some((s) => s.id !== ignoreId && s.name.trim().toLowerCase() === lower)) {
      throw new InvalidScheduleError('DUPLICATE_NAME');
    }
    const windows = [...schedule.windows].sort((a, b) => a.day - b.day || a.startMinute - b.startMinute);
    const clean: Schedule = { ...schedule, name, windows };
    if (!isValidSchedule(clean)) throw new InvalidScheduleError('INVALID_WINDOWS');
    return clean;
  }
}
