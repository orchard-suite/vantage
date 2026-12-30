/**
 * The frames a deck's slides show in (VAN-3033). Each shows one slide of
 * the stacked picture by reference to it, its viewport the slide, so the
 * deck's pictures load once however many frames show them. An HTML slide
 * shows its own page live over its picture.
 *
 * A frame is plain HTML: a plane at the slide's own size, holding the
 * picture and the pages, scaled whole to the room it has. A page inside an
 * SVG is never scaled with it on every browser: WebKit draws it at full
 * size, wherever it likes.
 *
 * The stage keeps one frame and turns it: the picture's window moves, and
 * a slide's page, once loaded, stays loaded beside the others. The page
 * shown stays until the next one has loaded, and the slides on either
 * side load ahead, so a turn never shows an empty frame.
 */
import type { BundleView, LiveSlide } from './bundle.ts';
import { h } from './dom.ts';
import { moveLook, placeOf, wholeSlide, type Look, type Size } from './slide-look.ts';

const SVG = 'http://www.w3.org/2000/svg';

/** A slide whose page has a place the hub serves. */
const liveOf = (view: BundleView, i: number): LiveSlide | undefined => {
  const live = view.deck!.slides[i]?.live;
  return live && /^(\/|https?:)/.test(live.src) ? live : undefined;
};

/** The part of the stacked picture one slide takes, as a viewBox. */
export function slideBox(view: BundleView, i: number): string {
  return `0 ${view.deck!.slides[i]!.top} ${view.width} ${view.deck!.slideHeight}`;
}

/** A frame's window, the plane in it at the slide's own size, and the picture on the plane. */
interface Shell {
  readonly el: HTMLElement;
  readonly plane: HTMLElement;
  readonly picture: SVGSVGElement;
}

function shell(source: string, view: BundleView, i: number): Shell {
  const el = h('div', 'v-slide-frame');
  el.setAttribute('role', 'img');
  const plane = h('div', 'v-slide-plane');
  plane.style.width = `${view.width}px`;
  plane.style.height = `${view.deck!.slideHeight}px`;
  const picture = document.createElementNS(SVG, 'svg');
  const use = document.createElementNS(SVG, 'use');
  use.setAttribute('href', `#${source}`);
  picture.appendChild(use);
  plane.appendChild(picture);
  el.appendChild(plane);
  const made = { el, plane, picture };
  aim(made, view, i);
  return made;
}

function aim(s: Shell, view: BundleView, i: number): void {
  s.el.setAttribute('aria-label', view.deck!.slides[i]!.title);
  s.picture.setAttribute('viewBox', slideBox(view, i));
}

const sizeOf = (view: BundleView): Size => ({ w: view.width, h: view.deck!.slideHeight });

/** Lays a frame's slide in its room, as closely as `look` says. */
function place(s: Shell, slide: Size, look: Look, room: Size): ReturnType<typeof placeOf> {
  const at = placeOf(look, slide, room);
  s.plane.style.transform = `translate(${at.x}px,${at.y}px) scale(${at.scale})`;
  return at;
}

/** Tells each frame the room it has, now and as it changes. */
let fitter: ResizeObserver | undefined;
const fits = new WeakMap<Element, (room: Size) => void>();
function fit(el: HTMLElement, sized: (room: Size) => void): void {
  fits.set(el, sized);
  fitter ??= new ResizeObserver((entries) => {
    for (const e of entries) if (e.contentRect.width && e.contentRect.height) fits.get(e.target)?.({ w: e.contentRect.width, h: e.contentRect.height });
  });
  fitter.observe(el);
}

function still(source: string, view: BundleView, i: number): Shell {
  const s = shell(source, view, i);
  const live = liveOf(view, i);
  if (live) s.plane.appendChild(livePage(live, view.deck!.slides[i]!.title, view));
  return s;
}

/** A frame that shows one slide and never turns: a thumbnail. */
export function frame(source: string, view: BundleView, i: number): HTMLElement {
  const s = still(source, view, i);
  const slide = sizeOf(view);
  fit(s.el, (room) => place(s, slide, wholeSlide(slide), room));
  return s.el;
}

/** A small picture of part of a slide, `size` pixels large, its top left corner at `at` on the slide and `scale` pixels to each of the slide's. */
export function cutOf(source: string, view: BundleView, i: number, at: { readonly x: number; readonly y: number }, scale: number, size: { readonly w: number; readonly h: number }): HTMLElement {
  const s = still(source, view, i);
  s.el.style.width = `${size.w}px`;
  s.el.style.height = `${size.h}px`;
  s.plane.style.transform = `scale(${scale}) translate(${-at.x}px,${-at.y}px)`;
  return s.el;
}

