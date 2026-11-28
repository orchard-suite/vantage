import { describe, expect, test } from 'bun:test';
import type { BundleView } from './bundle.ts';
import type { Rect } from './camera.ts';
import { currentSlide, reframeSlide, slideNotes, stepSlide, type DeckCamera } from './deck.ts';

const deck = {
  id: 'review', title: 'Review', kind: 'deck', svg: '', width: 1920, height: 3368, boxes: [], edges: [],
  metrics: { score: 100, crossings: 0, notes: [] },
  deck: { slideHeight: 1080, slides: [{ id: 'a', title: 'A', top: 0 }, { id: 'b', title: 'B', top: 1144, notes: 'Say B.' }, { id: 'c', title: 'C', top: 2288 }] },
} as unknown as BundleView;

function camera(at: Rect): DeckCamera & { shown: Rect[] } {
  const shown: Rect[] = [];
  return {
    shown,
    get region() {
      return shown.at(-1) ?? at;
    },
    showRegion: (r) => void shown.push(r),
  };
}

describe('a deck on the stage', () => {
  test('the slide shown is the one under the camera centre', () => {
    expect(currentSlide(deck, camera({ x: 0, y: 1144, w: 1920, h: 1080 }))).toBe(1);
    expect(slideNotes(deck, camera({ x: 0, y: 1144, w: 1920, h: 1080 }))).toBe('Say B.');
  });

  test('a step frames the next slide whole, and stops at either end', () => {
    const cam = camera({ x: 0, y: 0, w: 1920, h: 1080 });
    expect(stepSlide(deck, cam, 1)).toBe(true);
    expect(cam.shown.at(-1)).toEqual({ x: 0, y: 1144, w: 1920, h: 1080 });
    expect(stepSlide(deck, cam, 1)).toBe(true);
    expect(stepSlide(deck, cam, 1)).toBe(false);
    expect(stepSlide(deck, camera({ x: 0, y: 0, w: 1920, h: 1080 }), -1)).toBe(false);
  });

  test('a view that is not a deck is left to the rest of the stage', () => {
    expect(reframeSlide({ ...deck, kind: 'relation', deck: undefined } as unknown as BundleView, camera({ x: 0, y: 0, w: 1, h: 1 }))).toBe(false);
  });
});
