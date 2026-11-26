<!-- SPDX-License-Identifier: GPL-3.0-or-later -->
<!--
  Edit one window of a schedule (Android: WindowDialog): day, start / end (may cross midnight; equal
  = 24 hours), mode, minutes for a timer, sharing the timer with other timers of the same day,
  copying to other days, delete.
-->
<script lang="ts">
  import { i18n } from '#i18n';
  import { MINUTES_PER_DAY, WINDOW_MODES, windowBudgetMinutes, type Schedule, type ScheduleWindow, type WindowMode } from '@/core/policy/schedule';
  import { formatEndMinute, formatMinuteOfDay, uses24h } from '@/lib/timeFormat';
  import { applyWindow, DEFAULT_MINUTES, shareMarker, shareOptions } from '@/lib/scheduleEditing';
  import Button from '@/lib/ui/Button.svelte';
  import Dialog from '@/lib/ui/Dialog.svelte';
  import TextField from '@/lib/ui/TextField.svelte';
  import TimeField from '@/lib/ui/TimeField.svelte';
  import { dayName, modeLabel, weekDays } from '../schedules';

  let {
    schedule,
    window: w,
    isNew,
    onapply,
    ondelete,
    onclose,
  }: { schedule: Schedule; window: ScheduleWindow; isNew: boolean; onapply: (s: Schedule, skipped: number) => void; ondelete: () => void; onclose: () => void } = $props();

  const days = weekDays();
  /**
   * The days the window is on (several at once instead of "copy to"): the window itself stays on
   * its own day if that's still selected, otherwise moves to the first selected day; every other
   * selected day gets a copy (a copy that would overlap is skipped).
   */
  // svelte-ignore state_referenced_locally
  let selectedDays = $state(new Set([w.day]));
  const day = $derived(selectedDays.has(w.day) ? w.day : (days.find((d) => selectedDays.has(d)) ?? w.day));
  const copyDays = $derived(new Set([...selectedDays].filter((d) => d !== day)));
  // svelte-ignore state_referenced_locally
  let start = $state(w.startMinute);
  // svelte-ignore state_referenced_locally
  // A window ending at midnight shows 24:00 with a 24-hour clock (12:00 AM otherwise).
  let end = $state((w.startMinute + w.lengthMinutes) % MINUTES_PER_DAY === 0 && uses24h() ? MINUTES_PER_DAY : (w.startMinute + w.lengthMinutes) % MINUTES_PER_DAY);
  // svelte-ignore state_referenced_locally
  let mode = $state<WindowMode>(w.mode);
  // svelte-ignore state_referenced_locally
  let minutesText = $state(String(w.mode === 'TIMER' ? windowBudgetMinutes(schedule, w) : DEFAULT_MINUTES));
  // svelte-ignore state_referenced_locally
  let shared = $state(new Set(w.shareGroup === null ? [] : schedule.windows.filter((o) => o.shareGroup === w.shareGroup && o.id !== w.id).map((o) => o.id)));
  let error = $state<string | null>(null);

  const length = $derived(((end - start + MINUTES_PER_DAY - 1) % MINUTES_PER_DAY) + 1); // end == start: 24 h
  const crossesMidnight = $derived(start + length > MINUTES_PER_DAY);
  const minutes = $derived(/^\d+$/.test(minutesText.trim()) && Number(minutesText) <= MINUTES_PER_DAY ? Number(minutesText) : null);
  // Sharing only with timers of the same (chosen) day.
  const shareCandidates = $derived(schedule.windows.filter((o) => o.id !== w.id && o.day === day && o.mode === 'TIMER'));
  const valid = $derived(mode !== 'TIMER' || minutes !== null);

  function toggleDay(d: number) {
    if (selectedDays.has(d) && selectedDays.size === 1) return; // at least one day
    selectedDays = toggle(selectedDays, d);
    shared = new Set(); // shared timers only within one day
  }

  /** Adds or removes all [ids] (a group that already shares a timer is ticked as a whole). */
  function toggleAll(set: Set<number>, ids: readonly number[], add: boolean): Set<number> {
    const next = new Set(set);
    for (const id of ids) {
      if (add) next.add(id);
      else next.delete(id);
    }
    return next;
  }

  function toggle(set: Set<number>, id: number): Set<number> {
    const next = new Set(set);
    if (!next.delete(id)) next.add(id);
    return next;
  }

  function apply() {
    const sharedWith = mode === 'TIMER' && selectedDays.size === 1 ? new Set([...shared].filter((id) => shareCandidates.some((c) => c.id === id))) : new Set<number>();
    const result = applyWindow(schedule, { ...w, day }, start, length, mode, minutes ?? 0, sharedWith, copyDays);
    if (result === null) error = i18n.t('scheduleOverlap');
    else onapply(result.schedule, result.skipped);
  }

  const range = (o: ScheduleWindow) => `${formatMinuteOfDay(o.startMinute)}–${formatEndMinute(o.startMinute + o.lengthMinutes)}`;
