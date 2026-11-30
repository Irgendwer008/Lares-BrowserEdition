<!-- SPDX-License-Identifier: GPL-3.0-or-later -->
<!--
  Add / edit a guardian notification channel (Android: ChannelEditorScreen): service, help, fields
  per service, message language, test message, Telegram "Detect chat ID", ntfy random topic.
  Adding is free; saving changes or deleting needs the guardian code.
-->
<script lang="ts">
  import { i18n } from '#i18n';
  import { emptyDraft, isDraftComplete, trimDraft, CHANNEL_TYPES, type ChannelDraft, type ChannelType } from '@/core/alerts/alertChannels';
  import { AlertMessages, ALERT_LANGUAGES } from '@/core/alerts/alertMessages';
  import Button from '@/lib/ui/Button.svelte';
  import TextField from '@/lib/ui/TextField.svelte';
  import TopBar from '@/lib/ui/TopBar.svelte';
  import { channelOrigin, deviceLabel, NetworkAlertSender } from '@/platform/networkAlertSender';
  import { uiLocale } from '@/lib/timeFormat';
  import { grantedPermissions, hasSendingConsent, requestSendingConsent } from '@/platform/permissions';
  import { ui, useModel } from '../ui.svelte';
  import { forgetChannel, keepChannel, type PendingChannel } from '../channelDraft';

  let { channelId, pending }: { channelId: string | null; pending?: PendingChannel } = $props();
  const model = useModel();
  const repo = model.services.channels;
  const sender = new NetworkAlertSender();

  const defaultLanguage = ALERT_LANGUAGES.find((l) => uiLocale().toLowerCase().startsWith(l)) ?? 'en';
  // svelte-ignore state_referenced_locally
  let draft = $state<ChannelDraft>(pending?.draft ?? emptyDraft('TELEGRAM', defaultLanguage));
  // svelte-ignore state_referenced_locally
  let loaded = $state(channelId === null || !!pending?.draft);
  let busy = $state(false);
  let message = $state<{ text: string; error: boolean } | null>(null);

  /** Access to all websites covers every server – then no permission prompt is needed. */
  let allSites = false;
  void grantedPermissions().then((g) => (allSites = g.hostAccess));

  // svelte-ignore state_referenced_locally
  if (channelId !== null && !pending?.draft) {
    void repo.get(channelId).then(async (config) => {
      if (config) draft = await repo.draftOf(config);
      loaded = true;
    });
  }

  // Continuing after a permission prompt closed the popup: say what to do next.
  // svelte-ignore state_referenced_locally
  if (pending?.asked && pending.draft) {
    void hasSendingConsent().then((ok) => {
      if (ok) message = { text: i18n.t('channelConsentGiven'), error: false };
    });
  }

  // Keep the input while the editor is open (Firefox closes the popup for permission prompts).
  $effect(() => {
    const snapshot = JSON.stringify(draft);
    if (loaded) void keepChannel({ channelId, draft: JSON.parse(snapshot), asked: false });
  });

  /** Leaves the editor: the kept input isn't needed any more. */
  function leave() {
    void forgetChannel();
    ui.go({ name: 'settings' });
  }

  const typeName: Record<ChannelType, () => string> = {
    TELEGRAM: () => i18n.t('channelTelegram'),
    NTFY: () => i18n.t('channelNtfy'),
    WEBHOOK: () => i18n.t('channelWebhook'),
    MATRIX: () => i18n.t('channelMatrix'),
  };
  const help: Record<ChannelType, () => string> = {
    TELEGRAM: () => i18n.t('channelHelpTelegram'),
    NTFY: () => i18n.t('channelHelpNtfy'),
    WEBHOOK: () => i18n.t('channelHelpWebhook'),
    MATRIX: () => i18n.t('channelHelpMatrix'),
  };
  const languageName: Record<string, () => string> = {
    en: () => i18n.t('channelLanguageEn'),
    de: () => i18n.t('channelLanguageDe'),
    fr: () => i18n.t('channelLanguageFr'),
  };

  function setType(type: ChannelType) {
    draft = emptyDraft(type, draft.language);
    message = null;
  }

  /**
   * Asks the browser for access to a server and – in Firefox – for the consent to send data (must
   * start right in the click handler – Firefox only allows permission requests directly from a user
   * action). Server access is skipped with access to all websites.
   * Without access the request may still work if the server allows cross-origin requests (Telegram,
   * ntfy and Matrix do). Saving never asks: in Firefox the prompt can close the popup.
   */
  function requestAccess(origin: string | null): Promise<boolean> {
    // The prompt may close the popup – remember that it was opened (storage write starts right away).
    void keepChannel({ channelId, draft: JSON.parse(JSON.stringify(draft)), asked: true });
    return requestSendingConsent(allSites ? null : origin);
  }

  /** Sending needs the consent (Firefox) – false and a message without it. */
  async function consented(): Promise<boolean> {
    if (await hasSendingConsent()) return true;
    message = { text: i18n.t('channelConsentMissing'), error: true };
    return false;
  }

  async function run(action: () => Promise<void>) {
    busy = true;
    message = null;
    try {
      await action();
    } finally {
      busy = false;
    }
  }

  function failure(e: unknown): string {
    const reason = e instanceof Error ? e.message : String(e);
    // fetch() rejects with a TypeError when the browser blocks the request or the network fails.
    return e instanceof TypeError ? `${i18n.t('channelTestFailed')} ${i18n.t('channelPermissionDenied')}` : i18n.t('channelTestFailedReason', [reason]);
  }

  function sendTest() {
    const d = trimDraft(draft);
    if (!isDraftComplete(d)) {
      message = { text: i18n.t('channelIncomplete'), error: true };
      return;
    }
    const access = requestAccess(channelOrigin(d));
    void run(async () => {
      await access;
      if (!(await consented())) return;
      try {
        const { title, text } = AlertMessages.test(d.language, await deviceLabel());
        await sender.send(d, title, text);
        message = { text: i18n.t('channelTestOk'), error: false };
      } catch (e) {
        message = { text: failure(e), error: true };
      }
    });
  }

  function detectChatId() {
    const access = requestAccess('https://api.telegram.org/*');
    void run(async () => {
      await access;
      if (!(await consented())) return;
      try {
        draft = { ...draft, address: await sender.detectTelegramChatId(draft.secret) };
      } catch (e) {
        message = { text: e instanceof Error && e.message === 'no message found' ? i18n.t('channelDetectFailed') : failure(e), error: true };
      }
    });
  }

  function randomTopic() {
    const alphabet = 'abcdefghijklmnopqrstuvwxyz0123456789';
    const bytes = crypto.getRandomValues(new Uint8Array(20));
    draft = { ...draft, address: `lares-${Array.from(bytes, (b) => alphabet[b % alphabet.length]).join('')}` };
  }

  function save() {
    const d = trimDraft(draft);
    if (!isDraftComplete(d)) {
      message = { text: i18n.t('channelIncomplete'), error: true };
      return;
    }
    void run(async () => {
      const ok = await ui.guarded(async () => {
        if (channelId === null) await repo.add(d);
        else await repo.update(channelId, d);
      });
      if (ok) leave();
    });
  }

  async function remove() {
    if (channelId !== null && (await ui.guarded(() => repo.remove(channelId)))) leave();
  }
