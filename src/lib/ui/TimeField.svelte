<!-- SPDX-License-Identifier: GPL-3.0-or-later -->
<!--
  Time of day as two small number fields (hour, minute) in the browser language's format: 24-hour
  clock where that's usual (de, fr, en-GB …), otherwise 12-hour with an AM / PM choice. The native
  <input type="time"> can't be used because it follows the operating system instead.
  Only digits; hours 0–23 (1–12 with AM / PM), minutes 0–59. A change is reported when the field
  is left or Enter is pressed (not on every keystroke – "23" must not set 2:00 first); an invalid
  entry is shown red and reset to `value` when leaving. ↑ / ↓ change the number.
-->
<script lang="ts">
  import { dayPeriods, uses24h } from '@/lib/timeFormat';

  /**
   * `endOfDay`: an end time – with a 24-hour clock "24:00" (value 1440, until midnight) is allowed
   * too, only with 00 minutes. A 12-hour clock writes midnight as 12:00 AM (value 0).
   */
  let {
    value,
    label,
    endOfDay = false,
    onchange,
  }: { value: number; label: string; endOfDay?: boolean; onchange: (minuteOfDay: number) => void } = $props();

  const h24 = uses24h();
  const periods = dayPeriods();
  const pad = (n: number) => String(n).padStart(2, '0');

  const hourOf = (v: number) => Math.floor(v / 60);
  const shownHour = (v: number) => (h24 ? pad(hourOf(v)) : String(hourOf(v) % 12 === 0 ? 12 : hourOf(v) % 12));

  // svelte-ignore state_referenced_locally
  let hourText = $state(shownHour(value));
  // svelte-ignore state_referenced_locally
  let minuteText = $state(pad(value % 60));
  // svelte-ignore state_referenced_locally
  let pm = $state(hourOf(value) >= 12);

  let hourEl: HTMLInputElement | undefined = $state();
  let minuteEl: HTMLInputElement | undefined = $state();

  // Follow `value` when it changes from outside (or a change wasn't applied) – but never overwrite
  // the field being typed in: applying the hour (on leaving it) changes `value` while the minute
  // is already being entered.
  $effect(() => {
    const v = value;
    const active = document.activeElement;
    if (active !== hourEl) hourText = shownHour(v);
    if (active !== minuteEl) minuteText = pad(v % 60);
    pm = hourOf(v) >= 12;
  });

  const number = (t: string) => (/^\d{1,2}$/.test(t) ? Number(t) : null);
  const hour = $derived(number(hourText));
  const minute = $derived(number(minuteText));
  const allows24 = $derived(h24 && endOfDay);
  const hourValid = $derived(hour !== null && (h24 ? hour <= 23 || (allows24 && hour === 24) : hour >= 1 && hour <= 12));
  // 24:00 is the end of the day – no minutes after it.
  const minuteValid = $derived(minute !== null && minute <= 59 && !(h24 && hour === 24 && minute !== 0));

  /** The entered time as minutes after midnight, or null while it isn't valid. */
  function entered(): number | null {
    if (!hourValid || !minuteValid) return null;
    const h = h24 ? hour! : (hour! % 12) + (pm ? 12 : 0);
    return h * 60 + minute!;
  }

  function commit() {
    const m = entered();
    if (m === null) {
      // Back to the last valid time.
      hourText = shownHour(value);
      minuteText = pad(value % 60);
      pm = hourOf(value) >= 12;
      return;
    }
    minuteText = pad(minute!);
    if (h24) hourText = pad(hour!);
    if (m !== value) onchange(m);
  }

  const digits = (t: string) => t.replace(/\D/g, '').slice(0, 2);

  function step(e: KeyboardEvent, field: 'hour' | 'minute') {
    if (e.key === 'Enter') {
      commit();
      return;
    }
    if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
    e.preventDefault();
    const d = e.key === 'ArrowUp' ? 1 : -1;
    if (field === 'minute') minuteText = pad((((minute ?? 0) + d) % 60 + 60) % 60);
    else if (h24) {
      const hours = allows24 ? 25 : 24;
      hourText = pad((((hour ?? 0) + d) % hours + hours) % hours);
    }
    else hourText = String(((((hour ?? 12) - 1 + d) % 12) + 12) % 12 + 1);
  }
</script>

{#snippet period()}
  <select aria-label={label} bind:value={pm} onchange={commit}>
    <option value={false}>{periods.am}</option>
    <option value={true}>{periods.pm}</option>
  </select>
{/snippet}

<div class="time" role="group" aria-label={label}>
  {#if !h24 && periods.first}{@render period()}{/if}
  <input
    bind:this={hourEl}
    class:invalid={!hourValid}
    aria-label={label}
    aria-invalid={!hourValid}
    inputmode="numeric"
    autocomplete="off"
    maxlength="2"
    value={hourText}
    oninput={(e) => (hourText = e.currentTarget.value = digits(e.currentTarget.value))}
    onchange={commit}
    onkeydown={(e) => step(e, 'hour')}
    onfocus={(e) => e.currentTarget.select()}
  />
  <span aria-hidden="true">:</span>
  <input
    bind:this={minuteEl}
    class:invalid={!minuteValid}
    aria-label={label}
    aria-invalid={!minuteValid}
    inputmode="numeric"
    autocomplete="off"
    maxlength="2"
    value={minuteText}
    oninput={(e) => (minuteText = e.currentTarget.value = digits(e.currentTarget.value))}
    onchange={commit}
    onkeydown={(e) => step(e, 'minute')}
    onfocus={(e) => e.currentTarget.select()}
  />
  {#if !h24 && !periods.first}{@render period()}{/if}
</div>

<style>
  .time { display: inline-flex; align-items: center; gap: 2px; flex: none; }
  input, select {
    height: 36px; border: 1px solid var(--outline); border-radius: 4px; background: transparent;
    color: var(--on-surface); font-variant-numeric: tabular-nums;
  }
  input { width: 2.6em; text-align: center; padding: 0; font-size: 15px; }
  input:focus { outline: 2px solid var(--primary); outline-offset: -1px; }
  input.invalid { border-color: var(--error); color: var(--error); }
  select { padding: 0 4px; cursor: pointer; }
  select option { background: var(--surface-container-high); }
  span { color: var(--on-surface-variant); }
</style>
