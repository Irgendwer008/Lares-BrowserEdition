<!-- SPDX-License-Identifier: GPL-3.0-or-later -->
<!-- One page of the first-setup tour (Android: TutorialPage): what Lares blocks, the three modes, schedules, the code. -->
<script module lang="ts">
  export const TOUR_PAGES = 4;
</script>

<script lang="ts">
  import { i18n } from '#i18n';
  import Button from '@/lib/ui/Button.svelte';
  import Icon from '@/lib/ui/Icon.svelte';
  import type { IconName } from '@/lib/ui/icons';
  import ScheduleIllustration from './ScheduleIllustration.svelte';

  let { page, onback, onskip, onnext }: { page: number; onback: () => void; onskip: () => void; onnext: () => void } = $props();
</script>

{#snippet header(icon: IconName, title: string)}
  <div class="header">
    <span class="badge"><Icon name={icon} /></span>
    <h1 class="headline">{title}</h1>
  </div>
{/snippet}
{#snippet point(icon: IconName, text: string)}
  <p class="point body-m"><Icon name={icon} size={20} /><span>{text}</span></p>
{/snippet}
{#snippet mode(icon: IconName, title: string, body: string)}
  <div class="mode">
    <Icon name={icon} />
    <div><p class="title-s">{title}</p><p class="body-s muted">{body}</p></div>
  </div>
{/snippet}

<div class="top">
  <span class="label-l tour-label">{i18n.t('tutorialLabel', [page + 1, TOUR_PAGES])}</span>
  <Button variant="text" onclick={onskip}>{i18n.t('tutorialSkip')}</Button>
</div>

{#if page === 0}
  {@render header('apps', i18n.t('tutorialRulesTitle'))}
  <p class="body-l">{i18n.t('tutorialRulesBody')}</p>
  {@render point('add', i18n.t('tutorialRulesAdd'))}
  {@render point('apps', i18n.t('tutorialRulesTemplates'))}
  {@render point('public', i18n.t('tutorialRulesGroups'))}
{:else if page === 1}
  {@render header('timer', i18n.t('tutorialModesTitle'))}
  <p class="body-l">{i18n.t('tutorialModesBody')}</p>
  {@render mode('lock', i18n.t('ruleAlwaysBlocked'), i18n.t('tutorialModesAlways'))}
  {@render mode('timer', i18n.t('limitDaily'), i18n.t('tutorialModesDaily'))}
  {@render mode('calendar', i18n.t('limitSchedule'), i18n.t('tutorialModesSchedule'))}
{:else if page === 2}
  {@render header('calendar', i18n.t('tutorialSchedulesTitle'))}
  <p class="body-l">{i18n.t('tutorialSchedulesBody')}</p>
  <ScheduleIllustration />
  <p class="body-m">{i18n.t('tutorialSchedulesMore')}</p>
{:else}
  {@render header('key', i18n.t('tutorialCodeTitle'))}
  <p class="body-l">{i18n.t('tutorialCodeBody')}</p>
  {@render point('lock', i18n.t('tutorialCodeChanges'))}
  {@render point('timer', i18n.t('tutorialCodeUnlock'))}
  {@render point('notifications', i18n.t('tutorialCodeProtect'))}
{/if}

<div class="row">
  <Button variant="text" onclick={onback}>{i18n.t('back')}</Button>
  <Button onclick={onnext}>{page === TOUR_PAGES - 1 ? i18n.t('tutorialFinish') : i18n.t('tutorialNext')}</Button>
</div>

<style>
  .top { display: flex; align-items: center; justify-content: space-between; }
  .tour-label { color: var(--primary); }
  .header { display: flex; align-items: center; gap: 12px; }
  .badge { width: 48px; height: 48px; border-radius: 50%; display: grid; place-items: center; flex: none; background: var(--primary-container); color: var(--on-primary-container); }
  .point { display: flex; gap: 12px; align-items: flex-start; }
  .point :global(svg) { color: var(--primary); margin-top: 1px; }
  .mode { display: flex; gap: 12px; padding: 12px; border: 1px solid var(--outline-variant); border-radius: var(--radius-m); }
  .mode :global(svg) { color: var(--primary); }
  .row { display: flex; justify-content: space-between; align-items: center; }
</style>
