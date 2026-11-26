<!-- SPDX-License-Identifier: GPL-3.0-or-later -->
<!-- Current state of a rule's / group's schedule (Android: main screen state): "Blocked until 17:00", "Timer until 17:00" + bar, "Free until 21:00". -->
<script lang="ts">
  import { i18n } from '#i18n';
  import type { ScheduleStatus } from '@/core/policy/policyEngine';
  import { formatUntil } from '@/lib/timeFormat';
  import UsageBar from '@/lib/ui/UsageBar.svelte';
  import type { Snippet } from 'svelte';

  let { status, extra }: { status: ScheduleStatus; extra?: Snippet } = $props();
  const until = $derived(status.untilMillis === null ? null : formatUntil(status.untilMillis));
  const text = $derived(
    status.mode === 'BLOCK'
      ? until ? i18n.t('scheduleStatusBlockedUntil', [until]) : i18n.t('scheduleStatusBlocked')
      : status.mode === 'FREE'
        ? until ? i18n.t('scheduleStatusFreeUntil', [until]) : i18n.t('scheduleStatusFree')
        : until ? i18n.t('scheduleStatusTimerUntil', [until]) : i18n.t('scheduleStatusTimer'),
  );
</script>

<span class="state">
  <span class="body-m mode {status.mode.toLowerCase()}">{text}</span>
  {#if status.mode === 'TIMER'}
    <span class="row"><UsageBar usedMillis={status.usedMillis} limitMinutes={status.budgetMinutes} />{@render extra?.()}</span>
  {:else if extra}
    <span class="row">{@render extra()}</span>
  {/if}
</span>

<style>
  .state { display: flex; flex-direction: column; gap: 4px; min-width: 0; }
  .row { display: flex; align-items: center; gap: 8px; }
  .mode { font-weight: 500; }
  .block { color: var(--error); }
  .free { color: var(--secondary); }
  .timer { color: var(--tertiary); }
</style>
