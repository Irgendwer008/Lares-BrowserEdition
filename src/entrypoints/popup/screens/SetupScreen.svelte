<!-- SPDX-License-Identifier: GPL-3.0-or-later -->
<!--
  Guardian code setup (Android: SetupScreen). Modes: FIRST (welcome first), RECOVERY (after the
  recovery code was used), CHANGE (from the settings, while unlocked). Steps: method → password or
  authenticator → recovery code → done.
-->
<script lang="ts">
  import { i18n } from '#i18n';
  import { renderSVG } from 'uqr';
  import { CodeRequiredError } from '@/core/data/appState';
  import { BackupCodec } from '@/core/data/backup';
  import TotpTakeOverDialog from '../dialogs/TotpTakeOverDialog.svelte';
  import SetupProgress, { type Stage } from '../setup/SetupProgress.svelte';
  import TourPage, { TOUR_PAGES } from '../setup/TourPage.svelte';
  import { UnlockManager, type TotpSetup } from '@/core/unlock/unlockManager';
  import Button from '@/lib/ui/Button.svelte';
  import OptionCard from '@/lib/ui/OptionCard.svelte';
  import TextField from '@/lib/ui/TextField.svelte';
  import Wordmark from '@/lib/ui/Wordmark.svelte';
  import { uiLocale } from '@/lib/timeFormat';
  import { ui, useModel } from '../ui.svelte';

  let {
    mode,
    onfinish,
    oncancel,
    inTab = false,
    startWithRestore = false,
  }: { mode: 'FIRST' | 'RECOVERY' | 'CHANGE'; onfinish: () => void; oncancel?: () => void; inTab?: boolean; startWithRestore?: boolean } = $props();
  const model = useModel();
  const unlock = model.services.unlock;

  type Step = 'welcome' | 'tour' | 'intro' | 'method' | 'password' | 'totp' | 'recovery' | 'restore';
  // svelte-ignore state_referenced_locally
  let step = $state<Step>(mode !== 'FIRST' ? 'method' : startWithRestore ? 'restore' : 'welcome');
  let tourPage = $state(0);

  // Progress circles (Android: SetupProgress): the whole way for the first setup, else code + recovery.
  // svelte-ignore state_referenced_locally
  const stages: Stage[] = mode === 'FIRST' ? ['welcome', 'tour', 'guardian', 'code', 'recovery'] : ['code', 'recovery'];
  const stage = $derived<Stage>(
    step === 'welcome' ? 'welcome' : step === 'tour' ? 'tour' : step === 'intro' ? 'guardian' : step === 'recovery' ? 'recovery' : 'code',
  );

  function tourBack() {
    if (tourPage === 0) step = 'welcome';
    else tourPage--;
  }
  function tourNext() {
    if (tourPage === TOUR_PAGES - 1) step = 'intro';
    else tourPage++;
  }

  // Restore from export (first setup only): rules + the other device's authenticator code.
  let restoreSealed = $state<string | null>(null);
  let restoreNotice = $state<string | null>(null);
  let restoreError = $state<string | null>(null);
  let restoreInput: HTMLInputElement | undefined = $state();

  function startRestore() {
    // In the popup the file picker would close it (Firefox): continue in a tab.
    if (!inTab) {
      void browser.tabs.create({ url: browser.runtime.getURL('/popup.html?tab=restore') }).then(() => window.close());
      return;
    }
    restoreError = null;
    step = 'restore';
  }

  async function restoreFile(e: Event) {
    const file = (e.currentTarget as HTMLInputElement).files?.[0];
    if (restoreInput) restoreInput.value = '';
    if (!file) return;
    let backup;
    try {
      backup = BackupCodec.decode(await file.text());
    } catch {
      restoreError = i18n.t('setupRestoreFailed');
      return;
    }
    await model.services.rules.importBackup(backup);
    if (backup.guardianTotp === null) {
      restoreNotice = i18n.t('setupRestoreNoTotp');
      step = 'method';
      return;
    }
    restoreSealed = backup.guardianTotp;
  }

  function restoreCancelled() {
    restoreSealed = null;
    restoreNotice = i18n.t('setupRestoreCancelled');
    step = 'method';
  }
  let busy = $state(false);

  // Password
  let password = $state('');
  let repeat = $state('');
  let passwordError = $state<string | null>(null);
  let repeatError = $state<string | null>(null);

  // Authenticator
  let totp = $state<TotpSetup | null>(null);
  let totpCode = $state('');
  let totpError = $state<string | null>(null);

  // Recovery code
  let recovery = $state('');
  let stored = $state(false);
  let notAllowed = $state(false);

  async function run(action: () => Promise<void>) {
    busy = true;
    try {
      await action();
    } catch (e) {
      // Unlocked mode ran out during a change / recovery: the code is needed again.
      if (e instanceof CodeRequiredError) notAllowed = true;
      else throw e;
    } finally {
      busy = false;
    }
  }

  function startTotp() {
    totp = unlock.beginTotpSetup('Browser');
    totpCode = '';
    totpError = null;
    step = 'totp';
  }

  async function savePassword(e: SubmitEvent) {
    e.preventDefault();
    passwordError = password.length < UnlockManager.MIN_PASSWORD_LENGTH ? i18n.t('setupPasswordTooShort', UnlockManager.MIN_PASSWORD_LENGTH) : null;
    repeatError = !passwordError && password !== repeat ? i18n.t('setupPasswordMismatch') : null;
    if (passwordError || repeatError) return;
    await run(async () => {
      recovery = await unlock.setupPassword(password);
      password = repeat = '';
      step = 'recovery';
    });
  }

  async function confirmTotp(e: SubmitEvent) {
    e.preventDefault();
    await run(async () => {
      const code = await unlock.confirmTotpSetup(totp!, totpCode);
      if (code === null) {
        totpError = i18n.t('setupTotpWrong');
        return;
      }
      totp = null;
      recovery = code;
      step = 'recovery';
    });
  }

  async function copyRecovery() {
    await navigator.clipboard.writeText(recovery);
    ui.snack(i18n.t('setupRecoveryCopied'));
  }

  function saveRecovery() {
    const created = new Date().toLocaleString(uiLocale());
    const text = i18n.t('recoveryFileContent', [recovery, created]);
    const url = URL.createObjectURL(new Blob([text], { type: 'text/plain;charset=utf-8' }));
    const a = Object.assign(document.createElement('a'), { href: url, download: 'lares-recovery-code.txt' });
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
  }

  async function finish() {
    await run(async () => {
      await unlock.completeSetup();
      onfinish();
    });
  }

  const qr = $derived(totp ? renderSVG(totp.provisioningUri, { border: 2 }) : '');
