/**
 * The navigator under the timeline (VAN-3053): the whole range in one
 * strip, each week shaded by how much work stands in it, and a window over
 * the stretch in view. Pressing or dragging on it moves the timeline
 * there; its two buttons zoom between the scales, which stay a week, a
 * month, or a quarter (VAN-3036). It follows the timeline as it scrolls.
 */
import type { OutcomeLane } from '@vantage/layout/core';
import { h } from '../dom.ts';

/** Days in one stretch of the strip. */
const BIN = 7;

export interface NavigatorHost {
  readonly start: number;
  readonly end: number;
  readonly lanes: readonly OutcomeLane[];
  /** The scroller the timeline sits in, and the width of its pinned names. */
  readonly scroller: HTMLElement;
  name(): number;
  /** The timeline's width in pixels. */
  readonly width: number;
  /** Steps the scale: -1 shows more days, 1 fewer; none at the end of the scales. */
  zoom(step: -1 | 1): void;
  readonly wider: boolean;
  readonly closer: boolean;
}

/** One listener on a scroller at a time: a new draw takes over from the last. */
const following = new WeakMap<HTMLElement, AbortController>();

export function renderNavigator(host: NavigatorHost): HTMLElement {
  const nav = h('div', 'rm-nav');
  nav.setAttribute('aria-label', 'Navigator');
  const strip = h('div', 'rm-nav-strip');
  const days = host.end - host.start;
  const bins = Math.max(1, Math.ceil(days / BIN));
  const load = Array.from({ length: bins }, () => 0);
  for (const l of host.lanes) {
    for (const b of l.bars) {
      const from = Math.max(0, Math.floor((b.span.start - host.start) / BIN));
      const to = Math.min(bins - 1, Math.floor((b.span.end - 1 - host.start) / BIN));
      for (let k = from; k <= to; k++) load[k]!++;
    }
  }
  const most = Math.max(1, ...load);
  for (const n of load) {
    const bar = strip.appendChild(h('i'));
    bar.style.opacity = String(n ? 0.25 + (0.75 * n) / most : 0);
  }
  const view = strip.appendChild(h('span', 'rm-nav-view'));
  const place = (): void => {
    const s = host.scroller;
    const track = Math.max(1, s.clientWidth - host.name());
    nav.style.width = `${s.clientWidth}px`;
    view.style.left = `${(100 * s.scrollLeft) / host.width}%`;
    view.style.width = `${Math.min(100, (100 * track) / host.width)}%`;
  };
  const go = (clientX: number): void => {
    const r = strip.getBoundingClientRect();
    const share = Math.min(1, Math.max(0, (clientX - r.left) / r.width));
    const track = host.scroller.clientWidth - host.name();
    host.scroller.scrollLeft = share * host.width - track / 2;
  };
  strip.addEventListener('pointerdown', (e) => {
    strip.setPointerCapture(e.pointerId);
    go(e.clientX);
    // Held until the drag ends: a timeline drawn again under it would take the strip away.
    host.scroller.dataset['drag'] = '1';
    const move = (m: PointerEvent): void => go(m.clientX);
    const up = (): void => {
      strip.removeEventListener('pointermove', move);
      strip.removeEventListener('pointerup', up);
      strip.removeEventListener('pointercancel', up);
      delete host.scroller.dataset['drag'];
      host.scroller.dispatchEvent(new Event('scroll'));
    };
    strip.addEventListener('pointermove', move);
    strip.addEventListener('pointerup', up);
    strip.addEventListener('pointercancel', up);
  });
  const zoom = (label: string, text: string, step: -1 | 1, on: boolean): HTMLButtonElement => {
    const b = h('button', 'rm-nav-zoom', text);
    b.type = 'button';
    b.setAttribute('aria-label', label);
    b.disabled = !on;
    b.addEventListener('click', () => host.zoom(step));
    return b;
  };
  nav.append(zoom('Show more days', '−', -1, host.wider), strip, zoom('Show fewer days', '+', 1, host.closer));
  following.get(host.scroller)?.abort();
  const stop = new AbortController();
  following.set(host.scroller, stop);
  host.scroller.addEventListener('scroll', place, { passive: true, signal: stop.signal });
  requestAnimationFrame(place);
  return nav;
}
