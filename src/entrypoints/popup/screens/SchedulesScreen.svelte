<!-- SPDX-License-Identifier: GPL-3.0-or-later -->
<!-- The schedules (Android: SchedulesScreen): list with summary and who uses each; the week editor opens in a tab. -->
<script lang="ts">
  import { i18n } from '#i18n';
  import Button from '@/lib/ui/Button.svelte';
  import Icon from '@/lib/ui/Icon.svelte';
  import TopBar from '@/lib/ui/TopBar.svelte';
  import { openScheduleEditor, scheduleSummary } from '../schedules';
  import { ui, useModel } from '../ui.svelte';

  const model = useModel();

  /** Rules (not in a group – the group's choice applies to them) and groups using a schedule. */
  function usedBy(id: number): number {
    const groupIds = new Set(model.groups.map((g) => g.id));
    const rules = model.rules.filter((r) => r.type === 'WEBSITE' && r.scheduleId === id && (r.groupId === null || !groupIds.has(r.groupId)));
    return rules.length + model.groups.filter((g) => g.scheduleId === id).length;
  }
</script>

<TopBar title={i18n.t('schedulesTitle')} onback={() => ui.back({ name: 'settings' })} />

<div class="content">
  {#if model.schedules.length === 0}
    <div class="empty">
      <Icon name="calendar" size={48} />
      <p class="body-m">{i18n.t('schedulesEmpty')}</p>
    </div>
  {:else}
    <p class="body-s muted hint">{i18n.t('schedulesHint')}</p>
    {#each model.schedules as s (s.id)}
      {@const n = usedBy(s.id)}
      <button class="item" onclick={() => openScheduleEditor(s.id)}>
        <Icon name="calendar" />
        <span class="text">
          <span class="body-l">{s.name}</span>
          <span class="body-m muted">{i18n.t('scheduleListLine', [scheduleSummary(s), n === 0 ? i18n.t('scheduleUnused') : i18n.t('scheduleUsedBy', n)])}</span>
        </span>
        <Icon name="openInNew" size={18} />
      </button>
    {/each}
  {/if}
  <div class="new"><Button icon="add" onclick={() => openScheduleEditor(null)}>{i18n.t('scheduleNew')}</Button></div>
</div>

<style>
  .content { display: flex; flex-direction: column; padding: 0 0 24px; }
  .hint { padding: 4px 16px 8px; }
  .empty { display: flex; flex-direction: column; align-items: center; text-align: center; gap: 12px; padding: 32px; color: var(--primary); }
  .empty p { color: var(--on-surface); }
  .item {
    display: flex; align-items: center; gap: 16px; padding: 12px 16px; width: 100%; text-align: left;
    border: 0; background: none; color: var(--on-surface); font: inherit; cursor: pointer;
  }
  .item:hover { background: color-mix(in srgb, var(--on-surface) 5%, transparent); }
  .item :global(svg) { color: var(--on-surface-variant); flex: none; }
  .text { flex: 1; min-width: 0; display: flex; flex-direction: column; }
  .new { padding: 16px; display: flex; justify-content: flex-end; }
</style>
