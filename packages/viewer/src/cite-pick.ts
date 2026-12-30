/**
 * Pointing at a slide in comment mode (VAN-5068 point 3). The part under
 * the pointer is outlined and named; a click picks it; a drag draws an
 * outline and takes every part it covers; Shift adds or takes away. Where no
 * part is under the pointer, the slide itself is, and the tab on its top
 * edge always picks it. Nothing is ever filled, so the slide stays in sight. What is picked stays
 * outlined while its comment is written, and picking again changes it.
 */
import { PARTS_PER_COMMENT, type Region, type SlideAnchor } from '../../hub/src/page-comments/contract.ts';
import type { BundleView } from './bundle.ts';
import { anchorOf, partAt, partsUnder, WHOLE, wholeOf, type Part } from './cite-parts.ts';
import { cutOf } from './deck-frame.ts';
import { h } from './dom.ts';

/** A drag shorter than this, in pixels, is a click. */
export const DRAG_MIN = 6;
/** The size of the pictures in the comment's card: one part's, and an area's. */
const CROP = { part: { w: 60, h: 46 }, area: { w: 80, h: 46 } } as const;
const CROP_LEAST = 20;
const CROPS = 3;

export interface Picking {
  readonly el: HTMLElement;
  /** Picks the slide itself. */
  whole(): void;
  leave(): void;
}

export interface PickInput {
  readonly view: BundleView;
  readonly slide: number;
  /** The stacked picture's id, which the small pictures show parts of. */
  readonly source: string;
  /** The slide on screen. */
  readonly rect: DOMRect;
  /** The ground the slide sits on: a drag may start and end beside the slide. */
  readonly ground: DOMRect;
  readonly parts: Promise<Part[]>;
  /** What is picked changed. */
  picked(anchor: SlideAnchor, rect: DOMRect, crops: readonly HTMLElement[]): void;
}

/** A small picture of a region of a slide, drawn from the slide itself. */
export function cropOf(source: string, view: BundleView, slide: number, r: Region, size: { readonly w: number; readonly h: number }): HTMLElement {
  const W = view.width, H = view.deck!.slideHeight;
  const z = size.w / Math.max(1, r.w * W);
  const height = Math.min(size.h, Math.max(CROP_LEAST, r.h * H * z));
  const el = cutOf(source, view, slide, { x: r.x * W, y: r.y * H }, z, { w: size.w, h: height });
  el.classList.add('v-cite-crop');
  return el;
}

