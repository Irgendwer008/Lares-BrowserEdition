<!-- SPDX-License-Identifier: GPL-3.0-or-later -->
<!--
  The mode of a rule or group (Android: mode selection with the schedule dropdown): always blocked,
  a daily limit (minutes) or a schedule. `valid` reports input errors.
-->
<script module lang="ts">
  export type Mode = { kind: 'always' } | { kind: 'daily'; minutes: number } | { kind: 'schedule'; scheduleId: number };

  export function modeOf(limitMinutesPerDay: number | null, scheduleId: number | null | undefined): Mode {
    if (scheduleId != null) return { kind: 'schedule', scheduleId };
    return limitMinutesPerDay === null ? { kind: 'always' } : { kind: 'daily', minutes: limitMinutesPerDay };
  }

  /** The stored fields for a mode. */
  export function fieldsOf(mode: Mode): { limit: number | null; scheduleId: number | null } {
    return mode.kind === 'daily' ? { limit: mode.minutes, scheduleId: null } : mode.kind === 'schedule' ? { limit: null, scheduleId: mode.scheduleId } : { limit: null, scheduleId: null };
  }
</script>

<script lang="ts">
  import { i18n } from '#i18n';
  import Button from '@/lib/ui/Button.svelte';
  import TextField from '@/lib/ui/TextField.svelte';
  import { openScheduleEditor, scheduleSummary } from './schedules';
  import { useModel } from './ui.svelte';

  let { value = $bindable({ kind: 'always' }), valid = $bindable(true) }: { value?: Mode; valid?: boolean } = $props();
  const model = useModel();

  // svelte-ignore state_referenced_locally
  let kind = $state<Mode['kind']>(value.kind);
  // svelte-ignore state_referenced_locally
  let minutes = $state(value.kind === 'daily' ? String(value.minutes) : '30');
  // svelte-ignore state_referenced_locally
  let scheduleId = $state<string>(value.kind === 'schedule' && value.scheduleId > 0 ? String(value.scheduleId) : '');

  $effect(() => {
    if (kind === 'schedule' && scheduleId === '' && model.schedules.length > 0) scheduleId = String(model.schedules[0]!.id);
  });

  $effect(() => {
    const n = Number.parseInt(minutes, 10);
    if (kind === 'always') {
      valid = true;
      value = { kind: 'always' };
    } else if (kind === 'daily') {
      valid = /^\d+$/.test(minutes.trim()) && n >= 0 && n <= 1440;
      if (valid) value = { kind: 'daily', minutes: n };
    } else {
      valid = scheduleId !== '' && model.schedules.some((s) => String(s.id) === scheduleId);
      // Also without a schedule yet (0): "Schedule" stays the chosen mode, e.g. while one is created.
      value = { kind: 'schedule', scheduleId: valid ? Number(scheduleId) : 0 };
    }
  });

  const selected = $derived(model.schedules.find((s) => String(s.id) === scheduleId));
</script>

<div class="mode">
  <label class="radio"><input type="radio" checked={kind === 'always'} onchange={() => (kind = 'always')} />{i18n.t('limitAlways')}</label>
  <label class="radio"><input type="radio" checked={kind === 'daily'} onchange={() => (kind = 'daily')} />{i18n.t('limitDaily')}</label>
  {#if kind === 'daily'}
    <TextField label={i18n.t('limitMinutesLabel')} bind:value={minutes} inputmode="numeric" error={valid ? null : ' '} />
  {/if}
  <label class="radio"><input type="radio" checked={kind === 'schedule'} onchange={() => (kind = 'schedule')} />{i18n.t('limitSchedule')}</label>
  {#if kind === 'schedule'}
    {#if model.schedules.length === 0}
      <p class="body-m muted">{i18n.t('limitScheduleNone')}</p>
      <div><Button variant="tonal" icon="add" onclick={() => openScheduleEditor(null)}>{i18n.t('limitScheduleCreate')}</Button></div>
    {:else}
      <label class="select">
        <span class="body-s muted">{i18n.t('limitScheduleChoose')}</span>
        <select bind:value={scheduleId}>
          {#each model.schedules as s (s.id)}<option value={String(s.id)}>{s.name}</option>{/each}
        </select>
      </label>
      {#if selected}<p class="body-s muted">{scheduleSummary(selected)}</p>{/if}
      <div><Button variant="text" icon="calendar" onclick={() => openScheduleEditor(null, true)}>{i18n.t('limitScheduleManage')}</Button></div>
    {/if}
  {/if}
</div>

<style>
  .mode { display: flex; flex-direction: column; gap: 8px; color: var(--on-surface); }
  .radio { display: flex; align-items: center; gap: 12px; cursor: pointer; min-height: 32px; }
  .radio input { width: 18px; height: 18px; accent-color: var(--primary); margin: 0; }
  .select { display: flex; flex-direction: column; gap: 4px; }
  select { height: 44px; border-radius: 4px; border: 1px solid var(--outline); background: transparent; padding: 0 12px; color: var(--on-surface); }
  select option { background: var(--surface-container-high); }
</style>
