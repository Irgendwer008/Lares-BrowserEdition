<!-- SPDX-License-Identifier: GPL-3.0-or-later -->
<!--
  Takes over the authenticator code of another device from a rules export (TotpTransfer): asks for
  that device's recovery code, then the same authenticator app and recovery code work here
  (Android: TotpRestoreDialog). Allowed during the first setup or while unlocked.
-->
<script lang="ts">
  import { i18n } from '#i18n';
  import { CodeRequiredError } from '@/core/data/appState';
  import Button from '@/lib/ui/Button.svelte';
  import Dialog from '@/lib/ui/Dialog.svelte';
  import TextField from '@/lib/ui/TextField.svelte';
  import { useModel } from '../ui.svelte';

  let { title, body, sealed, onrestored, oncancel }: { title: string; body: string; sealed: string; onrestored: () => void; oncancel: () => void } = $props();
  const unlock = useModel().services.unlock;
  let code = $state('');
  let error = $state<string | null>(null);
  let busy = $state(false);

  async function submit(e: SubmitEvent) {
    e.preventDefault();
    busy = true;
    error = null;
    try {
      const result = await unlock.restoreTotp(sealed, code);
      if (result !== 'Restored') {
        error = i18n.t('backupTotpWrong');
        return;
      }
      await unlock.completeSetup();
      onrestored();
    } catch (err) {
      if (!(err instanceof CodeRequiredError)) throw err;
      error = i18n.t('backupTotpNotAllowed');
    } finally {
      busy = false;
    }
  }
</script>

<Dialog {title} icon="key" onclose={oncancel}>
  <p>{body}</p>
  <form id="takeover-form" onsubmit={submit}>
    <TextField label={i18n.t('recoveryCodeLabel')} secret bind:value={code} {error} autofocus />
  </form>
  {#snippet actions()}
    <Button variant="text" onclick={oncancel}>{i18n.t('cancel')}</Button>
    <Button type="submit" disabled={busy || code.trim().length === 0} onclick={() => (document.getElementById('takeover-form') as HTMLFormElement).requestSubmit()}>
      {i18n.t('backupTotpTakeOver')}
    </Button>
  {/snippet}
</Dialog>
