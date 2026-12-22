/**
 * The frames a deck's slides show in (VAN-3033). Each shows one slide of
 * the stacked picture by reference to it, its inner viewport the slide, so
 * the deck's pictures load once however many frames show them. An HTML
 * slide shows its own page live over its picture.
 *
 * The stage keeps one frame and turns it: the picture's window moves, and
 * a slide's page, once loaded, stays loaded beside the others. The page
 * shown stays until the next one has loaded, and the slides on either
 * side load ahead, so a turn never shows an empty frame.
 */
import type { BundleView, LiveSlide } from './bundle.ts';

const SVG = 'http://www.w3.org/2000/svg';

/** A slide whose page has a place the hub serves. */
const liveOf = (view: BundleView, i: number): LiveSlide | undefined => {
  const live = view.deck!.slides[i]?.live;
  return live && /^(\/|https?:)/.test(live.src) ? live : undefined;
};

/** The frame's outer picture and its window on the stacked one, aimed at slide `i`. */
function shell(source: string, view: BundleView, i: number): SVGSVGElement {
  const w = String(view.width), hgt = String(view.deck!.slideHeight);
  const svg = document.createElementNS(SVG, 'svg');
  svg.setAttribute('viewBox', `0 0 ${w} ${hgt}`);
  svg.setAttribute('preserveAspectRatio', 'xMidYMid meet');
  svg.setAttribute('role', 'img');
  const slide = document.createElementNS(SVG, 'svg');
  slide.setAttribute('width', w);
  slide.setAttribute('height', hgt);
  const use = document.createElementNS(SVG, 'use');
  use.setAttribute('href', `#${source}`);
  slide.appendChild(use);
  svg.appendChild(slide);
  return aim(svg, view, i);
}

function aim(svg: SVGSVGElement, view: BundleView, i: number): SVGSVGElement {
  svg.setAttribute('aria-label', view.deck!.slides[i]!.title);
  svg.firstElementChild!.setAttribute('viewBox', slideBox(view, i));
  return svg;
}

/** The part of the stacked picture one slide takes, as a viewBox. */
export function slideBox(view: BundleView, i: number): string {
  return `0 ${view.deck!.slides[i]!.top} ${view.width} ${view.deck!.slideHeight}`;
}

/** A frame that shows one slide and never turns: a thumbnail. */
export function frame(source: string, view: BundleView, i: number): SVGSVGElement {
  const svg = shell(source, view, i);
  const live = liveOf(view, i);
  if (live) svg.appendChild(liveSlide(live, view.deck!.slides[i]!.title, view.width, view.deck!.slideHeight));
  return svg;
}

/** A frame that turns from slide to slide, keeping each page it loaded. */
export class SlideFrame {
  readonly el: SVGSVGElement;
  private readonly pages = new Map<number, SVGForeignObjectElement>();
  private readonly loaded = new Set<number>();
  private at = 0;

  constructor(source: string, private readonly view: BundleView) {
    this.el = shell(source, view, 0);
  }

  /** Shows slide `i`; `ahead` loads the slides on either side too. */
  turn(i: number, ahead: boolean): SVGSVGElement {
    this.at = i;
    aim(this.el, this.view, i);
    for (const k of ahead ? [i, i + 1, i - 1] : [i]) this.page(k);
    this.reveal();
    return this.el;
  }

  /** The slide's page, loading once; undefined for a slide with none. */
  private page(i: number): SVGForeignObjectElement | undefined {
    const live = liveOf(this.view, i);
    if (!live) return undefined;
    let fo = this.pages.get(i);
    if (!fo) {
      fo = liveSlide(live, this.view.deck!.slides[i]!.title, this.view.width, this.view.deck!.slideHeight);
      fo.setAttribute('visibility', 'hidden');
      const done = (): void => {
        this.loaded.add(i);
        if (i === this.at) this.reveal();
      };
      fo.firstElementChild!.addEventListener('load', done, { once: true });
      fo.firstElementChild!.addEventListener('error', done, { once: true });
      this.pages.set(i, fo);
      this.el.appendChild(fo);
    }
    return fo;
  }

  /** Shows the slide's page once it has loaded; until then the page shown stays, over a picture already turned. */
  private reveal(): void {
    const has = this.pages.has(this.at);
    if (has && !this.loaded.has(this.at)) return;
    for (const [k, fo] of this.pages) fo.setAttribute('visibility', k === this.at ? 'visible' : 'hidden');
  }
}

/**
 * An HTML slide's own page over its picture (VAN-3033): in a frame that
 * runs nothing, holds no access of the reader's, and takes no pointer, at
 * the slide's own size and scaled with the frame, so what is drawn over
 * it (a comment's region) still shows. The picture under it shows until
 * the page loads, and wherever the page cannot.
 */
function liveSlide(live: LiveSlide, title: string, width: number, height: number): SVGForeignObjectElement {
  const fo = document.createElementNS(SVG, 'foreignObject');
  for (const [k, v] of [['x', live.x], ['y', live.y], ['width', live.w], ['height', live.h]] as const) fo.setAttribute(k, String(v));
  const frame = document.createElement('iframe');
  frame.className = 'v-slide-live';
  frame.setAttribute('sandbox', '');
  frame.setAttribute('referrerpolicy', 'no-referrer');
  frame.setAttribute('tabindex', '-1');
  frame.title = title;
  // An HTML slide is written at the slide's own size, in CSS pixels.
  frame.style.width = `${width}px`;
  frame.style.height = `${height}px`;
  frame.style.transform = `scale(${live.w / width})`;
  frame.src = live.src;
  fo.appendChild(frame);
  return fo;
}
