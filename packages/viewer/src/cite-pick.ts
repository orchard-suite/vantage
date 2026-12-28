/**
 * Pointing at a slide in comment mode (VAN-5068 point 3). The part under
 * the pointer is outlined and named; a click picks it; a drag draws an
 * outline and takes every part it covers; Shift adds or takes away. Nothing
 * is ever filled, so the slide stays in sight. What is picked stays
 * outlined while its comment is written, and picking again changes it.
 */
import { PARTS_PER_COMMENT, type Region, type SlideAnchor } from '../../hub/src/page-comments/contract.ts';
import type { BundleView } from './bundle.ts';
import { anchorOf, partAt, partsUnder, type Part } from './cite-parts.ts';
import { frame } from './deck-frame.ts';
import { h } from './dom.ts';

/** A drag shorter than this, in pixels, is a click. */
export const DRAG_MIN = 6;
/** The size of the pictures in the comment's card: one part's, and an area's. */
const CROP = { part: { w: 60, h: 46 }, area: { w: 80, h: 46 } } as const;
const CROP_LEAST = 20;
const CROPS = 3;
/** Where a slide has no parts to point at, a click takes this much around the pointer. */
const CLICK = { w: 0.16, h: 0.1 };

export interface Picking {
  readonly el: HTMLElement;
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
  picked(anchor: SlideAnchor, rect: DOMRect, crops: readonly SVGSVGElement[]): void;
}

/** A small picture of a region of a slide, drawn from the slide itself. */
export function cropOf(source: string, view: BundleView, slide: number, r: Region, size: { readonly w: number; readonly h: number }): SVGSVGElement {
  const W = view.width, H = view.deck!.slideHeight;
  const z = size.w / Math.max(1, r.w * W);
  const height = Math.min(size.h, Math.max(CROP_LEAST, r.h * H * z));
  const svg = frame(source, view, slide);
  svg.setAttribute('viewBox', `${r.x * W} ${r.y * H} ${r.w * W} ${height / z}`);
  svg.setAttribute('width', String(size.w));
  svg.setAttribute('height', String(height));
  svg.setAttribute('class', 'v-cite-crop');
  return svg;
}

export function pickOnSlide(o: PickInput): Picking {
  const { view, slide, rect, ground } = o;
  let parts: readonly Part[] = [];
  let picked: readonly Part[] = [];
  let free: Region | undefined;
  let start: { readonly x: number; readonly y: number; readonly at: readonly [number, number]; readonly keep: readonly Part[] } | undefined;

  const el = h('div', 'v-cite-layer');
  el.setAttribute('role', 'application');
  el.setAttribute('aria-label', 'Pick a part of the slide to comment on, or drag across several. Shift adds one more. Escape leaves.');
  Object.assign(el.style, { left: `${ground.left}px`, top: `${ground.top}px`, width: `${ground.width}px`, height: `${ground.height}px` });
  const drawn = h('div');
  Object.assign(drawn.style, { position: 'absolute', left: `${rect.left - ground.left}px`, top: `${rect.top - ground.top}px`, width: `${rect.width}px`, height: `${rect.height}px` });
  el.append(drawn);

  const box = (r: Region, cls: string): HTMLElement => {
    const b = h('div', cls);
    Object.assign(b.style, { left: `${r.x * 100}%`, top: `${r.y * 100}%`, width: `${r.w * 100}%`, height: `${r.h * 100}%` });
    return b;
  };
  const draw = (over?: Part, band?: Region): void => {
    const all = picked.map((p) => box(p.region, 'v-cite-part'));
    if (over && !picked.includes(over)) {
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
    const anchor = anchorOf(view, slide, picked, free, parts);
    if (!anchor) return;
    const r = anchor.region;
    const crops = picked.length ? picked.slice(0, CROPS).map((p) => cropOf(o.source, view, slide, p.region, CROP.part)) : [cropOf(o.source, view, slide, r, CROP.area)];
    o.picked(anchor, new DOMRect(rect.left + r.x * rect.width, rect.top + r.y * rect.height, r.w * rect.width, r.h * rect.height), crops);
  };

  const clamp = (v: number): number => Math.min(1, Math.max(0, v));
  const at = (e: PointerEvent): readonly [number, number] => [clamp((e.clientX - rect.left) / rect.width), clamp((e.clientY - rect.top) / rect.height)];
  const beside = (e: PointerEvent): boolean => e.clientX < rect.left || e.clientX > rect.right || e.clientY < rect.top || e.clientY > rect.bottom;
  const far = (e: PointerEvent): boolean => start !== undefined && Math.hypot(e.clientX - start.x, e.clientY - start.y) >= DRAG_MIN;
  const between = (a: readonly [number, number], b: readonly [number, number]): Region => ({ x: Math.min(a[0], b[0]), y: Math.min(a[1], b[1]), w: Math.abs(a[0] - b[0]), h: Math.abs(a[1] - b[1]) });
  const drag = (e: PointerEvent): Region => {
    const band = between(start!.at, at(e));
    picked = [...new Set([...start!.keep, ...partsUnder(parts, band)])].slice(0, PARTS_PER_COMMENT);
    free = picked.length ? undefined : band;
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
    if (!start) draw(beside(e) ? undefined : partAt(parts, ...at(e)));
    else if (far(e)) draw(undefined, drag(e));
  });
  el.addEventListener('pointerup', (e) => {
    if (!start) return;
    if (far(e)) drag(e);
    else if (beside(e)) {
      // A click beside the slide points at nothing on it.
      start = undefined;
      return;
    } else {
      const [x, y] = at(e);
      const p = partAt(parts, x, y);
      const { keep } = start;
      if (p) picked = keep.includes(p) && keep.length > 1 ? keep.filter((k) => k !== p) : [...new Set([...keep, p])].slice(0, PARTS_PER_COMMENT);
      // Nothing under the pointer: the slide's own ground, or a slide with no parts, takes the area around it.
      else if (!e.shiftKey) picked = [];
      free = picked.length ? undefined : p ? undefined : { x: clamp(x - CLICK.w / 2), y: clamp(y - CLICK.h / 2), w: CLICK.w, h: CLICK.h };
    }
    start = undefined;
    draw();
    say();
  });
  el.addEventListener('pointercancel', () => {
    start = undefined;
    draw();
  });
  el.addEventListener('pointerleave', () => {
    if (!start) draw();
  });
  void o.parts.then((all) => (parts = all));
  document.body.appendChild(el);
  return { el, leave: () => el.remove() };
}
