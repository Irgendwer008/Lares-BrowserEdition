<!-- SPDX-License-Identifier: GPL-3.0-or-later -->
<!-- Privacy policy (Android: privacy screen). The full English version for the stores is docs/privacy-policy.md. -->
<script lang="ts">
  import { i18n } from '#i18n';
  import TopBar from '@/lib/ui/TopBar.svelte';
  import { ui } from '../ui.svelte';

  const [intro, ...points] = i18n.t('privacyBody').split('\n\n');
  const bullets = points.join('\n').split('\n').map((l) => l.replace(/^•\s*/, '')).filter(Boolean);
</script>

<TopBar title={i18n.t('privacyTitle')} onback={() => ui.go({ name: 'settings' })} />

<div class="content">
  <p class="title-m">{intro}</p>
  <ul class="body-m">
    {#each bullets as b, i (i)}<li>{b}</li>{/each}
  </ul>
</div>

<style>
  .content { display: flex; flex-direction: column; gap: 12px; padding: 8px 16px 24px; }
  ul { margin: 0; padding-left: 20px; display: flex; flex-direction: column; gap: 10px; color: var(--on-surface-variant); }
  li::marker { color: var(--primary); }
</style>
