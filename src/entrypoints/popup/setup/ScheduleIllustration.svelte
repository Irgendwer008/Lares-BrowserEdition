<!-- SPDX-License-Identifier: GPL-3.0-or-later -->
<!-- A mini week of an example schedule (Android: ScheduleIllustration): blocked during school hours, a timer in the evening, free on Saturday. -->
<script lang="ts">
  import { i18n } from '#i18n';
  import { uiLocale } from '@/lib/timeFormat';

  type Mode = 'BLOCK' | 'TIMER' | 'FREE';
  /** ISO weekdays (1 = Monday) in the order of the locale's week. */
  function weekDays(locale: string): number[] {
    let first = 1;
    try {
      const info = (new Intl.Locale(locale) as Intl.Locale & { getWeekInfo?: () => { firstDay: number }; weekInfo?: { firstDay: number } });
      first = info.getWeekInfo?.().firstDay ?? info.weekInfo?.firstDay ?? 1;
    } catch {
      // Monday
    }
    return Array.from({ length: 7 }, (_, i) => ((first - 1 + i) % 7) + 1);
  }
  const days = weekDays(uiLocale());
  // 2024-01-01 was a Monday.
  const narrow = (day: number) => new Intl.DateTimeFormat(uiLocale(), { weekday: 'narrow' }).format(new Date(2024, 0, day));
  const windowsOf = (day: number): [number, number, Mode][] =>
    day === 6 ? [[14, 18, 'FREE']] : day === 7 ? [[15, 17, 'TIMER']] : [[8, 14, 'BLOCK'], [17, 19, 'TIMER']];
</script>

<div class="illustration" role="img" aria-label={i18n.t('tutorialSchedulesExample')}>
  <div class="week">
    {#each days as day (day)}
      <div class="day">
        {#each windowsOf(day) as [from, to, mode] (from)}
          <!-- Shows 06:00–22:00. -->
          <span class="window {mode.toLowerCase()}" style:top="{((from - 6) / 16) * 100}%" style:height="{((to - from) / 16) * 100}%"></span>
        {/each}
      </div>
    {/each}
  </div>
  <div class="labels">{#each days as day (day)}<span>{narrow(day)}</span>{/each}</div>
  <div class="legend">
    <span><i class="block"></i>{i18n.t('scheduleModeBlock')}</span>
    <span><i class="timer"></i>{i18n.t('scheduleModeTimer')}</span>
    <span><i class="free"></i>{i18n.t('scheduleModeFree')}</span>
  </div>
</div>

<style>
  .illustration { display: flex; flex-direction: column; gap: 6px; }
  .week { display: flex; gap: 4px; height: 120px; }
  .day { flex: 1; position: relative; border-radius: 4px; background: var(--surface-variant); }
  .window { position: absolute; left: 2px; right: 2px; border-radius: 3px; }
  .labels { display: flex; gap: 4px; }
  .labels span { flex: 1; text-align: center; font-size: 11px; font-weight: 500; color: var(--on-surface-variant); }
  .legend { display: flex; gap: 12px; font-size: 11px; font-weight: 500; color: var(--on-surface-variant); }
  .legend span { display: flex; align-items: center; gap: 4px; }
  .legend i { width: 10px; height: 10px; border-radius: 50%; display: inline-block; }
  /* Android: block = errorContainer, timer = tertiaryContainer, free = secondaryContainer. */
  .block { background: var(--error-container); }
  .timer { background: var(--tertiary-container); }
  .free { background: var(--secondary-container); }
</style>
