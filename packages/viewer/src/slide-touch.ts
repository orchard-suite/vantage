/**
 * Fingers on a slide (VAN-3033). Two zoom it and carry it along; one moves
 * a zoomed slide about, and turns a whole one with a sideways swipe. A touch
 * that ever had a second finger, or began on a zoomed slide, turns nothing,
 * so looking closely never loses the slide.
 */

/** How far a finger moves sideways before a swipe turns the slide. */
const SWIPE = 40;

interface Point {
  readonly x: number;
  readonly y: number;
}

export interface TouchedSlide {
  zoomed(): boolean;
  /** Zooms by `by` and carries what was at `from` to `to`, in the window's pixels. */
  move(by: number, from: Point, to: Point): void;
  turn(d: 1 | -1): void;
}

export function touchSlide(stage: HTMLElement, slide: TouchedSlide): void {
  const fingers = new Map<number, Point>();
  /** Where a touch that may still turn the slide began. */
  let swipe: Point | undefined;

  /** The middle of the first two fingers, or the only one, and how far apart they are. */
  const hold = (): { readonly at: Point; readonly apart: number } | undefined => {
    const [a, b] = [...fingers.values()];
    if (!a || !b) return a && { at: a, apart: 0 };
    return { at: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, apart: Math.hypot(a.x - b.x, a.y - b.y) };
  };

  stage.addEventListener('pointerdown', (e) => {
    if (e.pointerType !== 'touch') return;
    // The first finger of a touch: one left from before lifted where the stage never heard.
    if (e.isPrimary) fingers.clear();
    fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    swipe = fingers.size === 1 && !slide.zoomed() ? { x: e.clientX, y: e.clientY } : undefined;
  });
  stage.addEventListener('pointermove', (e) => {
    if (!fingers.has(e.pointerId)) return;
    const was = hold()!;
    fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const now = hold()!;
    if (fingers.size > 1 || slide.zoomed()) slide.move(was.apart && now.apart ? now.apart / was.apart : 1, was.at, now.at);
  });
  stage.addEventListener('pointerup', (e) => {
    if (!fingers.delete(e.pointerId) || !swipe) return;
    const dx = e.clientX - swipe.x, dy = e.clientY - swipe.y;
    swipe = undefined;
    if (Math.abs(dx) > SWIPE && Math.abs(dx) > Math.abs(dy)) slide.turn(dx < 0 ? 1 : -1);
  });
  stage.addEventListener('pointercancel', (e) => {
    if (fingers.delete(e.pointerId)) swipe = undefined;
  });
}