</script>

<TopBar title={channelId === null ? i18n.t('channelAddTitle') : i18n.t('channelEditTitle')} onback={leave} />

{#if loaded}
  <div class="content">
    {#if channelId === null}
      <div class="chips" role="radiogroup" aria-label={i18n.t('channelType')}>
        {#each CHANNEL_TYPES as t (t)}
          <button role="radio" aria-checked={draft.type === t} class:selected={draft.type === t} onclick={() => setType(t)}>{typeName[t]()}</button>
        {/each}
      </div>
    {:else}
      <p class="title-m">{typeName[draft.type]()}</p>
    {/if}

    <p class="help body-m">{help[draft.type]()}</p>

    {#if draft.type === 'TELEGRAM'}
      <TextField label={i18n.t('channelBotToken')} secret bind:value={draft.secret} />
      <TextField label={i18n.t('channelChatId')} bind:value={draft.address} inputmode="numeric" />
      <div><Button variant="tonal" disabled={busy || draft.secret.trim() === ''} onclick={detectChatId}>{i18n.t('channelDetectChatId')}</Button></div>
    {:else if draft.type === 'NTFY'}
      <TextField label={i18n.t('channelServer')} bind:value={draft.server} inputmode="url" />
      <TextField label={i18n.t('channelTopic')} bind:value={draft.address} />
      <div><Button variant="tonal" onclick={randomTopic}>{i18n.t('channelRandomTopic')}</Button></div>
      <TextField label={i18n.t('channelTokenOptional')} secret bind:value={draft.secret} />
    {:else if draft.type === 'WEBHOOK'}
      <TextField label={i18n.t('channelUrl')} bind:value={draft.server} inputmode="url" placeholder="https://" />
      <TextField label={i18n.t('channelTokenOptional')} secret bind:value={draft.secret} />
    {:else}
      <TextField label={i18n.t('channelHomeserver')} bind:value={draft.server} inputmode="url" placeholder="https://" />
      <TextField label={i18n.t('channelRoomId')} bind:value={draft.address} placeholder="!…:example.org" />
      <TextField label={i18n.t('channelAccessToken')} secret bind:value={draft.secret} />
    {/if}

    <label class="select">
      <span class="body-s muted">{i18n.t('channelLanguage')}</span>
      <select bind:value={draft.language}>
        {#each ALERT_LANGUAGES as l (l)}<option value={l}>{languageName[l]!()}</option>{/each}
      </select>
    </label>

    {#if message}<p class="body-m" class:error-text={message.error} role="status">{message.text}</p>{/if}

    <div class="row">
      <Button variant="outlined" icon="send" disabled={busy} onclick={sendTest}>{i18n.t('channelSendTest')}</Button>
      <Button disabled={busy} onclick={save}>{i18n.t('ruleDialogSave')}</Button>
    </div>
    {#if channelId !== null}
      <p class="body-s muted">{i18n.t('channelEditHint')}</p>
      <div><Button variant="danger" icon="delete" onclick={remove}>{i18n.t('channelDelete')}</Button></div>
    {/if}
  </div>
{/if}

<style>
  .content { display: flex; flex-direction: column; gap: 12px; padding: 8px 16px 24px; }
  .help { white-space: pre-line; background: var(--surface-container-high); color: var(--on-surface-variant); padding: 12px 16px; border-radius: var(--radius-m); }
  .chips { display: flex; flex-wrap: wrap; gap: 8px; }
  .chips button {
    height: 32px; padding: 0 16px; border-radius: var(--radius-s); border: 1px solid var(--outline);
    background: transparent; color: var(--on-surface-variant); cursor: pointer; font-weight: 500;
  }
  .chips .selected { background: var(--secondary-container); color: var(--on-secondary-container); border-color: transparent; }
  .select { display: flex; flex-direction: column; gap: 4px; }
  select { height: 44px; border-radius: 4px; border: 1px solid var(--outline); background: transparent; padding: 0 12px; color: var(--on-surface); }
  select option { background: var(--surface-container-high); }
  .row { display: flex; justify-content: space-between; gap: 8px; flex-wrap: wrap; }
</style>
