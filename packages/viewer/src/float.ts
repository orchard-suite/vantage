/** Controls that stand on the stage over what they act on: a bar of buttons, a form, a word or two. They follow the thing as the camera moves, and keep inside the room the details leave. */
import { h } from './dom.ts';

/** The space between a thing and the controls over it, and the least room they keep to the stage's edge. */
export const GAP = 8;

export interface Room {
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
  /** What stands at the stage's left edge covers this much of it. */
  readonly edge?: number;
}

/** The stage left to the controls: what the details beside the picture do not cover. */
export function roomOf(stage: HTMLElement): Room {
  const area = stage.getBoundingClientRect();
  const panel = stage.querySelector('.v-panel.show')?.getBoundingClientRect();
  const beside = panel && panel.left - area.left > area.width / 3 ? panel.left - area.left : area.width;
  return { left: area.left, top: area.top, width: beside, height: area.height };
}

const centred = (el: HTMLElement, r: DOMRect, room: Room): number => Math.max((room.edge ?? 0) + GAP, Math.min(r.left + r.width / 2 - room.left - el.offsetWidth / 2, room.width - el.offsetWidth - GAP));

/** Stands a control over a thing. With no room over it: beside it, or inside the top of one too wide to sit beside. */
export function floatOver(el: HTMLElement, at: DOMRect | undefined, room: Room): void {
  el.hidden = !at || !el.childElementCount;
  if (!at || el.hidden) return;
  let left = centred(el, at, room);
  let top = at.top - room.top - el.offsetHeight - GAP;
  if (top < GAP) {
    const right = at.right - room.left + GAP;
    top = Math.max(GAP, at.top - room.top + GAP);
    if (right + el.offsetWidth + GAP <= room.width) left = right;
  }
  Object.assign(el.style, { left: `${left}px`, top: `${top}px` });
}

/** Stands a form on the middle of a thing, whole inside the room. */
export function floatOn(el: HTMLElement, at: DOMRect, room: Room): void {
  const top = Math.max(GAP, Math.min(at.top + at.height / 2 - room.top - el.offsetHeight / 2, room.height - el.offsetHeight - GAP));
  Object.assign(el.style, { left: `${centred(el, at, room)}px`, top: `${top}px` });
}

/** Keeps a press on a control from reaching the picture under it. */
export function keepPresses(el: HTMLElement): void {
  for (const t of ['click', 'pointerdown', 'dblclick']) el.addEventListener(t, (e) => e.stopPropagation());
}

/** A small form on the stage: Enter does it, Escape leaves it. */
export function stageForm(parts: readonly HTMLElement[], done: () => void, leave: () => void): HTMLFormElement {
  const el = h('form', 'v-hands-form');
  el.append(...parts);
  el.addEventListener('submit', (e) => (e.preventDefault(), done()));
  el.addEventListener('keydown', (e) => {
    e.stopPropagation();
    if (e.key === 'Escape') leave();
  });
  keepPresses(el);
  return el;
}