/** A frame that turns from slide to slide, keeping each page it loaded, and shows a slide whole until its reader looks closer. */
export class SlideFrame {
  readonly el: HTMLElement;
  /** Lies over the slide exactly, in the slide's own units: what is drawn over a slide (a comment's region) goes here. */
  readonly over: SVGSVGElement;
  private readonly shell: Shell;
  private readonly pages = new Map<number, HTMLIFrameElement>();
  private readonly loaded = new Set<number>();
  private at = 0;
  private readonly slide: Size;
  private look: Look;
  private room: Size | undefined;

  constructor(source: string, private readonly view: BundleView) {
    this.slide = sizeOf(view);
    this.look = wholeSlide(this.slide);
    this.shell = shell(source, view, 0);
    this.el = this.shell.el;
    this.over = document.createElementNS(SVG, 'svg');
    this.over.setAttribute('class', 'v-slide-over');
    this.over.setAttribute('viewBox', `0 0 ${view.width} ${view.deck!.slideHeight}`);
    this.el.appendChild(this.over);
    fit(this.el, (room) => {
      this.room = room;
      this.lay();
    });
  }

  get zoomed(): boolean {
    return this.look.zoom > 1;
  }

  /** Zooms by `by` and carries what was at `from` to `to`, in the window's pixels. */
  move(by: number, from: { readonly x: number; readonly y: number }, to: { readonly x: number; readonly y: number }): void {
    if (!this.room) return;
    const r = this.el.getBoundingClientRect();
    this.look = moveLook(this.look, this.slide, this.room, by, { x: from.x - r.left, y: from.y - r.top }, { x: to.x - r.left, y: to.y - r.top });
    this.lay();
  }

  private lay(): void {
    if (!this.room) return;
    const { x, y, scale } = place(this.shell, this.slide, this.look, this.room);
    Object.assign(this.over.style, { left: `${x}px`, top: `${y}px`, width: `${this.slide.w * scale}px`, height: `${this.slide.h * scale}px` });
  }

  /** Shows slide `i`, whole when it is another one; `ahead` loads the slides on either side too. */
  turn(i: number, ahead: boolean): HTMLElement {
    if (i !== this.at && this.zoomed) {
      this.look = wholeSlide(this.slide);
      this.lay();
    }
    this.at = i;
    aim(this.shell, this.view, i);
    for (const k of ahead ? [i, i + 1, i - 1] : [i]) this.page(k);
    this.reveal();
    return this.el;
  }

  /** Loads the slide's page, once; a slide with none has only its picture. */
  private page(i: number): void {
    const live = liveOf(this.view, i);
    if (!live || this.pages.has(i)) return;
    const page = livePage(live, this.view.deck!.slides[i]!.title, this.view);
    page.style.visibility = 'hidden';
    const done = (): void => {
      this.loaded.add(i);
      if (i === this.at) this.reveal();
    };
    page.addEventListener('load', done, { once: true });
    page.addEventListener('error', done, { once: true });
    this.pages.set(i, page);
    this.shell.plane.appendChild(page);
  }

  /** Shows the slide's page once it has loaded; until then the page shown stays, over a picture already turned. */
  private reveal(): void {
    if (this.pages.has(this.at) && !this.loaded.has(this.at)) return;
    for (const [k, page] of this.pages) page.style.visibility = k === this.at ? 'visible' : 'hidden';
  }
}

/**
 * An HTML slide's own page over its picture (VAN-3033): in a frame that
 * runs nothing, holds no access of the reader's, and takes no pointer. It
 * is written at the slide's own size, in CSS pixels, and scaled to the part
 * of the slide it fills. The picture under it shows until the page loads,
 * and wherever the page cannot.
 */
function livePage(live: LiveSlide, title: string, view: BundleView): HTMLIFrameElement {
  const page = document.createElement('iframe');
  page.className = 'v-slide-live';
  page.setAttribute('sandbox', '');
  page.setAttribute('referrerpolicy', 'no-referrer');
  page.setAttribute('tabindex', '-1');
  page.title = title;
  page.style.width = `${view.width}px`;
  page.style.height = `${view.deck!.slideHeight}px`;
  page.style.transform = `translate(${live.x}px,${live.y}px) scale(${live.w / view.width})`;
  page.src = live.src;
  return page;
}
