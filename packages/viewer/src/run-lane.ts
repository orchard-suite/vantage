/**
 * Draws one lane of runs (VAN-5059 point 8), as `runLane` placed it: the
 * one drawer Today, Builders, and an item share. Each bar is a link to its
 * run's page, or, where the page opens its own card, a button the page
 * binds.
 */
import { RULES } from '@vantage/layout/style';
import type { LaneMark, RunLaneLayout } from '@vantage/layout/run-lane';
import { h } from './dom.ts';

export interface RunLaneDraw {
  /** The lane's width in pixels. */
  readonly width: number;
  /** A page that opens its own card for a bar binds it here; the bar is then a button, not a link. */
  readonly bind?: (el: HTMLElement, mark: LaneMark) => void;
  /** Classes the page adds to the lane, for where it sits. */
  readonly cls?: string;
}

const px = (n: number): string => `${Math.round(n)}px`;

export function drawRunLane(lane: RunLaneLayout, o: RunLaneDraw): HTMLElement {
  const k = RULES.roadmap.runLane;
  const el = h('div', `rl${o.cls ? ` ${o.cls}` : ''}`);
  el.style.width = px(o.width);
  el.style.height = px(lane.height);
  for (const m of lane.marks) {
    const bar = o.bind || !m.run.href ? h('button', 'rl-run') : h('a', 'rl-run');
    if (bar instanceof HTMLButtonElement) bar.type = 'button';
    else if (bar instanceof HTMLAnchorElement && m.run.href) bar.href = m.run.href;
    bar.dataset['run'] = m.run.id;
    bar.dataset['state'] = m.run.state;
    bar.setAttribute('aria-label', m.label);
    bar.title = m.label;
    bar.style.left = px(m.left);
    bar.style.width = px(m.width);
    bar.style.top = px(k.pad + m.row * k.row);
    bar.append(h('i'), h('span', undefined, m.titled ? m.run.title : ''));
    bar.lastElementChild?.setAttribute('aria-hidden', 'true');
    o.bind?.(bar, m);
    el.appendChild(bar);
  }
  return el;
}
