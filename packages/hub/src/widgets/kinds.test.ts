/** The widget registry's catalog (VAN-5058): every kind, the sizes it offers, what each shows, and its size on Today. */
import { describe, expect, test } from 'bun:test';
import { QUEUE } from './read.ts';
import { WIDGET_KINDS, WIDGET_SIZES, WIDGETS, sizeOf } from './kinds.ts';

describe('the widget catalog', () => {
  test('a size a kind does not offer falls back to its own on Today', () => {
    expect(sizeOf('sprout', 'l')).toBe('m');
    expect(sizeOf('goals', 'l')).toBe('m');
    expect(sizeOf('day', 's')).toBe('s');
    expect(sizeOf('agents', undefined)).toBe(WIDGETS.agents.today);
  });

});
