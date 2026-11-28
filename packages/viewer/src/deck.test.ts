import { describe, expect, test } from 'bun:test';
import type { BundleView } from './bundle.ts';
import { slideAt, slideBox } from './deck.ts';

const deck = {
  id: 'review', title: 'Review', kind: 'deck', svg: '', width: 1920, height: 3368, boxes: [], edges: [],
  metrics: { score: 100, crossings: 0, notes: [] },
  deck: { slideHeight: 1080, slides: [{ id: 'a', title: 'A', top: 0 }, { id: 'b', title: 'B', top: 1144, notes: 'Say B.' }, { id: 'c', title: 'C', top: 2288 }] },
} as unknown as BundleView;

describe('the slide view', () => {
  test('each frame shows one slide of the stacked picture, whole', () => {
    expect(slideBox(deck, 0)).toBe('0 0 1920 1080');
    expect(slideBox(deck, 1)).toBe('0 1144 1920 1080');
  });

  test('a route names a slide by its id or its number from 1, and nothing past the deck', () => {
    expect(slideAt(deck, 'b')).toBe(1);
    expect(slideAt(deck, '3')).toBe(2);
    expect(slideAt(deck, '4')).toBeUndefined();
    expect(slideAt(deck, 'zz')).toBeUndefined();
  });
});
