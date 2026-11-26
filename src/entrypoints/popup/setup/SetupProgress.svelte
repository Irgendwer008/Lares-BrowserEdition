<!-- SPDX-License-Identifier: GPL-3.0-or-later -->
<!--
  Where you are in the setup: icon circles (done, current, to come) joined by short lines (Android:
  SetupProgress). The tour is one circle; while it's the current step it splits into one smaller
  numbered circle per page (instead of its own page dots).
-->
<script module lang="ts">
  export type Stage = 'welcome' | 'tour' | 'guardian' | 'code' | 'recovery';
</script>

<script lang="ts">
  import { i18n } from '#i18n';
  import Icon from '@/lib/ui/Icon.svelte';
  import LaresMark from '@/lib/ui/LaresMark.svelte';
  import type { IconName } from '@/lib/ui/icons';

  let { stages, current, tourPages = 0, tourPage = 0 }: { stages: readonly Stage[]; current: Stage; tourPages?: number; tourPage?: number } = $props();

  const ICON: Record<Exclude<Stage, 'welcome'>, IconName> = { tour: 'info', guardian: 'shield', code: 'key', recovery: 'lock' };
  const label = (s: Stage) =>
    ({ welcome: i18n.t('setupStageWelcome'), tour: i18n.t('setupStageTutorial'), guardian: i18n.t('setupStageGuardian'), code: i18n.t('setupStageCode'), recovery: i18n.t('setupStageRecovery') })[s];

  /** One circle per stage; the tour expanded to one per page only while it's the current step. */
  type Node = { stage: Stage; page: number | null };
  const nodes = $derived<Node[]>(stages.flatMap<Node>((s) => (s === 'tour' && current === 'tour' ? Array.from({ length: tourPages }, (_, p) => ({ stage: s, page: p })) : [{ stage: s, page: null }])));
  const index = $derived(Math.max(0, nodes.findIndex((n) => n.stage === current && (n.page === null || n.page === tourPage))));
</script>

<div class="progress" role="img" aria-label={i18n.t('setupProgress', [stages.indexOf(current) + 1, stages.length, label(current)])}>
  {#each nodes as node, i (`${node.stage}-${node.page}`)}
    {#if i > 0}<span class="line" class:done={i <= index}></span>{/if}
    <span class="circle" class:done={i < index} class:current={i === index}>
      {#if node.stage === 'welcome'}
        <span class="mark"><LaresMark size={i === index ? 12 : 10} /></span>
      {:else if node.page !== null}
        <span class="num">{node.page + 1}</span>
      {:else}
        <Icon name={ICON[node.stage as keyof typeof ICON]} size={i === index ? 18 : 16} />
      {/if}
    </span>
  {/each}
</div>

<style>
  .progress { display: flex; align-items: center; justify-content: center; padding: 12px 0 4px; }
  .line { width: 10px; height: 2px; background: var(--outline-variant); }
  .line.done { background: var(--primary); }
  .circle {
    width: 28px; height: 28px; border-radius: 50%; display: grid; place-items: center; flex: none;
    background: var(--surface-variant); color: var(--on-surface-variant);
  }
  .circle.done { background: var(--primary-container); color: var(--on-primary-container); }
  .circle.current { width: 34px; height: 34px; background: var(--primary); color: var(--on-primary); }
  .num { font-size: 12px; font-weight: 600; }
  /* The Lares "L" in the circle's text color. */
  .mark :global(svg) { fill: currentColor; }
</style>