</script>

<div class="setup">
  {#if step === 'welcome'}
    <div class="brand"><Wordmark height={64} /></div>
    <p class="title-m muted">{i18n.t('homeTagline')}</p>
    <h1 class="headline">{i18n.t('setupWelcomeTitle')}</h1>
    <p class="body-l pre">{i18n.t('setupWelcomeBody')}</p>
    <Button full onclick={() => { tourPage = 0; step = 'tour'; }}>{i18n.t('setupContinue')}</Button>
  {:else if step === 'tour'}
    <TourPage page={tourPage} onback={tourBack} onskip={() => (step = 'intro')} onnext={tourNext} />
  {:else if step === 'intro'}
    <h1 class="headline">{i18n.t('setupIntroTitle')}</h1>
    <p class="body-l pre">{i18n.t('setupIntroBody')}</p>
    <div class="row">
      <Button variant="text" onclick={() => { tourPage = TOUR_PAGES - 1; step = 'tour'; }}>{i18n.t('back')}</Button>
      <Button onclick={() => (step = 'method')}>{i18n.t('setupIntroStart')}</Button>
    </div>
  {:else if step === 'restore'}
    <h1 class="headline">{i18n.t('setupRestore')}</h1>
    <p class="body-l">{i18n.t('setupRestorePick')}</p>
    {#if restoreError}<p class="body-m error-text">{restoreError}</p>{/if}
    <input bind:this={restoreInput} type="file" accept="application/json,.json" hidden onchange={restoreFile} />
    <div class="row">
      <Button variant="text" onclick={() => (step = 'method')}>{i18n.t('back')}</Button>
      <Button icon="upload" onclick={() => restoreInput?.click()}>{i18n.t('setupRestoreChooseFile')}</Button>
    </div>
  {:else if step === 'method'}
    {#if restoreNotice}<p class="notice body-m">{restoreNotice}</p>{/if}
    {#if mode === 'RECOVERY'}<p class="notice body-m">{i18n.t('setupReSetupNotice')}</p>{/if}
    {#if mode === 'CHANGE'}<p class="notice body-m">{i18n.t('setupChangeNotice')}</p>{/if}
    <h1 class="headline">{i18n.t('setupMethodTitle')}</h1>
    <p class="body-l">{i18n.t('setupMethodBody')}</p>
    <OptionCard title={i18n.t('setupMethodPasswordTitle')} description={i18n.t('setupMethodPasswordDesc')} onclick={() => (step = 'password')} />
    <OptionCard title={i18n.t('setupMethodTotpTitle')} description={i18n.t('setupMethodTotpDesc')} onclick={startTotp} />
    {#if mode === 'FIRST'}
      <Button variant="outlined" full icon="upload" onclick={startRestore}>{i18n.t('setupRestore')}</Button>
      {#if !inTab}<p class="body-s muted">{i18n.t('setupRestoreOpenTab')}</p>{/if}
    {/if}
    <div class="row">
      {#if mode === 'FIRST'}<Button variant="text" onclick={() => (step = 'intro')}>{i18n.t('back')}</Button>{/if}
      {#if mode === 'CHANGE'}<Button variant="text" onclick={() => oncancel?.()}>{i18n.t('cancel')}</Button>{/if}
    </div>
  {:else if step === 'password'}
    <h1 class="headline">{i18n.t('setupPasswordTitle')}</h1>
    <form onsubmit={savePassword}>
      <TextField label={i18n.t('setupPasswordLabel')} secret bind:value={password} error={passwordError} autofocus />
      <TextField label={i18n.t('setupPasswordRepeatLabel')} secret bind:value={repeat} error={repeatError} />
      <div class="row">
        <Button variant="text" onclick={() => (step = 'method')}>{i18n.t('back')}</Button>
        <Button type="submit" disabled={busy}>{i18n.t('setupContinue')}</Button>
      </div>
    </form>
  {:else if step === 'totp' && totp}
    <h1 class="headline">{i18n.t('setupTotpTitle')}</h1>
    <p class="body-m">{i18n.t('setupTotpBody')}</p>
    <div class="qr" role="img" aria-label={i18n.t('setupTotpQrDescription')}>{@html qr}</div>
    <p class="body-s muted">{i18n.t('setupTotpManual')}</p>
    <code class="secret">{totp.secretBase32.replace(/(.{4})/g, '$1 ').trim()}</code>
    <form onsubmit={confirmTotp}>
      <TextField label={i18n.t('setupTotpCodeLabel')} bind:value={totpCode} inputmode="numeric" maxlength={6} error={totpError} secret />
      <div class="row">
        <Button variant="text" onclick={() => (step = 'method')}>{i18n.t('back')}</Button>
        <Button type="submit" disabled={busy || totpCode.trim().length < 6}>{i18n.t('setupTotpConfirm')}</Button>
      </div>
    </form>
  {:else if step === 'recovery'}
    <h1 class="headline">{i18n.t('setupRecoveryTitle')}</h1>
    <p class="body-m">{i18n.t('setupRecoveryBody')}</p>
    <code class="recovery">{recovery}</code>
    <div class="row start">
      <Button variant="tonal" icon="copy" onclick={copyRecovery}>{i18n.t('setupRecoveryCopy')}</Button>
      <Button variant="tonal" icon="download" onclick={saveRecovery}>{i18n.t('setupRecoverySave')}</Button>
    </div>
    <p class="body-s muted">{i18n.t('setupRecoveryExportWarning')}</p>
    <label class="check body-m">
      <input type="checkbox" bind:checked={stored} />
      {i18n.t('setupRecoveryConfirm')}
    </label>
    {#if notAllowed}<p class="body-m error-text">{i18n.t('setupUnlockExpired')}</p>{/if}
    <Button full disabled={!stored || busy} onclick={finish}>{i18n.t('setupFinish')}</Button>
  {/if}
  {#if step !== 'restore'}<div class="progress-slot"><SetupProgress {stages} current={stage} tourPages={TOUR_PAGES} {tourPage} /></div>{/if}
</div>

{#if restoreSealed}
  <TotpTakeOverDialog title={i18n.t('setupRestore')} body={i18n.t('setupRestoreBody')} sealed={restoreSealed} onrestored={onfinish} oncancel={restoreCancelled} />
{/if}

<style>
  /* Every step has the same height (the popup's 600 px), the progress circles at the bottom. */
  .setup { display: flex; flex-direction: column; gap: 16px; padding: 24px 20px 0; height: calc(600px / var(--ui-zoom, 1)); overflow-y: auto; }
  .progress-slot { margin-top: auto; position: sticky; bottom: 0; background: var(--surface); padding-bottom: 8px; }
  .brand { color: var(--on-surface); margin-top: 8px; }
  .pre { white-space: pre-line; }
  .notice { background: var(--secondary-container); color: var(--on-secondary-container); padding: 12px 16px; border-radius: var(--radius-m); }
  form { display: flex; flex-direction: column; gap: 12px; }
  .row { display: flex; justify-content: space-between; gap: 8px; align-items: center; }
  .row.start { justify-content: flex-start; flex-wrap: wrap; }
  .qr { width: 200px; align-self: center; background: #fff; padding: 4px; border-radius: var(--radius-s); }
  .qr :global(svg) { display: block; width: 100%; height: auto; }
  .secret, .recovery {
    font-family: ui-monospace, "Cascadia Mono", Menlo, monospace; background: var(--surface-container-high);
    border-radius: var(--radius-s); padding: 12px; text-align: center; word-break: break-all; user-select: all;
  }
  .secret { font-size: 13px; }
  .recovery { font-size: 18px; letter-spacing: 1px; }
  .check { display: flex; gap: 12px; align-items: flex-start; cursor: pointer; }
  .check input { width: 18px; height: 18px; accent-color: var(--primary); margin: 1px 0 0; flex: none; }
</style>
