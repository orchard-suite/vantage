/**
 * Comments on a diagram's boxes and a deck's slides (VAN-5068), for the app
 * the viewer is mounted in. A selected box, group, or container, or a
 * clicked line, is offered to the app, which shows Comment over it. A deck has a comment mode (C, or
 * the button under the slide; Escape leaves it), where the reader points at
 * parts of the slide, or the slide itself (cite-pick.ts). The reader's comments come back as numbered
 * marks drawn in the picture itself, so they move with it; a mark opens its
 * comment in the app, and the app lights a mark for a comment opened there.
 * A finished comment leaves its slide for the bar under it (cite-past.ts),
 * and is drawn on the slide again only while it is lit or pointed at.
 */
import { slideNow, type BoxAnchor, type LineAnchor, type Region, type Result, type SlideAnchor } from '../../hub/src/page-comments/contract.ts';
import type { App } from './app.ts';
import type { BundleView } from './bundle.ts';
import { partsOfSlide } from './cite-parts.ts';
import { isOver, PastMarks } from './cite-past.ts';
import { DRAG_MIN, pickOnSlide, type Picking } from './cite-pick.ts';
import { h } from './dom.ts';
import { atEnd } from './life.ts';

const SVG = 'http://www.w3.org/2000/svg';

export interface CiteSelection {
  readonly anchor: BoxAnchor | LineAnchor;
  readonly rect: DOMRect;
}

export interface SlidePick {
  readonly anchor: SlideAnchor;
  readonly rect: DOMRect;
  /** A small picture of each part picked, up to three, or of the area. */
  readonly crops: readonly HTMLElement[];
  readonly end: () => void;
}

export interface CiteHost {
  /** A box or a line is selected, or none is. */
  selected(s: CiteSelection | undefined): void;
  /** Parts of a slide were picked in comment mode, or picked again; comment mode goes on until `end`. */
  picked(p: SlidePick): void;
  /** Comment mode ended: the reader left it, or the slide turned under it. */
  ended(): void;
  /** A mark was pressed: the app opens its comment. */
  open(key: string, rect: DOMRect): void;
}

export interface CiteMark {
  readonly key: string;
  readonly n: number;
  readonly anchor: BoxAnchor | LineAnchor | SlideAnchor;
  /** Set on a thread everyone reads, and says whose it is; its number is how many comments it holds. */
  readonly shared?: string | undefined;
  /** A sent comment's result; none for one not sent. */
  readonly result?: Result | undefined;
}

export interface CiteControl {
  marks(list: readonly CiteMark[]): void;
  /** Starts or ends a deck's comment mode; false when no deck is shown. */
  slideMode(on: boolean): boolean;
  /** Lights one comment's part and dims the others', turning a deck to its slide; none lights nothing. */
  light(key: string | undefined): void;
}

function outline(r: Region, round: number): SVGRectElement {
  const el = document.createElementNS(SVG, 'rect');
  for (const [k, v] of [['x', r.x], ['y', r.y], ['width', r.w], ['height', r.h], ['rx', round]] as const) el.setAttribute(k, String(v));
  return el;
}

