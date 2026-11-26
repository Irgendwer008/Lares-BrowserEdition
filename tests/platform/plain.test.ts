// SPDX-License-Identifier: GPL-3.0-or-later
import { expect, test } from 'vitest';
import { plain } from '@/platform/storage';

test('proxies (like Svelte state) become plain, cloneable data', () => {
  const schedule = { id: 1, name: 'School days', windows: [{ id: 1, day: 1, startMinute: 480, lengthMinutes: 60, mode: 'BLOCK', minutes: 0, shareGroup: null }] };
  const proxied = new Proxy(schedule, {});
  proxied.windows = new Proxy(schedule.windows, {}) as typeof schedule.windows;
  expect(() => structuredClone(proxied)).toThrow(); // what Firefox's storage does
  const copy = plain(proxied);
  expect(() => structuredClone(copy)).not.toThrow();
  expect(copy).toEqual(schedule);
});
