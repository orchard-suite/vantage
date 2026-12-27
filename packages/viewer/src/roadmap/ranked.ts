/**
 * The Ranked look (VAN-3166 point 9): each program's open work as one list
 * in its lineup, for sorting a long backlog, grouped by horizon. Each
 * row says its size, its time, what it waits on, how many it frees, and
 * when it likely starts; rails at the left join an item to what it waits
 * on, red where the item is ranked ahead of what it waits on. It is a work
 * kind's backlog too (VAN-3168): on a kind's Work tab it shows that kind's
 * items, and a person who may order them drags a row to its place.
 */
import { minutesText, timeText, type ScheduleCard, type ScheduleData, type ScheduleProgram } from '@vantage/layout/core';
import type { Place } from './source.ts';
import { h } from '../dom.ts';
import { pickBox, type Picks } from './pick.ts';
import { matches, type Find } from './schedule.ts';

/** A row's height, which the rails are drawn against. */
export const ROW = 44;
/** The width each rail takes, side by side. */
const RAIL = 8;
/** The most rails drawn beside one list. */
const RAILS_MAX = 12;

export interface RankedHost {
  readonly data: ScheduleData;
  readonly program?: string;
  readonly words?: Find;
  /** The page's picks, when the reader may act on many items. */
  readonly picks?: Picks;
  /** Only cards of this kind, by address: a kind's Work tab shows its own items. */
  readonly kind?: string;
  open(key: string): void;
  /** Puts a row in its place beside the row it was dropped by, in the same horizon; none when the reader may not order. */
  place?(key: string, place: Place): void;
}

export function renderRanked(host: RankedHost): HTMLElement {
  const el = h('div', 'rk');
  const shown = host.data.programs.filter((p) => (!host.program || p.id === host.program) && rowsOf(host, p).length);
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

/** A program's rows in its lineup: the reader's words, and on a kind's tab only that kind. */
const rowsOf = (host: RankedHost, p: ScheduleProgram): ScheduleCard[] =>
  p.order.map((k) => p.cards[k]).filter((c): c is ScheduleCard => c !== undefined && (!host.kind || c.kind === host.kind) && matches(host.words, c.key, c.title));

function programList(host: RankedHost, p: ScheduleProgram): HTMLElement {
  const sec = h('section', 'rk-prog');
  const rows = rowsOf(host, p);
  const head = h('div', 'rk-head');
  head.append(h('b', undefined, p.name), h('span', 'sc-sum', host.kind ? `${rows.length} open here, ranked among the program's ${p.open}` : `${p.open} open${p.more ? `, the first ${p.order.length} in order` : ''}`));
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
    table.appendChild(row(host, c, p));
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

function row(host: RankedHost, c: ScheduleCard, p: ScheduleProgram): HTMLElement {
  const el = h('div', `rk-row${c.critical ? ' crit' : ''}${c.live ? ' live' : ''}`);
  el.setAttribute('role', 'row');
  el.tabIndex = 0;
  el.dataset['key'] = c.key;
  const item = h('span', 'rk-item');
  item.append(h('span', 'rm-key', c.key), h('b', undefined, c.short ?? c.title));
  const said = [...(c.live ? ['at work now'] : []), ...(c.critical ? ['critical'] : []), ...(c.says ?? [])];
  if (said.length) item.appendChild(h('span', 'rk-said', said.join(' · ')));
  const rank = h('span', 'rk-rank', String(c.rank));
  if (host.picks) rank.prepend(pickBox(c.key, host.picks));
  el.append(h('span'), rank, item, h('span', undefined, c.size ?? 'none'), h('span', undefined, timeText(c.time)), h('span', c.waitsOn.length ? 'waits' : undefined, c.waitsOn.length ? c.waitsOn.join(', ') : 'nothing'), h('span', undefined, String(c.frees)), h('span', undefined, c.live ? 'now' : c.start < 1 ? 'next' : `in ${minutesText(c.start)}`));
  el.addEventListener('click', () => host.open(c.key));
  el.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') host.open(c.key);
  });
  if (host.place) orderable(el, c, p, host.place);
  return el;
}

/** The key a row drag carries. */
const DRAGGED = 'application/x-vantage-key';

/** A row a person drags to its place: dropped on the top half of a row it goes before it, on the bottom half after. A row of another horizon takes no drop: only a plan moves work between them (VAN-3211). */
function orderable(el: HTMLElement, c: ScheduleCard, p: ScheduleProgram, place: NonNullable<RankedHost['place']>): void {
  el.draggable = true;
  const half = (e: DragEvent): 'before' | 'after' => (e.offsetY < el.offsetHeight / 2 ? 'before' : 'after');
  const clear = (): void => el.classList.remove('drop-before', 'drop-after');
  el.addEventListener('dragstart', (e) => {
    e.dataTransfer?.setData(DRAGGED, c.key);
    if (e.dataTransfer) e.dataTransfer.effectAllowed = 'move';
  });
  el.addEventListener('dragover', (e) => {
    if (!e.dataTransfer?.types.includes(DRAGGED)) return;
    e.preventDefault();
    clear();
    el.classList.add(`drop-${half(e)}`);
  });
  el.addEventListener('dragleave', clear);
  el.addEventListener('drop', (e) => {
    const key = e.dataTransfer?.getData(DRAGGED);
    clear();
    if (!key || key === c.key || (p.cards[key]?.horizon ?? '') !== (c.horizon ?? '')) return;
    e.preventDefault();
    place(key, half(e) === 'before' ? { before: c.key } : { after: c.key });
  });
}

const capital = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);
