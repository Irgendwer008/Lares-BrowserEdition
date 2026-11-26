<!-- SPDX-License-Identifier: GPL-3.0-or-later -->
<!--
  Week editor for a schedule (Android: ScheduleEditorScreen), shown in a tab: name, what applies
  outside the windows, and a week grid like a calendar – click an empty spot to add a window, click
  a window to edit it, drag it to move (also to another day), drag its top / bottom edge to resize;
  everything snaps to 15 minutes. Edits are saved together (needs the guardian code); cancelling
  asks before discarding.
-->
<script lang="ts">
  import { i18n } from '#i18n';
  import { onMount, tick } from 'svelte';
  import { InvalidScheduleError, ScheduleInUseError } from '@/core/data/scheduleRepository';
  import { createSchedule, MINUTES_PER_DAY, WINDOW_MODES, windowBudgetMinutes, type Schedule, type ScheduleWindow, type WindowMode } from '@/core/policy/schedule';
  import { formatEndMinute, formatMinuteOfDay, uiLocale, uses24h } from '@/lib/timeFormat';
  import { DEFAULT_MINUTES, drawnWindow, MAX_NAME, movedWindow, newWindowAt, piecesFor, removeWindow, shareMarker, snap, SNAP_MINUTES, withWindow, type Piece } from '@/lib/scheduleEditing';
  import Button from '@/lib/ui/Button.svelte';
  import Dialog from '@/lib/ui/Dialog.svelte';
  import IconButton from '@/lib/ui/IconButton.svelte';
  import TextField from '@/lib/ui/TextField.svelte';
  import WindowDialog from '../dialogs/WindowDialog.svelte';
  import { dayName, modeLabel, weekDays } from '../schedules';
  import { ui, useModel } from '../ui.svelte';
  import type { BackgroundMessage } from '@/platform/browserHost';

  let { scheduleId }: { scheduleId: number | null } = $props();
  const model = useModel();
  const repo = model.services.schedules;

  const HOUR_HEIGHT = 44;
  const PX_PER_MINUTE = HOUR_HEIGHT / 60;
  const HANDLE = 8;
  /** Blocks smaller than this have no resize edges (they'd cover the whole block). */
  const HANDLE_MIN_BLOCK = 36;
  const days = weekDays();

  let draft = $state<Schedule | null>(null);
  let original = '';
  let name = $state('');
  let outsideMinutesText = $state(String(DEFAULT_MINUTES));
  let editing = $state<{ window: ScheduleWindow; isNew: boolean } | null>(null);
  let confirmCancel = $state(false);
  let confirmDelete = $state(false);
  let inUse = $state<string | null>(null);
  let saving = $state(false);
  let gridEl: HTMLDivElement | undefined = $state();

  // svelte-ignore state_referenced_locally
  const isNew = scheduleId === null;

  onMount(async () => {
    const s = scheduleId === null ? null : await repo.get(scheduleId);
    draft = s ?? createSchedule(0, '', { outside: 'FREE' });
    name = draft.name;
    outsideMinutesText = String(draft.outside === 'TIMER' ? draft.outsideMinutes : DEFAULT_MINUTES);
    original = JSON.stringify(draft);
    await tick();
    // Opens scrolled to the current time (a third from the top).
    const now = new Date();
    if (gridEl) gridEl.scrollTop = (now.getHours() * 60 + now.getMinutes()) * PX_PER_MINUTE - gridEl.clientHeight / 3;
  });

  const outsideMinutes = $derived(/^\d+$/.test(outsideMinutesText.trim()) && Number(outsideMinutesText) <= MINUTES_PER_DAY ? Number(outsideMinutesText) : null);
  const current = $derived(draft === null ? null : { ...draft, name: name.slice(0, MAX_NAME), outsideMinutes: draft.outside === 'TIMER' ? (outsideMinutes ?? 0) : 0 });
  const dirty = $derived(current !== null && JSON.stringify(current) !== original);
  const outsideValid = $derived(draft?.outside !== 'TIMER' || outsideMinutes !== null);

  function setOutside(mode: WindowMode) {
    if (draft) draft = { ...draft, outside: mode };
  }

  // ---- Leaving -------------------------------------------------------------------------------
  /**
   * Leaves the editor. Opened from the popup into its own tab: the tab closes – after saving or
   * deleting, Lares opens again (the background script closes the tab and opens the popup, or Lares
   * in a tab where the browser doesn't allow that). Otherwise back where it was opened from (list,
   * add screen, dialog).
   */
  async function done(reopen = true) {
    if (!ui.scheduleTabDirect) {
      ui.back({ name: 'schedules' });
      return;
    }
    const tab = await browser.tabs.getCurrent();
    if (tab?.id === undefined) return;
    if (reopen) {
      const message: BackgroundMessage = { type: 'reopenPopup', tabId: tab.id };
      await browser.runtime.sendMessage(message).catch(() => browser.tabs.remove(tab.id!));
    } else await browser.tabs.remove(tab.id);
  }

  function cancel() {
    if (dirty) confirmCancel = true;
    else void done(false);
  }

  async function save() {
    if (current === null) return;
    saving = true;
    try {
      await ui.guarded(async () => {
        try {
          if (isNew) await repo.create(current);
          else await repo.update(current);
          await done();
        } catch (e) {
          if (!(e instanceof InvalidScheduleError)) throw e;
          ui.snack(e.reason === 'BLANK_NAME' ? i18n.t('scheduleNameMissing') : e.reason === 'DUPLICATE_NAME' ? i18n.t('scheduleNameTaken') : i18n.t('scheduleOverlap'));
        }
      });
    } finally {
      saving = false;
    }
  }

  async function remove() {
    confirmDelete = false;
    if (scheduleId === null) return;
    const id = scheduleId;
    await ui.guarded(async () => {
      try {
        await repo.delete(id);
        await done();
      } catch (e) {
        if (!(e instanceof ScheduleInUseError)) throw e;
        inUse = e.usedBy.join(', ');
      }
    });
  }

  // ---- Grid ----------------------------------------------------------------------------------
  function addWindowNow() {
    if (!draft) return;
    const now = new Date();
    const today = ((now.getDay() + 6) % 7) + 1;
    for (let h = now.getHours(); h < 24; h++) {
      const w = newWindowAt(draft, today, h * 60);
      if (w) {
        editing = { window: w, isNew: true };
        return;
      }
    }
    ui.snack(i18n.t('scheduleOverlap'));
  }

  function clickEmpty(e: MouseEvent, day: number) {
    // The click that ends drawing a window by dragging (handled in [drawEnd]).
    if (suppressClick) {
      suppressClick = false;
      return;
    }
    if (!draft || e.target !== e.currentTarget) return;
    const y = e.offsetY;
    const w = newWindowAt(draft, day, snap(Math.floor(y / PX_PER_MINUTE), true));
    hover = null;
    if (w) editing = { window: w, isNew: true };
    else ui.snack(i18n.t('scheduleOverlap'));
  }

  /**
   * Preview of the window a click would create (same calculation as [clickEmpty]): shown below the
   * mouse pointer over an empty spot, hidden over a window, while dragging, or without room.
   */
  let hover = $state<{ day: number; window: ScheduleWindow } | null>(null);

  /** Drawing a new window: press on an empty spot and drag (calendar style). */
  let draw = $state<{ day: number; pressMinute: number; y0: number; moved: boolean } | null>(null);
  let suppressClick = false;

  const minuteAt = (e: PointerEvent) => (e.clientY - (e.currentTarget as HTMLElement).getBoundingClientRect().top) / PX_PER_MINUTE;

  function drawStart(e: PointerEvent, day: number) {
    if (!draft || e.button !== 0 || e.target !== e.currentTarget) return;
    e.preventDefault(); // no text selection while dragging
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    draw = { day, pressMinute: minuteAt(e), y0: e.clientY, moved: false };
  }

  function drawEnd() {
    const d = draw;
    draw = null;
    if (!d?.moved) return; // a plain click: clickEmpty adds the default window
    suppressClick = true;
    const w = hover?.window ?? null;
    hover = null;
    if (w) editing = { window: w, isNew: true };
    else ui.snack(i18n.t('scheduleOverlap'));
  }

  function hoverEmpty(e: PointerEvent, day: number) {
    if (draw && draft) {
      // While drawing: the preview follows the pointer.
      const moved = draw.moved || Math.abs(e.clientY - draw.y0) > 4;
      draw = { ...draw, moved };
      const w = moved ? drawnWindow(draft, draw.day, draw.pressMinute, minuteAt(e)) : newWindowAt(draft, draw.day, snap(Math.floor(draw.pressMinute), true));
      hover = w === null ? null : { day: draw.day, window: w };
      return;
    }
    if (!draft || e.pointerType !== 'mouse' || drag !== null || e.target !== e.currentTarget) {
      hover = null;
      return;
    }
    const w = newWindowAt(draft, day, snap(Math.floor(e.offsetY / PX_PER_MINUTE), true));
    hover = w === null ? null : { day, window: w };
  }

  /** A drag on a window piece: move it, or resize from its top / bottom edge. */
  let drag = $state<{ id: number; kind: 'move' | 'top' | 'bottom'; x0: number; y0: number; dx: number; dy: number; moved: boolean; piece: Piece; colWidth: number } | null>(null);

  function pointerDown(e: PointerEvent, piece: Piece) {
    if (e.button !== 0) return;
    const el = e.currentTarget as HTMLElement;
    const rect = el.getBoundingClientRect();
    const handles = rect.height >= HANDLE_MIN_BLOCK;
    const kind = handles && piece.isStart && e.clientY - rect.top < HANDLE ? 'top' : handles && piece.isEnd && rect.bottom - e.clientY < HANDLE ? 'bottom' : 'move';
    el.setPointerCapture(e.pointerId);
    drag = { id: piece.window.id, kind, x0: e.clientX, y0: e.clientY, dx: 0, dy: 0, moved: false, piece, colWidth: el.parentElement?.getBoundingClientRect().width ?? 0 };
  }

  function pointerMove(e: PointerEvent) {
    if (!drag) return;
    const dx = e.clientX - drag.x0;
    const dy = e.clientY - drag.y0;
    drag = { ...drag, dx, dy, moved: drag.moved || Math.abs(dx) > 4 || Math.abs(dy) > 4 };
  }

  function pointerUp() {
    const d = drag;
    drag = null;
    if (!d || !draft) return;
    const w = d.piece.window;
    if (!d.moved) {
      editing = { window: w, isNew: false };
      return;
    }
    let changed: ScheduleWindow | null = null;
    const delta = snap(d.dy / PX_PER_MINUTE);
    if (d.kind === 'move') {
      const dayShift = d.colWidth > 0 ? Math.round(d.dx / d.colWidth) : 0;
      changed = movedWindow(w, dayShift, d.dy / PX_PER_MINUTE);
      if (changed.day === w.day && changed.startMinute === w.startMinute) return;
    } else if (d.kind === 'top') {
      const start = w.startMinute + delta;
      const length = w.lengthMinutes - delta;
      if (delta !== 0 && start >= 0 && start < MINUTES_PER_DAY && length >= SNAP_MINUTES) changed = { ...w, startMinute: start, lengthMinutes: length };
    } else {
      const length = w.lengthMinutes + delta;
      if (delta !== 0 && length >= SNAP_MINUTES && length <= MINUTES_PER_DAY) changed = { ...w, lengthMinutes: length };
    }
    if (changed === null) return;
    const updated = withWindow(draft, changed);
    if (updated) draft = updated;
    else ui.snack(i18n.t('scheduleOverlap'));
  }

  /** Where a piece is drawn, following an ongoing drag. */
  function geometry(p: Piece): { top: number; height: number; x: number; lifted: boolean } {
    let top = p.fromMinute * PX_PER_MINUTE;
    let height = (p.toMinute - p.fromMinute) * PX_PER_MINUTE;
    let x = 0;
    const d = drag;
    if (d && d.moved && d.id === p.window.id) {
      // Snapped while dragging – 15-minute steps and whole day columns, the same steps the drop
      // uses (movedWindow / pointerUp) – so the block always shows where it will land.
      const dy = snap(d.dy / PX_PER_MINUTE) * PX_PER_MINUTE;
      const dx = d.colWidth > 0 ? Math.round(d.dx / d.colWidth) * d.colWidth : 0;
      if (d.kind === 'move') {
        top += dy;
        x = dx;
      } else if (d.kind === 'top' && p.isStart) {
        top += dy;
        height -= dy;
      } else if (d.kind === 'bottom' && p.isEnd) height += dy;
    }
    return { top, height: Math.max(height, SNAP_MINUTES * PX_PER_MINUTE), x, lifted: !!d?.moved && d.id === p.window.id };
  }

  function label(w: ScheduleWindow): string {
    if (!draft) return '';
    const base = w.mode === 'TIMER' ? i18n.t('scheduleMinutesShort', [windowBudgetMinutes(draft, w)]) : modeLabel(w.mode);
    return w.shareGroup === null ? base : `${base} · ${shareMarker(draft, w.shareGroup)}`;
  }

  const range = (w: ScheduleWindow) => `${formatMinuteOfDay(w.startMinute)}–${formatEndMinute(w.startMinute + w.lengthMinutes)}`;
  const describe = (w: ScheduleWindow) =>
    i18n.t('scheduleWindowDescription', [dayName(w.day, 'long'), formatMinuteOfDay(w.startMinute), formatEndMinute(w.startMinute + w.lengthMinutes), label(w)]);

  /** Axis label: "06" / "6 AM". */
  const hourLabel = (h: number) =>
    new Intl.DateTimeFormat(uiLocale(), uses24h() ? { hour: '2-digit', hourCycle: 'h23' } : { hour: 'numeric' }).format(new Date(2000, 0, 1, h));

  const now = $derived(new Date(model.now));
  const today = $derived(((now.getDay() + 6) % 7) + 1);
  const nowY = $derived((now.getHours() * 60 + now.getMinutes()) * PX_PER_MINUTE);
  const shade = $derived(draft === null || draft.outside === 'FREE' ? 'transparent' : `color-mix(in srgb, var(--mode-${draft.outside.toLowerCase()}) 35%, transparent)`);
