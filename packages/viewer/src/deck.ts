/**
 * A deck in its own slide view (VAN-3033), as slide software shows one:
 * one slide at a time, fitted whole, with a strip of every slide beside it
 * (under it on a phone), the slide's number, and buttons, arrow keys, and a
 * swipe to move; under the slide, the presenter's panel (deck-notes.ts). A deck never sits on the diagram canvas. The hub sends the
 * slides as one stacked picture; each frame here shows one slide of it by
 * reference, so the deck's pictures load once however many frames show it.
 * An HTML slide shows its own page live over its picture.
 */
import type { BundleView, LiveSlide } from './bundle.ts';
import { h, iconButton } from './dom.ts';
import { SpeakerPanel } from './deck-notes.ts';

const SVG = 'http://www.w3.org/2000/svg';
/** How far a finger moves sideways before a swipe turns the slide. */
const SWIPE = 40;
/** The keys slide software turns slides with, a presenter's clicker among them (it sends Page Up and Page Down). */
const TURNS: Readonly<Record<string, 1 | -1 | 'first' | 'last'>> = { ArrowRight: 1, ArrowDown: 1, PageDown: 1, ' ': 1, ArrowLeft: -1, ArrowUp: -1, PageUp: -1, Home: 'first', End: 'last' };

export interface SlideHost {
  readonly area: HTMLElement;
  readonly root: HTMLElement;
  /** The slide changed: the view card shows its notes, and the route names it. */
  changed(slide: string): void;
}

let decks = 0;

/** The part of the stacked picture one slide takes, as a viewBox. */
export function slideBox(view: BundleView, i: number): string {
  return `0 ${view.deck!.slides[i]!.top} ${view.width} ${view.deck!.slideHeight}`;
}

/** A slide a route names, by its id or its number from 1; undefined when the deck has none such. */
export function slideAt(view: BundleView, slide: string): number | undefined {
  const slides = view.deck?.slides ?? [];
  const i = /^\d+$/.test(slide) ? Number(slide) - 1 : slides.findIndex((s) => s.id === slide);
  return i >= 0 && i < slides.length ? i : undefined;
}

