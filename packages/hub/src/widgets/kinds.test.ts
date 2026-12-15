/** The widget registry's catalog (VAN-5058): every kind, the sizes it offers, what each shows, and its size on Today. */
import { describe, expect, test } from 'bun:test';
import { QUEUE } from './read.ts';
import { isTodayKind, spanOf, TODAY_KINDS, WIDGET_KINDS, WIDGET_SIZES, WIDGETS, sizeOf } from './kinds.ts';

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
      item: ['s', 'm'],
      program: ['s', 'm'],
      orrery: ['m', 'l'],
      action: ['s', 'm'],
      actions: ['m', 'l'],
    });
    for (const k of WIDGET_KINDS) {
      const w = WIDGETS[k];
      expect(w.sizes.map((s) => WIDGET_SIZES.indexOf(s))).toEqual([...w.sizes.map((s) => WIDGET_SIZES.indexOf(s))].sort());
      // Customize says what each size shows and how many columns it spans.
      for (const s of w.sizes) expect(w.shows[s]?.length).toBeGreaterThan(0);
      for (const s of w.sizes) expect(w.spans[s]).toBeGreaterThan(0);
    }
  });

  test("Today shows its own shelf of kinds, each at a size it offers; the rest only a dashboard holds", () => {
    for (const k of TODAY_KINDS) expect(WIDGETS[k].sizes).toContain(WIDGETS[k].today!);
    expect(WIDGET_KINDS.filter((k) => WIDGETS[k].ref)).toEqual(['item', 'program', 'orrery', 'action']);
    for (const k of WIDGET_KINDS) expect(isTodayKind(k)).toBe(WIDGETS[k].shelf === 'today');
    expect(WIDGET_KINDS.filter((k) => !isTodayKind(k))).toEqual(['item', 'program', 'orrery', 'action', 'actions']);
    expect(spanOf('orrery', 'l')).toBe(4);
    expect(spanOf('item', 'l')).toBe(1);
  });

  test('a size a kind does not offer falls back to its own on Today', () => {
    expect(sizeOf('sprout', 'l')).toBe('m');
    expect(sizeOf('goals', 'l')).toBe('m');
    expect(sizeOf('day', 's')).toBe('s');
    expect(sizeOf('agents', undefined)).toBe(WIDGETS.agents.today!);
  });

  test('the asks read more of the queue at their large size', () => {
    expect(QUEUE.l).toBeGreaterThan(QUEUE[WIDGETS.asks.sizes[0]!]);
  });
});
