/** The widget registry's catalog (VAN-5058): every kind, the sizes it offers, what each shows, and its size on Today. */
import { describe, expect, test } from 'bun:test';
import { QUEUE } from './read.ts';
import { WIDGET_KINDS, WIDGET_SIZES, WIDGETS, sizeOf } from './kinds.ts';

describe('the widget catalog', () => {
  test('lists every kind with its sizes, smallest first', () => {
    expect(Object.fromEntries(WIDGET_KINDS.map((k) => [k, WIDGETS[k].sizes]))).toEqual({
      day: ['s', 'l'],
      asks: ['m', 'l'],
      sprout: ['m'],
      agents: ['s', 'm'],
      goals: ['s', 'm'],
      upkeep: ['s', 'm'],
      shipped: ['s', 'm'],
      programs: ['s', 'm'],
    });
    for (const k of WIDGET_KINDS) {
      const w = WIDGETS[k];
      expect(w.sizes.map((s) => WIDGET_SIZES.indexOf(s))).toEqual([...w.sizes.map((s) => WIDGET_SIZES.indexOf(s))].sort());
      // Customize says what each size shows, and Today's own size is one the kind offers.
      for (const s of w.sizes) expect(w.shows[s]?.length).toBeGreaterThan(0);
      expect(w.sizes).toContain(w.today);
    }
  });

  test('a size a kind does not offer falls back to its own on Today', () => {
    expect(sizeOf('sprout', 'l')).toBe('m');
    expect(sizeOf('goals', 'l')).toBe('m');
    expect(sizeOf('day', 's')).toBe('s');
    expect(sizeOf('agents', undefined)).toBe(WIDGETS.agents.today);
  });

  test('the asks read more of the queue at their large size', () => {
    expect(QUEUE.l).toBeGreaterThan(QUEUE[WIDGETS.asks.sizes[0]!]);
  });
});