function markGroup(m: CiteMark, x: number, y: number, r: number, host: CiteHost): SVGGElement {
  const g = document.createElementNS(SVG, 'g');
  g.setAttribute('class', 'v-cmark');
  g.setAttribute('role', 'button');
  g.setAttribute('tabindex', '0');
  g.setAttribute('aria-label', m.shared ?? `Comment ${m.n}${m.result ? `, ${m.result}` : ', not sent'}`);
  if (m.result) g.dataset['result'] = m.result;
  if (m.shared) g.dataset['shared'] = '';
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
export function middleOf(edge: Element): { x: number; y: number; screen: DOMRect } | undefined {
  const path = edge.querySelector<SVGPathElement>('.v-edge-line');
  if (!path) return undefined;
  const p = path.getPointAtLength(path.getTotalLength() / 2);
  const m = path.getScreenCTM();
  const s = m ? new DOMPoint(p.x, p.y).matrixTransform(m) : p;
  return { x: p.x, y: p.y, screen: new DOMRect(s.x - 4, s.y - 4, 8, 8) };
}

/** Where an anchor's mark sits: the box, the line, or the slide's own corner of a part. */
function cornerOf(a: CiteMark['anchor']): string {
  if (a.kind === 'box') return `${a.view} box ${a.ids[0] ?? ''}`;
  if (a.kind === 'line') return `${a.view} line ${a.id}`;
  if (a.whole) return `${a.view} whole slide`;
  return `${a.view} ${(a.region.x + a.region.w).toFixed(2)} ${a.region.y.toFixed(2)}`;
}

export function wireCite(app: App, host: CiteHost): CiteControl {
  let marks: readonly CiteMark[] = [];
  let picking: Picking | undefined;
  let pickingOn = 0;
  let lit: string | undefined;
  /** The lit comment whose slide the deck has yet to turn to: its marks, or the deck, may come after it is lit. */
  let turning: string | undefined;
  let line: Element | undefined;
  const unpick = (): void => {
    line?.classList.remove('v-picked');
    line = undefined;
  };

  // A selected box goes to the app; whatever else listened before still hears.
  const before = app.onContext;
  const tellBox = (): void => {
    const { node: b, view } = app.context;
    const el = b ? app.root.querySelector(`.v-box[data-id="${CSS.escape(b.id)}"]`) : null;
    host.selected(b && view && el ? { anchor: { kind: 'box', view: view.id, ids: [b.id], names: [b.name] }, rect: el.getBoundingClientRect() } : undefined);
  };
  // A box reached from a link or a search is told while the picture still glides to it, so it is told again where it stops.
  let gliding = false;
  app.onContext = (ctx) => {
    before?.(ctx);
    unpick();
    gliding = ctx.node !== undefined;
    tellBox();
  };
  const settled = (e: TransitionEvent): void => {
    if (!gliding || !(e.target instanceof Element) || !e.target.matches('.v-stage')) return;
    gliding = false;
    tellBox();
  };
  app.main.addEventListener('transitionend', settled);

  // A click on a line picks it; a drag across the picture is a pan, not a pick.
  let down: { x: number; y: number } | undefined;
  const pressed = (e: PointerEvent): void => {
    down = { x: e.clientX, y: e.clientY };
    gliding = false;
  };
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

  const shownDeck = (): { view: BundleView; over: SVGSVGElement; ground: HTMLElement; slide: number } | undefined => {
    const view = app.context.drawn;
    const ground = app.root.querySelector<HTMLElement>('.v-slides-stage');
    const over = ground?.querySelector<SVGSVGElement>('.v-slide-over');
    return view?.deck && view.kind === 'deck' && ground && over ? { view, over, ground, slide: app.slides.index } : undefined;
  };

  type Shown = NonNullable<ReturnType<typeof shownDeck>>;
  /** The slide a comment is on now, wherever the deck has moved it. */
  const slideFor = (a: CiteMark['anchor'], view: BundleView): number | undefined => (a.kind === 'slide' && a.view === view.id && view.deck ? slideNow(a, view.deck.slides) : undefined);

  /** The outline of what a comment on a slide points at, in the slide's own units. */
  const regionOf = (deck: Shown, m: CiteMark, a: SlideAnchor): SVGGElement => {
    const W = deck.view.width, H = deck.view.deck!.slideHeight;
    // The whole slide's outline sits just inside its edge, where the frame does not cut it.
    const edge = W * 0.0015;
    const g = document.createElementNS(SVG, 'g');
    g.setAttribute('class', 'v-cregion');
    if (m.result) g.dataset['result'] = m.result;
    if (m.shared) g.dataset['shared'] = '';
    for (const r of a.parts?.length ? a.parts.map((x) => x.region) : [a.region]) {
      const el = outline(a.whole ? { x: edge, y: edge, w: W - edge * 2, h: H - edge * 2 } : { x: r.x * W, y: r.y * H, w: r.w * W, h: r.h * H }, W * 0.006);
      if (!a.whole && !a.parts?.length) el.setAttribute('class', 'area');
      g.append(el);
    }
    return g;
  };

  /** The finished comment pointed at in the bar, and its outline on the slide while it is. */
  let peeked: string | undefined;
  let peekedAt: SVGGElement | undefined;
  const drawPeek = (): void => {
    peekedAt?.remove();
    peekedAt = undefined;
    const deck = shownDeck();
    const m = marks.find((x) => x.key === peeked);
    if (!deck || m?.anchor.kind !== 'slide' || peeked === lit) return;
    peekedAt = regionOf(deck, m, m.anchor);
    deck.over.append(peekedAt);
  };
  const past = new PastMarks({
    open: host.open,
    peek: (key) => {
      peeked = key;
      drawPeek();
    },
  });

  /** Draws the marks that belong to what is on the stage now: boxes and lines in the diagram, regions on the slide shown. */
  const draw = (): void => {
    for (const g of app.root.querySelectorAll('.v-cmark, .v-cregion')) g.remove();
    const view = app.context.drawn;
    const deck = shownDeck();
    const turnTo = deck && turning !== undefined ? marks.find((m) => m.key === turning)?.anchor : undefined;
    if (deck && turnTo?.kind === 'slide' && turnTo.view === deck.view.id) {
      turning = undefined;
      const to = slideFor(turnTo, deck.view) ?? deck.slide;
      // Turning redraws, through the same watch as any other turn.
      if (to !== deck.slide) return app.slides.goTo(String(to + 1));
    }
    const onSlide = deck ? marks.filter((m) => slideFor(m.anchor, deck.view) === deck.slide) : [];
    past.show(onSlide.filter((m) => isOver(m.result)), lit);
    if (!view || !marks.length) return;
    // Comments on the same part share its corner: each mark sits beside the last, never over it.
    const corners = new Map<string, CiteMark[]>();
    for (const m of marks) corners.set(cornerOf(m.anchor), [...(corners.get(cornerOf(m.anchor)) ?? []), m]);
    const markAt = (m: CiteMark, x: number, y: number, r: number): SVGGElement => {
      const beside = corners.get(cornerOf(m.anchor)) ?? [m];
      return markGroup(m, x - (beside.length - 1 - beside.indexOf(m)) * r * 2.2, y, r, host);
    };
    // The lit one is drawn last, so nothing lies over it.
    const litLast = (list: readonly CiteMark[]): CiteMark[] => [...list].sort((a, b) => Number(a.key === lit) - Number(b.key === lit));
    /** Lit, dim beside a lit one, or neither when nothing on show is lit. */
    const standOf = (m: CiteMark, shown: readonly CiteMark[]): string | undefined => (shown.some((x) => x.key === lit) ? String(m.key === lit) : undefined);
    if (deck) {
      const W = deck.view.width, H = deck.view.deck!.slideHeight;
      const here = onSlide.filter((m) => !isOver(m.result) || m.key === lit);
      // Every outline first, then every mark, so no outline runs through a number.
      // The whole slide's number sits just inside its edge, where the frame does not cut it.
      const R = W * 0.014;
      const outlines: SVGGElement[] = [], numbers: SVGGElement[] = [];
      for (const m of litLast(here)) {
        const a = m.anchor as SlideAnchor;
        const g = regionOf(deck, m, a);
        const mark = a.whole ? markAt(m, W - R * 1.6, R * 1.6, R) : markAt(m, (a.region.x + a.region.w) * W, a.region.y * H, R);
        const stand = standOf(m, here);
        if (stand) g.dataset['lit'] = mark.dataset['lit'] = stand;
        outlines.push(g);
        numbers.push(mark);
      }
      deck.over.append(...outlines, ...numbers);
      drawPeek();
      return;
    }
    const svg = app.root.querySelector<SVGSVGElement>('.v-stage > svg');
    if (!svg) return;
    const here = marks.filter((m) => m.anchor.kind !== 'slide' && m.anchor.view === view.id);
    for (const m of litLast(here)) {
      const a = m.anchor;
      const stand = standOf(m, here);
      if (a.kind === 'slide') continue;
      let g: SVGGElement | undefined;
      if (a.kind === 'line') {
        const el = svg.querySelector(`.v-edge[data-id="${CSS.escape(a.id)}"]`);
        const mid = el ? middleOf(el) : undefined;
        g = mid && markAt(m, mid.x, mid.y, 11);
      } else {
        const boxes = view.boxes.filter((x) => a.ids.includes(x.id));
        const first = boxes.find((x) => x.id === a.ids[0]);
        g = first && markAt(m, first.x + first.w, first.y, 11);
        if (g && stand === 'true') {
          const around = document.createElementNS(SVG, 'g');
          around.setAttribute('class', 'v-cregion');
          around.dataset['lit'] = stand;
          around.append(...boxes.map((x) => outline(x, 8)));
          svg.append(around);
        }
      }
      if (!g) continue;
      if (stand) g.dataset['lit'] = stand;
      svg.append(g);
    }
  };

  // The picture is drawn again on a view change, a reshape, or a slide turn; the marks follow it.
  let frame = 0;
  const redraw = (): void => {
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(draw);
  };
  const watch = new MutationObserver((records) => {
    // A slide that turns under comment mode ends it: what was picked is no longer in sight.
    if (picking && app.slides.index !== pickingOn) leave();
    if (records.every((r) => [...r.addedNodes, ...r.removedNodes].every((n) => n instanceof Element && (n.classList.contains('v-cmark') || n.classList.contains('v-cregion') || n.classList.contains('v-cpast-n'))))) return;
    redraw();
  });
  watch.observe(app.main, { childList: true, subtree: true });

  const leave = (): void => {
    if (!picking) return;
    picking.leave();
    picking = undefined;
    app.root.classList.remove('v-citing');
    host.ended();
  };

  const slideMode = (on: boolean): boolean => {
    leave();
    if (!on) return true;
    const deck = shownDeck();
    const src = app.root.querySelector<SVGSVGElement>('.v-slides-src > svg');
    if (!deck || !src) return false;
    pickingOn = deck.slide;
    const parts = partsOfSlide(src, deck.view, deck.slide);
    picking = pickOnSlide({ view: deck.view, slide: deck.slide, source: src.id, rect: deck.over.getBoundingClientRect(), ground: deck.ground.getBoundingClientRect(), parts, picked: (anchor, rect, crops) => host.picked({ anchor, rect, crops, end: leave }) });
    app.root.classList.add('v-citing');
    return true;
  };

  const light = (key: string | undefined): void => {
    lit = turning = key;
    redraw();
  };

  // Under the slide, beside its own buttons: the way into comment mode for a reader who does not know C.
  const bar = app.root.querySelector('.v-slides-bar');
  if (bar) {
    const b = h('button', 'v-btn v-cite-btn', 'Comment');
    b.type = 'button';
    b.title = 'Comment on the slide, or a part of it  C';
    b.addEventListener('click', () => slideMode(!picking));
    bar.append(b, past.el);
  }

  const typing = (t: EventTarget | null): boolean => t instanceof HTMLElement && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName));
  const plainC = (e: KeyboardEvent): boolean => e.key === 'c' && !e.metaKey && !e.ctrlKey && !e.altKey && !e.shiftKey && !typing(e.target);
  const keys = (e: KeyboardEvent): void => {
    if (picking && e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      leave();
    } else if (!picking && plainC(e) && shownDeck()) {
      // C on a deck is comment mode, ahead of the app's own C.
      e.preventDefault();
      e.stopImmediatePropagation();
      slideMode(true);
    } else if (picking && plainC(e)) {
      // C again takes the slide itself.
      e.preventDefault();
      e.stopImmediatePropagation();
      picking.whole();
    }
  };
  document.addEventListener('keydown', keys, true);
  addEventListener('resize', leave);
  atEnd(() => {
    watch.disconnect();
    app.main.removeEventListener('pointerdown', pressed, true);
    app.main.removeEventListener('click', clicked);
    app.main.removeEventListener('transitionend', settled);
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
    light,
  };
}
