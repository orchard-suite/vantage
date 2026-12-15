/**
 * Comments on a diagram's boxes and a deck's slides (VAN-5068), for the app
 * the viewer is mounted in. A selected box, group, or container, or a
 * clicked line, is offered to the app, which shows Comment over it. A deck has a comment mode (C, or
 * the button under the slide; Escape leaves it): a click picks the part of
 * the slide under the pointer, a drag picks a region, and the words drawn
 * inside it go with the anchor. The reader's comments come back as numbered
 * marks drawn in the picture itself, so they move with it; a mark opens its
 * comment in the app.
 */
import type { BoxAnchor, LineAnchor, SlideAnchor } from '../../hub/src/page-comments/contract.ts';
import type { App } from './app.ts';
import type { BundleView } from './bundle.ts';
import { h } from './dom.ts';
import { atEnd } from './life.ts';

const SVG = 'http://www.w3.org/2000/svg';
/** A click picks a region this large around the pointer, as a fraction of the slide. */
const CLICK_W = 0.16;
const CLICK_H = 0.1;
/** A drag shorter than this, in pixels, is a click. */
const DRAG_MIN = 6;
const WORDS_MAX = 500;

export interface CiteSelection {
  readonly anchor: BoxAnchor | LineAnchor;
  readonly rect: DOMRect;
}

export interface CiteHost {
  /** A box or a line is selected, or none is. */
  selected(s: CiteSelection | undefined): void;
  /** A part of a slide was picked in comment mode. */
  picked(anchor: SlideAnchor, rect: DOMRect): void;
  /** A mark was pressed: the app opens its comment. */
  open(key: string, rect: DOMRect): void;
}

export interface CiteMark {
  readonly key: string;
  readonly n: number;
  readonly anchor: BoxAnchor | LineAnchor | SlideAnchor;
  /** A sent comment's result; none for one not sent. */
  readonly result?: string | undefined;
}

export interface CiteControl {
  marks(list: readonly CiteMark[]): void;
  /** Starts or ends a deck's comment mode; false when no deck is shown. */
  slideMode(on: boolean): boolean;
}

function markGroup(m: CiteMark, x: number, y: number, r: number, host: CiteHost): SVGGElement {
  const g = document.createElementNS(SVG, 'g');
  g.setAttribute('class', 'v-cmark');
  g.setAttribute('role', 'button');
  g.setAttribute('tabindex', '0');
  g.setAttribute('aria-label', `Comment ${m.n}${m.result ? `, ${m.result}` : ', not sent'}`);
  if (m.result) g.dataset['result'] = m.result;
  const c = document.createElementNS(SVG, 'circle');
  c.setAttribute('cx', String(x));
  c.setAttribute('cy', String(y));
  c.setAttribute('r', String(r));
  const t = document.createElementNS(SVG, 'text');
  t.setAttribute('x', String(x));
  t.setAttribute('y', String(y));
  t.setAttribute('font-size', String(r * 1.2));
  t.setAttribute('text-anchor', 'middle');
  t.setAttribute('dominant-baseline', 'central');
  t.textContent = String(m.n);
  g.append(c, t);
  const press = (e: Event): void => {
    e.stopPropagation();
    host.open(m.key, g.getBoundingClientRect());
  };
  g.addEventListener('click', press);
  g.addEventListener('keydown', (e) => (e.key === 'Enter' || e.key === ' ' ? press(e) : undefined));
  return g;
}

/** The middle of a drawn line, in the picture's own units and on screen. */
function middleOf(edge: Element): { x: number; y: number; screen: DOMRect } | undefined {
  const path = edge.querySelector<SVGPathElement>('.v-edge-line');
  if (!path) return undefined;
  const p = path.getPointAtLength(path.getTotalLength() / 2);
  const m = path.getScreenCTM();
  const s = m ? new DOMPoint(p.x, p.y).matrixTransform(m) : p;
  return { x: p.x, y: p.y, screen: new DOMRect(s.x - 4, s.y - 4, 8, 8) };
}

/** The slide's own rectangle on screen inside a frame fitted with `meet`. */
function slideRect(frame: SVGSVGElement, view: BundleView): DOMRect {
  const r = frame.getBoundingClientRect();
  const aspect = view.width / view.deck!.slideHeight;
  const w = Math.min(r.width, r.height * aspect);
  const hgt = w / aspect;
  return new DOMRect(r.left + (r.width - w) / 2, r.top + (r.height - hgt) / 2, w, hgt);
}

