/** A slide under fingers: a pinch zooms and never turns the slide, and a zoomed slide moves inside its edges. */
import { expect, test } from 'bun:test';
import { moveLook, placeOf, wholeSlide, type Look } from './slide-look.ts';
import { touchSlide } from './slide-touch.ts';
import { withDom } from './test-dom.ts';

withDom();

const SLIDE = { w: 1600, h: 900 }, ROOM = { w: 400, h: 600 };

function touched() {
  const stage = document.createElement('div');
  const turns: number[] = [];
  let look: Look = wholeSlide(SLIDE);
  touchSlide(stage, { zoomed: () => look.zoom > 1, move: (by, from, to) => (look = moveLook(look, SLIDE, ROOM, by, from, to)), turn: (d) => turns.push(d) });
  const send = (type: string, pointerId: number, clientX: number, clientY: number): void => void stage.dispatchEvent(new PointerEvent(type, { pointerType: 'touch', pointerId, isPrimary: pointerId === 1, clientX, clientY }));
  return { turns, send, look: () => look, place: () => placeOf(look, SLIDE, ROOM) };
}

test('a pinch zooms the slide in place of turning it, and a swipe turns only a whole slide', () => {
  const t = touched();
  t.send('pointerdown', 1, 150, 300);
  t.send('pointerdown', 2, 250, 300);
  t.send('pointermove', 1, 50, 300);
  t.send('pointermove', 2, 350, 300);
  // Fingers lift one at a time, either one first, far from where the other landed.
  t.send('pointerup', 2, 350, 300);
  t.send('pointerup', 1, 50, 300);
  expect(t.turns).toEqual([]);
  expect(t.look().zoom).toBeCloseTo(3);
  // One finger moves the zoomed slide, and stops at its edge.
  t.send('pointerdown', 1, 50, 300);
  t.send('pointermove', 1, 2000, 300);
  t.send('pointerup', 1, 2000, 300);
  expect(t.turns).toEqual([]);
  expect(t.place().x).toBeCloseTo(0);
  // Pinched back past whole it is whole, and the finger that stays down still turns nothing.
  t.send('pointerdown', 1, 50, 300);
  t.send('pointerdown', 2, 350, 300);
  t.send('pointermove', 2, 80, 300);
  t.send('pointerup', 2, 80, 300);
  t.send('pointermove', 1, 300, 300);
  t.send('pointerup', 1, 300, 300);
  expect(t.look()).toEqual(wholeSlide(SLIDE));
  expect(t.turns).toEqual([]);
  t.send('pointerdown', 1, 300, 300);
  t.send('pointermove', 1, 200, 305);
  t.send('pointerup', 1, 200, 305);
  expect(t.turns).toEqual([1]);
});
