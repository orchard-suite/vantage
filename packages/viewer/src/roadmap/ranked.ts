/**
 * The Ranked look (VAN-3166 point 9): each program's open work as one list
 * in its one order, for sorting a long backlog, grouped by horizon. Each
 * row says its size, its time, what it waits on, how many it frees, and
 * when it likely starts; rails at the left join an item to what it waits
 * on, red where the item is ranked ahead of what it waits on.
 */
import { minutesText, timeText, type ScheduleCard, type ScheduleData, type ScheduleProgram } from '@vantage/layout/core';
import { h } from '../dom.ts';
import { matches } from './schedule.ts';

/** A row's height, which the rails are drawn against. */
export const ROW = 44;
/** The width each rail takes, side by side. */
const RAIL = 8;
/** The most rails drawn beside one list. */
const RAILS_MAX = 12;

export interface RankedHost {
  readonly data: ScheduleData;
  readonly program?: string;
  readonly words?: string;
  open(key: string): void;
}

export function renderRanked(host: RankedHost): HTMLElement {
  const el = h('div', 'rk');
  const shown = host.data.programs.filter((p) => (!host.program || p.id === host.program) && p.order.length);
  if (!shown.length) return h('p', 'rm-none', 'No program here has open work.');
  for (const p of shown) el.appendChild(programList(host, p));
  return el;
}

/** The rails beside a list: one per wait between two rows drawn, red where the waiting row comes first. */
export function railsOf(rows: readonly ScheduleCard[]): { readonly from: number; readonly to: number; readonly ahead: boolean }[] {
  const at = new Map(rows.map((r, i) => [r.key, i]));
  const out: { from: number; to: number; ahead: boolean }[] = [];
  rows.forEach((r, i) => {
    for (const w of r.waitsOn) {
      const j = at.get(w);
      if (j !== undefined) out.push({ from: i, to: j, ahead: j > i });
    }
  });
  return out;
}

function programList(host: RankedHost, p: ScheduleProgram): HTMLElement {
  const sec = h('section', 'rk-prog');
  const rows = p.order.map((k) => p.cards[k]).filter((c): c is ScheduleCard => c !== undefined && matches(host.words, c.key, c.title));
  const head = h('div', 'rk-head');
  head.append(h('b', undefined, p.name), h('span', 'sc-sum', `${p.open} open${p.more ? `, the first ${p.order.length} in order` : ''}`));
  sec.appendChild(head);
  const table = h('div', 'rk-table');
  table.setAttribute('role', 'table');
  const cols = h('div', 'rk-row rk-cols');
  cols.setAttribute('role', 'row');
  for (const c of ['', '#', 'Item', 'Size', 'Time', 'Before', 'Frees', 'Starts']) cols.appendChild(h('span', undefined, c));
  table.appendChild(cols);
  const rails = railsOf(rows).slice(0, RAILS_MAX);
  let horizon: string | undefined;
  let y = 0;
  const ys: number[] = [];
  for (const c of rows) {
    if (c.horizon !== horizon) {
      horizon = c.horizon;
      table.appendChild(h('div', 'rk-group', horizon ? capital(horizon) : 'No horizon'));
      y += ROW / 2;
    }
    ys.push(y + ROW / 2);
    y += ROW;
    table.appendChild(row(host, c));
  }
  if (rails.length) {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('class', 'rk-rails');
    svg.setAttribute('width', String(RAIL * (rails.length + 1)));
    svg.setAttribute('height', String(y));
    rails.forEach((r, n) => {
      const x = RAIL * (n + 1);
      const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
      path.setAttribute('d', `M ${RAIL * rails.length + 4} ${ys[r.from]} H ${x} V ${ys[r.to]} H ${RAIL * rails.length + 4}`);
      if (r.ahead) path.setAttribute('class', 'ahead');
      svg.appendChild(path);
    });
    table.style.setProperty('--rk-rails', `${RAIL * (rails.length + 1)}px`);
    table.appendChild(svg);
  }
  sec.appendChild(table);
  if (rails.some((r) => r.ahead)) sec.appendChild(h('p', 'rk-note bad', 'A red rail: an item is ranked ahead of what it waits on. Move it below, or move what it waits on up.'));
  return sec;
}

function row(host: RankedHost, c: ScheduleCard): HTMLElement {
  const el = h('div', `rk-row${c.critical ? ' crit' : ''}${c.live ? ' live' : ''}`);
  el.setAttribute('role', 'row');
  el.tabIndex = 0;
  el.dataset['key'] = c.key;
  const item = h('span', 'rk-item');
  item.append(h('span', 'rm-key', c.key), h('b', undefined, c.short ?? c.title));
  const said = [...(c.live ? ['at work now'] : []), ...(c.critical ? ['critical'] : []), ...(c.says ?? [])];
  if (said.length) item.appendChild(h('span', 'rk-said', said.join(' · ')));
  el.append(h('span'), h('span', 'rk-rank', String(c.rank)), item, h('span', undefined, c.size ?? 'none'), h('span', undefined, timeText(c.time)), h('span', c.waitsOn.length ? 'waits' : undefined, c.waitsOn.length ? c.waitsOn.join(', ') : 'nothing'), h('span', undefined, String(c.frees)), h('span', undefined, c.live ? 'now' : c.start < 1 ? 'next' : `in ${minutesText(c.start)}`));
  el.addEventListener('click', () => host.open(c.key));
  el.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') host.open(c.key);
  });
  return el;
}

const capital = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);