/** The words drawn inside a region of a slide, read from the deck's stacked picture. */
function wordsIn(app: App, view: BundleView, slide: number, region: SlideAnchor['region']): string {
  const src = app.root.querySelector<SVGSVGElement>('.v-slides-src > svg');
  const s = view.deck?.slides[slide];
  if (!src || !s) return '';
  const root = src.getBoundingClientRect();
  const sx = view.width / (root.width || view.width);
  const top = s.top, H = view.deck!.slideHeight, W = view.width;
  const box = { x0: region.x * W, y0: top + region.y * H, x1: (region.x + region.w) * W, y1: top + (region.y + region.h) * H };
  const words: string[] = [];
  for (const t of src.querySelectorAll('text')) {
    const r = t.getBoundingClientRect();
    const cx = (r.left - root.left + r.width / 2) * sx, cy = (r.top - root.top + r.height / 2) * sx;
    if (cx >= box.x0 && cx <= box.x1 && cy >= box.y0 && cy <= box.y1) words.push((t.textContent ?? '').trim());
  }
  return words.filter(Boolean).join(' ').replace(/\s+/g, ' ').slice(0, WORDS_MAX);
}

export function wireCite(app: App, host: CiteHost): CiteControl {
  let marks: readonly CiteMark[] = [];
  let layer: HTMLElement | undefined;
  let line: Element | undefined;
  const unpick = (): void => {
    line?.classList.remove('v-picked');
    line = undefined;
  };

  // A selected box goes to the app; whatever else listened before still hears.
  const before = app.onContext;
  app.onContext = (ctx) => {
    before?.(ctx);
    unpick();
    const b = ctx.node;
    const el = b ? app.root.querySelector(`.v-box[data-id="${CSS.escape(b.id)}"]`) : null;
    host.selected(b && ctx.view && el ? { anchor: { kind: 'box', view: ctx.view.id, ids: [b.id], names: [b.name] }, rect: el.getBoundingClientRect() } : undefined);
  };

  // A click on a line picks it; a drag across the picture is a pan, not a pick.
  let down: { x: number; y: number } | undefined;
  const pressed = (e: PointerEvent): void => void (down = { x: e.clientX, y: e.clientY });
  const clicked = (e: MouseEvent): void => {
    const el = e.target instanceof Element ? e.target.closest('.v-stage > svg .v-edge') : null;
    const view = app.context.drawn;
    if (!el || !view || (down && Math.hypot(e.clientX - down.x, e.clientY - down.y) >= DRAG_MIN)) return;
    const edge = view.edges.find((x) => x.id === el.getAttribute('data-id'));
    const mid = middleOf(el);
    if (!edge || !mid) return;
    const name = (id: string): string => view.boxes.find((b) => b.id === id)?.name ?? id;
    unpick();
    line = el;
    el.classList.add('v-picked');
    host.selected({ anchor: { kind: 'line', view: view.id, id: edge.id, from: name(edge.from), to: name(edge.to), label: edge.label ?? '' }, rect: mid.screen });
  };
  app.main.addEventListener('pointerdown', pressed, true);
  app.main.addEventListener('click', clicked);

  const shownDeck = (): { view: BundleView; frame: SVGSVGElement; slide: number } | undefined => {
    const view = app.context.drawn;
    const frame = app.root.querySelector<SVGSVGElement>('.v-slides-stage > svg');
    return view?.deck && view.kind === 'deck' && frame ? { view, frame, slide: app.slides.index } : undefined;
  };

  /** Draws the marks that belong to what is on the stage now: boxes and lines in the diagram, regions on the slide shown. */
  const draw = (): void => {
    for (const g of app.root.querySelectorAll('.v-cmark, .v-cregion')) g.remove();
    const view = app.context.drawn;
    if (!view || !marks.length) return;
    const deck = shownDeck();
    if (deck) {
      const W = deck.view.width, H = deck.view.deck!.slideHeight;
      for (const m of marks) {
        if (m.anchor.kind !== 'slide' || m.anchor.view !== deck.view.id || m.anchor.slide !== deck.slide) continue;
        const a = m.anchor.region;
        const outline = document.createElementNS(SVG, 'rect');
        outline.setAttribute('class', 'v-cregion');
        for (const [k, v] of [['x', a.x * W], ['y', a.y * H], ['width', a.w * W], ['height', a.h * H]] as const) outline.setAttribute(k, String(v));
        deck.frame.append(outline, markGroup(m, (a.x + a.w) * W, a.y * H, W * 0.014, host));
      }
      return;
    }
    const svg = app.root.querySelector<SVGSVGElement>('.v-stage > svg');
    if (!svg) return;
    for (const m of marks) {
      const a = m.anchor;
      if (a.kind === 'slide' || a.view !== view.id) continue;
      if (a.kind === 'line') {
        const el = svg.querySelector(`.v-edge[data-id="${CSS.escape(a.id)}"]`);
        const mid = el ? middleOf(el) : undefined;
        if (mid) svg.appendChild(markGroup(m, mid.x, mid.y, 11, host));
        continue;
      }
      const b = view.boxes.find((x) => x.id === a.ids[0]);
      if (b) svg.appendChild(markGroup(m, b.x + b.w, b.y, 11, host));
    }
  };

  // The picture is drawn again on a view change, a reshape, or a slide turn; the marks follow it.
  let frame = 0;
  const redraw = (): void => {
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(draw);
  };
  const watch = new MutationObserver((records) => {
    if (records.every((r) => [...r.addedNodes, ...r.removedNodes].every((n) => n instanceof Element && (n.classList.contains('v-cmark') || n.classList.contains('v-cregion'))))) return;
    redraw();
  });
  watch.observe(app.main, { childList: true, subtree: true });

  const leave = (): void => {
    layer?.remove();
    layer = undefined;
    app.root.classList.remove('v-citing');
  };
  const pick = (deck: NonNullable<ReturnType<typeof shownDeck>>, x0: number, y0: number, x1: number, y1: number): void => {
    const r = slideRect(deck.frame, deck.view);
    const clamp = (v: number): number => Math.min(1, Math.max(0, v));
    const dragged = Math.abs(x1 - x0) >= DRAG_MIN || Math.abs(y1 - y0) >= DRAG_MIN;
    const fx = clamp((Math.min(x0, x1) - r.left) / r.width), fy = clamp((Math.min(y0, y1) - r.top) / r.height);
    const region = dragged
      ? { x: fx, y: fy, w: clamp(Math.abs(x1 - x0) / r.width), h: clamp(Math.abs(y1 - y0) / r.height) }
      : { x: clamp(fx - CLICK_W / 2), y: clamp(fy - CLICK_H / 2), w: CLICK_W, h: CLICK_H };
    const anchor: SlideAnchor = { kind: 'slide', view: deck.view.id, slide: deck.slide, region, words: wordsIn(app, deck.view, deck.slide, region) };
    leave();
    host.picked(anchor, new DOMRect(r.left + region.x * r.width, r.top + region.y * r.height, region.w * r.width, region.h * r.height));
  };

  const slideMode = (on: boolean): boolean => {
    leave();
    const deck = shownDeck();
    if (!on || !deck) return on ? false : true;
    const r = slideRect(deck.frame, deck.view);
    const el = h('div', 'v-cite-layer');
    el.setAttribute('role', 'application');
    el.setAttribute('aria-label', 'Pick a part of the slide to comment on. Escape leaves.');
    Object.assign(el.style, { left: `${r.left}px`, top: `${r.top}px`, width: `${r.width}px`, height: `${r.height}px` });
    const band = h('div', 'v-cite-band');
    el.appendChild(band);
    let start: { x: number; y: number } | undefined;
    el.addEventListener('pointerdown', (e) => {
      start = { x: e.clientX, y: e.clientY };
      el.setPointerCapture(e.pointerId);
    });
    el.addEventListener('pointermove', (e) => {
      if (!start) return;
      Object.assign(band.style, { display: 'block', left: `${Math.min(start.x, e.clientX) - r.left}px`, top: `${Math.min(start.y, e.clientY) - r.top}px`, width: `${Math.abs(e.clientX - start.x)}px`, height: `${Math.abs(e.clientY - start.y)}px` });
    });
    el.addEventListener('pointerup', (e) => {
      if (start) pick(deck, start.x, start.y, e.clientX, e.clientY);
      start = undefined;
    });
    document.body.appendChild(el);
    layer = el;
    app.root.classList.add('v-citing');
    return true;
  };

  // Under the slide, beside its own buttons: the way into comment mode for a reader who does not know C.
  const bar = app.root.querySelector('.v-slides-bar');
  if (bar) {
    const b = h('button', 'v-btn v-cite-btn', 'Comment');
    b.type = 'button';
    b.title = 'Comment on a part of the slide  C';
    b.addEventListener('click', () => slideMode(!layer));
    bar.append(b);
  }

  const typing = (t: EventTarget | null): boolean => t instanceof HTMLElement && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName));
  const keys = (e: KeyboardEvent): void => {
    if (layer && e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      leave();
    } else if (!layer && e.key === 'c' && !e.metaKey && !e.ctrlKey && !e.altKey && !e.shiftKey && !typing(e.target) && shownDeck()) {
      // C on a deck is comment mode, ahead of the app's own C.
      e.preventDefault();
      e.stopImmediatePropagation();
      slideMode(true);
    }
  };
  document.addEventListener('keydown', keys, true);
  addEventListener('resize', leave);
  atEnd(() => {
    watch.disconnect();
    app.main.removeEventListener('pointerdown', pressed, true);
    app.main.removeEventListener('click', clicked);
    cancelAnimationFrame(frame);
    leave();
    document.removeEventListener('keydown', keys, true);
    removeEventListener('resize', leave);
  });

  return {
    marks: (list) => {
      marks = list;
      redraw();
    },
    slideMode,
  };
}