</script>

<svelte:window onkeydown={(e) => e.key === 'Escape' && editing === null && !confirmCancel && !confirmDelete && cancel()} />

<header class="bar">
  <IconButton icon="close" label={i18n.t('cancel')} onclick={cancel} />
  <h1 class="title-l">{isNew ? i18n.t('scheduleNew') : i18n.t('scheduleEdit')}</h1>
  <IconButton icon="add" label={i18n.t('scheduleWindowAdd')} onclick={addWindowNow} />
  {#if !isNew}<IconButton icon="delete" label={i18n.t('scheduleDelete')} onclick={() => (confirmDelete = true)} />{/if}
  <Button disabled={draft === null || !outsideValid || saving} onclick={save}>{i18n.t('save')}</Button>
</header>

{#if draft}
  <div class="top">
    <TextField label={i18n.t('scheduleName')} bind:value={name} maxlength={MAX_NAME} />
    <div class="outside">
      <p class="title-s">{i18n.t('scheduleOutside')}</p>
      <div class="chips">
        {#each ['FREE', 'BLOCK', 'TIMER'] as const as m (m)}
          <button class:selected={draft.outside === m} aria-pressed={draft.outside === m} onclick={() => setOutside(m)}>{modeLabel(m)}</button>
        {/each}
        {#if draft.outside === 'TIMER'}
          <div class="minutes"><TextField label={i18n.t('limitMinutesLabel')} bind:value={outsideMinutesText} inputmode="numeric" error={outsideMinutes === null ? ' ' : null} /></div>
        {/if}
      </div>
    </div>
    <p class="body-s muted">{i18n.t('scheduleGridHint')}</p>
  </div>

  <div class="days">
    <span class="axis"></span>
    {#each days as d (d)}<span class="label-l" class:today={d === today}>{dayName(d)}</span>{/each}
  </div>
  <div class="grid" bind:this={gridEl}>
    <div class="axis" style:height="{HOUR_HEIGHT * 24}px">
      {#each Array.from({ length: 23 }, (_, i) => i + 1) as h (h)}<span style:top="{h * HOUR_HEIGHT}px">{hourLabel(h)}</span>{/each}
    </div>
    {#each days as d (d)}
      <div class="column" style:height="{HOUR_HEIGHT * 24}px" style:--shade={shade} role="presentation" onclick={(e) => clickEmpty(e, d)} onpointerdown={(e) => drawStart(e, d)} onpointermove={(e) => hoverEmpty(e, d)} onpointerup={drawEnd} onpointercancel={() => (draw = null)} onpointerleave={() => draw === null && (hover = null)}>
        {#each piecesFor(draft, d) as p (`${p.window.id}-${p.isStart}`)}
          {@const g = geometry(p)}
          <button
            class="window {p.window.mode.toLowerCase()}"
            class:lifted={g.lifted}
            class:no-top={!p.isStart}
            class:no-bottom={!p.isEnd}
            style:top="{g.top}px"
            style:height="{g.height}px"
            style:transform="translateX({g.x}px)"
            aria-label={describe(p.window)}
            onpointerdown={(e) => pointerDown(e, p)}
            onpointermove={pointerMove}
            onpointerup={pointerUp}
            onpointercancel={() => (drag = null)}
            onkeydown={(e) => (e.key === 'Enter' || e.key === ' ') && (editing = { window: p.window, isNew: false })}
          >
            <span class="w-label">{label(p.window)}</span>
            {#if g.height > 40 && p.isStart}<span class="w-time">{range(p.window)}</span>{/if}
          </button>
        {/each}
        {#if hover && hover.day === d && editing === null}
          {@const w = hover.window}
          <span
            class="ghost"
            style:top="{w.startMinute * PX_PER_MINUTE}px"
            style:height="{(Math.min(w.startMinute + w.lengthMinutes, MINUTES_PER_DAY) - w.startMinute) * PX_PER_MINUTE}px"
            aria-hidden="true">+ {range(w)}</span
          >
        {/if}
        {#if d === today}<span class="now" style:top="{nowY}px" aria-label={i18n.t('scheduleNow')}></span>{/if}
      </div>
    {/each}
  </div>
{/if}

{#if editing && draft}
  <WindowDialog
    schedule={draft}
    window={editing.window}
    isNew={editing.isNew}
    onapply={(s, skipped) => {
      draft = s;
      editing = null;
      if (skipped > 0) ui.snack(i18n.t('scheduleCopySkipped'));
    }}
    ondelete={() => {
      if (draft && editing) draft = removeWindow(draft, editing.window.id);
      editing = null;
    }}
    onclose={() => (editing = null)}
  />
{/if}

{#if confirmCancel}
  <Dialog title={i18n.t('scheduleDiscardTitle')} onclose={() => (confirmCancel = false)}>
    <p>{i18n.t('scheduleDiscardBody')}</p>
    {#snippet actions()}
      <Button variant="text" onclick={() => (confirmCancel = false)}>{i18n.t('scheduleKeepEditing')}</Button>
      <Button variant="danger" onclick={() => { confirmCancel = false; void done(false); }}>{i18n.t('scheduleDiscard')}</Button>
    {/snippet}
  </Dialog>
{/if}
{#if confirmDelete}
  <Dialog title={i18n.t('scheduleDelete')} icon="delete" onclose={() => (confirmDelete = false)}>
    <p>{i18n.t('scheduleDeleteBody')}</p>
    {#snippet actions()}
      <Button variant="text" onclick={() => (confirmDelete = false)}>{i18n.t('cancel')}</Button>
      <Button variant="danger" onclick={remove}>{i18n.t('scheduleDelete')}</Button>
    {/snippet}
  </Dialog>
{/if}
{#if inUse !== null}
  <Dialog title={i18n.t('scheduleInUseTitle')} onclose={() => (inUse = null)}>
    <p>{i18n.t('scheduleInUseBody', [inUse])}</p>
    {#snippet actions()}<Button onclick={() => (inUse = null)}>{i18n.t('close')}</Button>{/snippet}
  </Dialog>
{/if}

<style>
  /* Android: block = errorContainer, timer = tertiaryContainer, free = secondaryContainer. */
  :global(:root) {
    --mode-block: var(--error-container); --on-mode-block: var(--on-error-container);
    --mode-timer: var(--tertiary-container); --on-mode-timer: var(--on-tertiary-container);
    --mode-free: var(--secondary-container); --on-mode-free: var(--on-secondary-container);
  }
  .bar { display: flex; align-items: center; gap: 4px; padding: 8px 12px 8px 4px; position: sticky; top: 0; background: var(--surface); z-index: 3; }
  .bar h1 { flex: 1; padding-left: 4px; }
  .top { display: flex; flex-direction: column; gap: 10px; padding: 0 16px 8px; }
  .outside { display: flex; flex-direction: column; gap: 6px; }
  .chips { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; }
  .chips button {
    height: 32px; padding: 0 14px; border-radius: var(--radius-s); border: 1px solid var(--outline);
    background: transparent; color: var(--on-surface-variant); cursor: pointer; font-weight: 500;
  }
  .chips .selected { background: var(--secondary-container); color: var(--on-secondary-container); border-color: transparent; }
  .minutes { width: 160px; }
  .days { display: flex; border-bottom: 1px solid var(--outline-variant); padding: 6px 0 4px; position: sticky; top: 56px; background: var(--surface); z-index: 2; }
  .days span:not(.axis) { flex: 1; text-align: center; white-space: nowrap; overflow: hidden; }
  .days .today { color: var(--primary); }
  .axis { width: 48px; flex: none; position: relative; }
  .grid { user-select: none; -webkit-user-select: none; display: flex; height: calc(100vh - 290px); min-height: 320px; overflow-y: auto; position: relative; }
  .axis span { position: absolute; right: 6px; transform: translateY(-7px); font-size: 11px; color: var(--on-surface-variant); }
  .column {
    flex: 1; position: relative; border-left: 1px solid var(--outline-variant); cursor: copy;
    background:
      repeating-linear-gradient(to bottom, transparent 0, transparent 43px, var(--outline-variant) 43px, var(--outline-variant) 44px),
      var(--shade);
  }
  .window {
    position: absolute; left: 1px; right: 1px; border-radius: 4px; padding: 2px 3px; text-align: left;
    display: flex; flex-direction: column; overflow: hidden; cursor: grab; touch-action: none; font: inherit;
    border: 1px solid color-mix(in srgb, currentColor 50%, transparent);
  }
  .window.block { background: var(--mode-block); color: var(--on-mode-block); }
  .window.timer { background: var(--mode-timer); color: var(--on-mode-timer); }
  .window.free { background: var(--mode-free); color: var(--on-mode-free); }
  .window.no-top { border-top-left-radius: 0; border-top-right-radius: 0; }
  .window.no-bottom { border-bottom-left-radius: 0; border-bottom-right-radius: 0; }
  .window.lifted { transition: top .08s ease-out, height .08s ease-out, transform .08s ease-out; z-index: 1; box-shadow: 0 3px 10px rgb(0 0 0 / .3); cursor: grabbing; opacity: .9; }
  .w-label { font-size: 11px; font-weight: 600; line-height: 1.25; }
  .w-time { font-size: 11px; line-height: 1.25; }
  /* Where a click would put the new window (a "full block" window, like newWindowAt creates). */
  .ghost {
    position: absolute; left: 1px; right: 1px; border-radius: 4px; padding: 2px 3px; pointer-events: none;
    border: 2px dashed var(--on-mode-block); background: color-mix(in srgb, var(--mode-block) 55%, transparent);
    color: var(--on-mode-block); font-size: 11px; font-weight: 600; line-height: 1.25; overflow: hidden; white-space: nowrap;
  }
  .now { position: absolute; left: 0; right: 0; height: 2px; background: var(--primary); z-index: 1; pointer-events: none; }
  .now::before { content: ''; position: absolute; left: -4px; top: -3px; width: 8px; height: 8px; border-radius: 50%; background: var(--primary); }
</style>