export function pickOnSlide(o: PickInput): Picking {
  const { view, slide, rect, ground } = o;
  /** None until the slide is measured: before that, nothing says whether the pointer is on a part. */
  let parts: readonly Part[] | undefined;
  let picked: readonly Part[] = [];
  let free: Region | undefined;
  let whole = false;
  let left = false;
  let start: { readonly x: number; readonly y: number; readonly at: readonly [number, number]; readonly keep: readonly Part[] } | undefined;

  const el = h('div', 'v-cite-layer');
  el.setAttribute('role', 'application');
  el.setAttribute('aria-label', 'Pick a part of the slide to comment on, or drag across several. Shift adds one more. C picks the whole slide. Escape leaves.');
  Object.assign(el.style, { left: `${ground.left}px`, top: `${ground.top}px`, width: `${ground.width}px`, height: `${ground.height}px` });
  const drawn = h('div');
  Object.assign(drawn.style, { position: 'absolute', left: `${rect.left - ground.left}px`, top: `${rect.top - ground.top}px`, width: `${rect.width}px`, height: `${rect.height}px` });
  const tab = h('button', 'v-cite-whole', 'Whole slide');
  tab.type = 'button';
  tab.title = 'Comment on the whole slide  C';
  Object.assign(tab.style, { left: `${Math.max(0, rect.left - ground.left)}px`, top: `${Math.max(0, rect.top - ground.top)}px` });
  // A slide looked at closely runs past the ground: its outlines stop at the ground's edge, and its tab stays in reach.
  const sight = h('div');
  const past = rect.width > ground.width + 1 || rect.height > ground.height + 1;
  Object.assign(sight.style, { position: 'absolute', inset: '0', overflow: past ? 'hidden' : 'visible' });
  sight.append(drawn);
  el.append(sight, tab);

  const box = (r: Region, cls: string): HTMLElement => {
    const b = h('div', cls);
    Object.assign(b.style, { left: `${r.x * 100}%`, top: `${r.y * 100}%`, width: `${r.w * 100}%`, height: `${r.h * 100}%` });
    return b;
  };
  /** Draws what is picked, and what a press would pick: a part, or the slide itself. */
  const draw = (over?: Part | 'slide', band?: Region): void => {
    const all = picked.map((p) => box(p.region, 'v-cite-part'));
    const slideOver = over === 'slide';
    tab.setAttribute('aria-pressed', String(whole));
    tab.classList.toggle('on', whole || slideOver);
    if (whole || slideOver) all.push(box(WHOLE, `v-cite-part${whole ? '' : ' over'}`));
    if (over && over !== 'slide' && !picked.includes(over)) {
      const chip = h('div', `v-cite-name${over.region.x > 0.6 ? ' end' : ''}`, over.name);
      const b = box(over.region, 'v-cite-part over');
      b.append(chip);
      all.push(b);
    }
    const area = band ?? (picked.length ? undefined : free);
    if (area) all.push(box(area, 'v-cite-band'));
    drawn.replaceChildren(...all);
  };
  const say = (): void => {
    const anchor = whole ? wholeOf(view, slide) : anchorOf(view, slide, picked, free, parts ?? []);
    if (!anchor) return;
    const r = anchor.region;
    const crops = picked.length ? picked.slice(0, CROPS).map((p) => cropOf(o.source, view, slide, p.region, CROP.part)) : [cropOf(o.source, view, slide, r, CROP.area)];
    o.picked(anchor, new DOMRect(rect.left + r.x * rect.width, rect.top + r.y * rect.height, r.w * rect.width, r.h * rect.height), crops);
  };

  const pickWhole = (): void => {
    picked = [];
    free = undefined;
    whole = true;
    draw();
    say();
  };
  /** A click on the slide: the part under it, or the slide itself where there is none. */
  const pickAt = (x: number, y: number, keep: readonly Part[], add: boolean): void => {
    const p = partAt(parts ?? [], x, y);
    if (!p && !add) return pickWhole();
    if (p) {
      picked = keep.includes(p) && keep.length > 1 ? keep.filter((k) => k !== p) : [...new Set([...keep, p])].slice(0, PARTS_PER_COMMENT);
      free = undefined;
      whole = false;
    }
    draw();
    say();
  };

  const clamp = (v: number): number => Math.min(1, Math.max(0, v));
  const at = (e: PointerEvent): readonly [number, number] => [clamp((e.clientX - rect.left) / rect.width), clamp((e.clientY - rect.top) / rect.height)];
  const beside = (e: PointerEvent): boolean => e.clientX < rect.left || e.clientX > rect.right || e.clientY < rect.top || e.clientY > rect.bottom;
  const far = (e: PointerEvent): boolean => start !== undefined && Math.hypot(e.clientX - start.x, e.clientY - start.y) >= DRAG_MIN;
  const between = (a: readonly [number, number], b: readonly [number, number]): Region => ({ x: Math.min(a[0], b[0]), y: Math.min(a[1], b[1]), w: Math.abs(a[0] - b[0]), h: Math.abs(a[1] - b[1]) });
  const drag = (e: PointerEvent): Region => {
    const band = between(start!.at, at(e));
    picked = [...new Set([...start!.keep, ...partsUnder(parts ?? [], band)])].slice(0, PARTS_PER_COMMENT);
    free = picked.length ? undefined : band;
    whole = false;
    return band;
  };

  el.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    start = { x: e.clientX, y: e.clientY, at: at(e), keep: e.shiftKey ? picked : [] };
    el.setPointerCapture(e.pointerId);
    // The words being written keep the caret while another part is picked.
    e.preventDefault();
  });
  el.addEventListener('pointermove', (e) => {
    if (!start) draw(beside(e) || !parts ? undefined : (partAt(parts, ...at(e)) ?? 'slide'));
    else if (far(e)) draw(undefined, drag(e));
  });
  el.addEventListener('pointerup', (e) => {
    if (!start) return;
    const { keep } = start;
    if (far(e)) {
      drag(e);
      start = undefined;
      draw();
      return say();
    }
    start = undefined;
    // A click beside the slide points at nothing on it.
    if (beside(e)) return;
    const [x, y] = at(e);
    if (parts) return pickAt(x, y, keep, e.shiftKey);
    // The slide is still being measured: the click waits until its parts are known, never taking the slide for a part of it.
    void o.parts.then(() => (left ? undefined : pickAt(x, y, keep, e.shiftKey)));
  });
  el.addEventListener('pointercancel', () => {
    start = undefined;
    draw();
  });
  el.addEventListener('pointerleave', () => {
    if (!start) draw();
  });
  // The tab is its own press: the slide under it hears none of it, and the words being written keep the caret.
  tab.addEventListener('pointerdown', (e) => {
    e.stopPropagation();
    e.preventDefault();
  });
  tab.addEventListener('pointerup', (e) => e.stopPropagation());
  tab.addEventListener('pointermove', (e) => {
    if (start) return;
    e.stopPropagation();
    draw('slide');
  });
  tab.addEventListener('click', pickWhole);
  void o.parts.then((all) => (parts = all));
  document.body.appendChild(el);
  return {
    el,
    whole: pickWhole,
    leave: () => {
      left = true;
      el.remove();
    },
  };
}
