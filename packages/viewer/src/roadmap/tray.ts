/**
 * The tray of work with no date (VAN-3053): open items not begun, with no
 * forecast and no plan, wait here instead of standing on today. A person
 * who writes the kind drags one onto a lane's track, and the day it lands
 * on becomes its plan's start, a week its end. A plan is never proof and
 * never a status (VAN-3009). Pointer events, so a finger drags as a mouse
 * does; a click opens the item. It is a menu in the bottom bar, so a
 * plan with many undated items never pushes the timeline down.
 */
import { dayText, type RoadmapItem } from '@vantage/layout/core';
import { h } from '../dom.ts';
import { menu } from './menu.ts';

/** Days a dropped item's plan runs, its start included. */
const PLAN_DAYS = 7;

/** Pixels a pointer moves before a press becomes a drag. */
const SLOP = 4;

export interface TrayHost {
  item(key: string): void;
  /** Sets an item's plan; none when the reader may not write it. */
  date?(key: string, start: string, end: string): void;
}

/** Where on the grid a day sits: the track under a point, and the day there. */
export type DayAt = (x: number, y: number) => number | undefined;

export function renderTray(items: readonly RoadmapItem[], host: TrayHost, dayAt: DayAt): HTMLElement {
  const m = menu('rm-tray', 'Not dated', items.length);
  m.el.setAttribute('aria-label', 'Not dated yet');
  m.list.appendChild(h('p', 'rm-menu-note', host.date ? 'Drag one onto a lane to plan it.' : 'Open one to give it a date.'));
  for (const i of items) m.list.appendChild(chip(i, host, dayAt, () => (m.el.open = false)));
  return m.el;
}

function chip(i: RoadmapItem, host: TrayHost, dayAt: DayAt, away: () => void): HTMLElement {
  const b = h('button', 'rm-chip');
  b.type = 'button';
  b.title = `${i.key} ${i.title}: ${i.stateText}`;
  b.append(h('b', undefined, i.key), h('span', undefined, i.short ?? i.title));
  const date = host.date;
  if (!date) {
    b.addEventListener('click', () => host.item(i.key));
    return b;
  }
  b.style.touchAction = 'none';
  b.addEventListener('pointerdown', (e) => {
    const from = { x: e.clientX, y: e.clientY };
    let ghost: HTMLElement | undefined;
    b.setPointerCapture(e.pointerId);
    const move = (m: PointerEvent): void => {
      if (!ghost && Math.hypot(m.clientX - from.x, m.clientY - from.y) < SLOP) return;
      if (!ghost) away();
      ghost ??= document.body.appendChild(Object.assign(b.cloneNode(true) as HTMLElement, { className: 'rm-chip rm-ghost' }));
      ghost.style.left = `${m.clientX + 8}px`;
      ghost.style.top = `${m.clientY + 8}px`;
      const d = dayAt(m.clientX, m.clientY);
      ghost.dataset['day'] = d === undefined ? '' : dayText(d);
    };
    const up = (u: PointerEvent): void => {
      b.removeEventListener('pointermove', move);
      b.removeEventListener('pointerup', up);
      b.removeEventListener('pointercancel', up);
      if (!ghost) return host.item(i.key);
      ghost.remove();
      const d = u.type === 'pointerup' ? dayAt(u.clientX, u.clientY) : undefined;
      if (d !== undefined) date(i.key, dayText(d), dayText(d + PLAN_DAYS - 1));
    };
    b.addEventListener('pointermove', move);
    b.addEventListener('pointerup', up);
    b.addEventListener('pointercancel', up);
  });
  return b;
}