/** A frame showing one slide of the stacked picture, drawn by reference to it; its inner viewport is the slide, so nothing of the next one shows. */
function frame(source: string, view: BundleView, i: number): SVGSVGElement {
  const s = view.deck!.slides[i]!;
  const w = String(view.width), hgt = String(view.deck!.slideHeight);
  const svg = document.createElementNS(SVG, 'svg');
  svg.setAttribute('viewBox', `0 0 ${w} ${hgt}`);
  svg.setAttribute('preserveAspectRatio', 'xMidYMid meet');
  svg.setAttribute('role', 'img');
  svg.setAttribute('aria-label', s.title);
  const slide = document.createElementNS(SVG, 'svg');
  slide.setAttribute('width', w);
  slide.setAttribute('height', hgt);
  slide.setAttribute('viewBox', slideBox(view, i));
  const use = document.createElementNS(SVG, 'use');
  use.setAttribute('href', `#${source}`);
  slide.appendChild(use);
  svg.appendChild(slide);
  if (s.live && /^(\/|https?:)/.test(s.live.src)) svg.appendChild(liveSlide(s.live, s.title, view.width, view.deck!.slideHeight));
  return svg;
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

export class SlideShow {
  readonly el = h('div', 'v-slides');
  private readonly source = h('div', 'v-slides-src');
  private readonly stage = h('div', 'v-slides-stage');
  private readonly strip = h('ol', 'v-slides-strip');
  private readonly count = h('span', 'v-slides-count');
  private readonly prev: HTMLButtonElement;
  private readonly next: HTMLButtonElement;
  private readonly speaker = new SpeakerPanel(() => this.step(1));
  private view: BundleView | undefined;
  private drawn = '';
  private at = 0;
  private id = '';

  constructor(private readonly host: SlideHost) {
    this.prev = iconButton('prev', 'Previous slide', () => this.step(-1), 'v-btn v-icon-btn');
    this.next = iconButton('next', 'Next slide', () => this.step(1), 'v-btn v-icon-btn');
    const bar = h('div', 'v-slides-bar');
    bar.append(this.prev, this.count, this.next, h('span', 'v-sep'), this.speaker.toggle);
    const main = h('div', 'v-slides-main');
    main.append(this.stage, bar, this.speaker.el);
    this.strip.setAttribute('aria-label', 'Slides');
    this.el.append(this.strip, main, this.source);
    this.el.setAttribute('aria-roledescription', 'slide view');
    let x0 = 0;
    this.stage.addEventListener('touchstart', (e) => (x0 = e.touches[0]?.clientX ?? 0), { passive: true });
    this.stage.addEventListener('touchend', (e) => {
      const dx = (e.changedTouches[0]?.clientX ?? x0) - x0;
      if (Math.abs(dx) > SWIPE) this.step(dx < 0 ? 1 : -1);
    });
    host.area.appendChild(this.el);
  }

  get open(): boolean {
    return this.view !== undefined;
  }

  /** The slide shown, from 0. */
  get index(): number {
    return this.at;
  }

  /** Shows a deck, or leaves the slide view for any other view. The picture may arrive after the view: show it again then. */
  show(view: BundleView | undefined): void {
    const deck = view?.deck && view.kind === 'deck' ? view : undefined;
    this.host.root.classList.toggle('v-slideshow', deck !== undefined);
    if (!deck) {
      this.view = undefined;
      this.speaker.stop();
      return;
    }
    const same = this.view?.id === deck.id;
    this.view = deck;
    if (!same) this.at = 0;
    if (deck.svg && deck.svg !== this.drawn) this.draw(deck);
    this.at = Math.min(this.at, deck.deck!.slides.length - 1);
    this.go(this.at);
  }

  /** Turns to a slide by its id or its number, as a route names it. */
  goTo(slide: string | undefined): void {
    const i = this.view && slide !== undefined ? slideAt(this.view, slide) : undefined;
    if (i !== undefined) this.go(i);
  }

  /** One slide on or back; false at either end, so present mode moves to the next view. */
  step(d: 1 | -1): boolean {
    const n = this.view?.deck?.slides.length ?? 0;
    if (!n || this.at + d < 0 || this.at + d >= n) return false;
    this.go(this.at + d);
    return true;
  }

  /** Turns the slide a key asks for; false for a key that turns none. `step` moves one slide, and on past the deck's end while presenting. */
  key(e: KeyboardEvent, step: (d: 1 | -1) => void): boolean {
    const turn = TURNS[e.key];
    const n = this.view?.deck?.slides.length ?? 0;
    // Space on a button or a link presses it.
    if (!n || turn === undefined || (e.key === ' ' && e.target instanceof Element && e.target.closest('button,a'))) return false;
    e.preventDefault();
    if (turn === 'first' || turn === 'last') this.go(turn === 'first' ? 0 : n - 1);
    else step(turn);
    return true;
  }

  /** The speaker's notes of the slide shown. */
  notes(): string | undefined {
    return this.view?.deck?.slides[this.at]?.notes;
  }

  private draw(view: BundleView): void {
    this.drawn = view.svg;
    this.id = `v-deck-${++decks}`;
    this.source.innerHTML = view.svg;
    this.source.querySelector('svg')?.setAttribute('id', this.id);
    this.stage.replaceChildren();
    this.strip.replaceChildren();
    // A thumbnail draws only once it scrolls into sight, so a long deck opens at once.
    const seen = new IntersectionObserver((entries) => {
      for (const e of entries) {
        if (!e.isIntersecting) continue;
        const li = e.target as HTMLElement;
        seen.unobserve(li);
        li.querySelector('.v-slides-thumb')?.appendChild(frame(this.id, view, Number(li.dataset['i'])));
      }
    }, { root: this.strip, rootMargin: '200px' });
    view.deck!.slides.forEach((s, i) => {
      const li = h('li');
      li.dataset['i'] = String(i);
      const b = h('button', 'v-slides-pick');
      b.type = 'button';
      b.title = `${i + 1}. ${s.title}`;
      b.append(h('span', 'v-slides-n', String(i + 1)), h('span', 'v-slides-thumb'));
      b.addEventListener('click', () => this.go(i));
      li.appendChild(b);
      this.strip.appendChild(li);
      seen.observe(li);
    });
  }

  private go(i: number): void {
    const view = this.view;
    const slides = view?.deck?.slides;
    if (!view || !slides?.length || !this.drawn) return;
    this.at = i;
    this.stage.replaceChildren(frame(this.id, view, i));
    this.count.textContent = `${i + 1} / ${slides.length}`;
    this.prev.disabled = i === 0;
    this.next.disabled = i === slides.length - 1;
    this.strip.querySelectorAll('.v-slides-pick').forEach((b, k) => b.setAttribute('aria-current', String(k === i)));
    this.strip.children[i]?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    const after = slides[i + 1];
    this.speaker.show(slides[i]!.notes, after ? frame(this.id, view, i + 1) : undefined, after?.title);
    this.host.changed(slides[i]!.id);
  }
}
