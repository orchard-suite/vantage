/**
 * A deck on the stage (VAN-3033): its slides stacked top to bottom as one
 * picture. Present mode and the arrow keys move a slide at a time, each
 * framed whole. The slide shown is the one the camera's centre is on, so a
 * reader who scrolls is never out of step.
 */
import type { BundleView } from './bundle.ts';
import type { Rect } from './camera.ts';

export interface DeckCamera {
  readonly region: Rect;
  showRegion(r: Rect): void;
}

function slideRect(view: BundleView, i: number): Rect | undefined {
  const s = view.deck?.slides[i];
  return s ? { x: 0, y: s.top, w: view.width, h: view.deck!.slideHeight } : undefined;
}

/** The slide the camera is on. */
export function currentSlide(view: BundleView, cam: DeckCamera): number {
  const slides = view.deck?.slides ?? [];
  const mid = cam.region.y + cam.region.h / 2;
  let at = 0;
  slides.forEach((s, i) => {
    if (s.top <= mid) at = i;
  });
  return at;
}

/** Frames the next or the previous slide whole; false at either end, so present mode moves on to the next view. */
export function stepSlide(view: BundleView, cam: DeckCamera, d: 1 | -1): boolean {
  const r = slideRect(view, currentSlide(view, cam) + d);
  if (!r) return false;
  cam.showRegion(r);
  return true;
}

/** Frames the slide the camera is on again, after the stage changed size; false when the view is not a deck. */
export function reframeSlide(view: BundleView | undefined, cam: DeckCamera): boolean {
  const r = view ? slideRect(view, currentSlide(view, cam)) : undefined;
  if (r) cam.showRegion(r);
  return r !== undefined;
}

/** The speaker's notes of the slide the camera is on, shown in the view card's notes. */
export function slideNotes(view: BundleView, cam: DeckCamera): string | undefined {
  return view.deck?.slides[currentSlide(view, cam)]?.notes;
}
