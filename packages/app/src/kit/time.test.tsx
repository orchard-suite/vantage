import { withDom } from '../testing/dom.ts';
import { describe, expect, test } from 'bun:test';
import { defaultPrefs } from '../../../hub/src/prefs/model.ts';
import { drawIn, testFrame } from '../testing/frame.tsx';
import { Time } from './time.tsx';

withDom();

const reading = (prefs: Partial<ReturnType<typeof defaultPrefs>>, zone = 'UTC') => testFrame({ zone, shell: { ...testFrame().shell, prefs: { ...defaultPrefs(), ...prefs } } });

describe('a time on a page', () => {
  test("keeps the page's own words while the reader reads relative times, with the instant on hover", () => {
    const t = drawIn(<Time at="2026-11-28T20:05:00Z">3h ago</Time>, reading({})).container.querySelector('time')!;
    expect([t.textContent, t.getAttribute('datetime'), t.getAttribute('title')?.endsWith('8:05 PM UTC')]).toEqual(['3h ago', '2026-11-28T20:05:00Z', true]);
  });

  test('reads in the form, the clock, and the zone the reader picked', () => {
    const t = drawIn(<Time at="2026-11-28T20:05:00Z">3h ago</Time>, reading({ 'dates.form': 'year', 'dates.clock': '24', 'time.zone': 'America/Chicago' })).container.querySelector('time')!;
    expect(t.textContent).toBe('2026-11-28 14:05');
  });

  test('a calendar day keeps the day it names, and carries no clock', () => {
    const t = drawIn(<Time at="2026-11-28">Nov 28</Time>, reading({ 'dates.form': 'day', 'time.zone': 'Pacific/Auckland' })).container.querySelector('time')!;
    expect([t.textContent, t.hasAttribute('title')]).toEqual(['28 Nov 2026', false]);
  });
});