</script>

{#snippet chips(list: number[], selected: (d: number) => boolean, onpick: (d: number) => void)}
  <div class="chips">
    {#each list as d (d)}<button class:selected={selected(d)} aria-pressed={selected(d)} onclick={() => onpick(d)}>{dayName(d)}</button>{/each}
  </div>
{/snippet}

<Dialog title={isNew ? i18n.t('scheduleWindowNew') : i18n.t('scheduleWindowEdit')} wide onclose={onclose}>
  <div class="form">
    <p class="title-s">{i18n.t('scheduleWindowDay')}</p>
    {@render chips(days, (d) => selectedDays.has(d), toggleDay)}
    <div class="times">
      <TimeField value={start} label={i18n.t('scheduleWindowEdit')} onchange={(m) => { start = m; error = null; }} />
      <span class="to"><span aria-hidden="true">–</span><TimeField value={end} label={i18n.t('scheduleWindowEdit')} endOfDay onchange={(m) => { end = m; error = null; }} /></span>
    </div>
    {#if length === MINUTES_PER_DAY}<p class="body-s">{i18n.t('scheduleFullDay')}</p>{:else if crossesMidnight}<p class="body-s">{i18n.t('scheduleNextDay')}</p>{/if}

    <div class="chips">
      {#each WINDOW_MODES as m (m)}<button class:selected={mode === m} aria-pressed={mode === m} onclick={() => (mode = m)}>{modeLabel(m)}</button>{/each}
    </div>
    {#if mode === 'TIMER'}
      <TextField label={i18n.t('limitMinutesLabel')} bind:value={minutesText} inputmode="numeric" error={minutes === null ? ' ' : null} />
      <!-- Shared timers only within one day: offered when the window is on one day. -->
      {#if shareCandidates.length > 0 && selectedDays.size === 1}
        <p class="title-s">{i18n.t('scheduleShareWith')}</p>
        {#each shareOptions(shareCandidates) as o (o.ids.join(','))}
          {@const checked = o.ids.every((id) => shared.has(id))}
          <label class="check body-m">
            <input type="checkbox" {checked} onchange={() => (shared = toggleAll(shared, o.ids, !checked))} />
            <span>{o.windows.map(range).join(' + ')}{#if o.group !== null}<span class="marker">{` · ${shareMarker(schedule, o.group)}`}</span>{/if}</span>
          </label>
        {/each}
      {/if}
    {/if}


    {#if !isNew}<div><Button variant="danger" icon="delete" onclick={ondelete}>{i18n.t('scheduleWindowDelete')}</Button></div>{/if}
    {#if error}<p class="body-m error-text">{error}</p>{/if}
  </div>
  {#snippet actions()}
    <Button variant="text" onclick={onclose}>{i18n.t('cancel')}</Button>
    <Button disabled={!valid} onclick={apply}>{i18n.t('done')}</Button>
  {/snippet}
</Dialog>

<style>
  .form { display: flex; flex-direction: column; gap: 10px; color: var(--on-surface); }
  .chips { display: flex; flex-wrap: wrap; gap: 6px; }
  .chips button {
    height: 32px; padding: 0 12px; border-radius: var(--radius-s); border: 1px solid var(--outline);
    background: transparent; color: var(--on-surface-variant); cursor: pointer; font-weight: 500;
  }
  .chips .selected { background: var(--secondary-container); color: var(--on-secondary-container); border-color: transparent; }
  /* Start, then "– end" – on one line where it fits, the end below it otherwise (12-hour clock). */
  .times { display: flex; align-items: center; gap: 8px 12px; flex-wrap: wrap; }
  .to { display: inline-flex; align-items: center; gap: 8px; }
  .check { display: flex; gap: 10px; align-items: flex-start; cursor: pointer; }
  .marker { color: var(--on-surface-variant); }
  .check input { width: 18px; height: 18px; accent-color: var(--primary); margin: 1px 0 0; flex: none; }
</style>
