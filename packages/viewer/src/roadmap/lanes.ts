/**
 * The lanes look: one column per lane, open items as cards in their place,
 * done and parked folded into a shelf the reader opens. On a phone the
 * columns become pages swiped between, with a tab per lane. A person who
 * writes the workspace drags a card to its place in its lane; the item's
 * sheet moves it from the keyboard or a phone. Each is one put with a place.
 * A lane is a horizon, which only a plan changes (VAN-3211), so a card
 * dropped in another lane stays where it was.
 */
import { dayIn, finishWords, isOpen, proofWords, toneOf, type RoadmapData, type RoadmapItem } from '@vantage/layout/core';
import { h } from '../dom.ts';
import { pickBox, type Picks } from './pick.ts';
import type { Place } from './source.ts';

export interface LanesHost {
  readonly data: RoadmapData;
  /** Shelves the reader opened, by lane id. */
  readonly shelves: Set<string>;
  /** The page's picks, when cards carry a box for its acts on many items. */
  readonly picks?: Picks;
  item(key: string): void;
  place(key: string, place: Place): void;
  redraw(): void;
  /** Reads finished work from before what is held, into the shelves; none when all of it is here. */
  readonly earlier?: { show(): void; readonly busy: boolean };
}

/** The pill an item due soon or overdue carries. */
function duePill(i: RoadmapItem): HTMLElement | undefined {
  if (i.due?.overdue) return h('span', 'rm-pill bad', 'Overdue');
  if (i.due?.soon) return h('span', 'rm-pill warn', 'Due soon');
  return undefined;
}

/** The plans that hold an epic's work, as a card and its sheet name them (VAN-3211). */
export const plansWords = (plans: NonNullable<RoadmapItem['plans']>): string => `In ${plans.map((x) => `${x.key} (${x.title}), ${x.state}`).join('; ')}`;

/** One item as a card: its key and state, title, question, parts, and how it stands. */
export function card(i: RoadmapItem, data: RoadmapData, host: Pick<LanesHost, 'item'>): HTMLElement {
  const tone = toneOf(i, data);
  const el = h('article', `rm-card rm-t-${tone}${isOpen(i) ? '' : ' dim'}`);
  el.dataset['key'] = i.key;
  el.tabIndex = 0;
  el.setAttribute('role', 'button');
  el.setAttribute('aria-label', `${i.key} ${i.title}, ${i.stateText}`);
  const head = h('div', 'rm-card-head');
  head.append(h('span', 'rm-key', i.key), h('span', `rm-pill rm-t-${i.class}`, i.stateText));
  el.append(head, h('b', undefined, i.title));
  if (i.note) el.appendChild(h('div', 'rm-note', i.note));
  if (i.plans?.length) el.appendChild(h('div', 'rm-note', plansWords(i.plans)));
  if (i.parts.total) {
    const meter = h('div', 'rm-meter');
    const track = h('i');
    const fill = h('b');
    fill.style.width = `${Math.round((100 * i.parts.done) / i.parts.total)}%`;
    track.appendChild(fill);
    meter.append(track, h('span', undefined, `${i.parts.done} of ${i.parts.total} parts`));
    el.appendChild(meter);
  }
  const meta = h('div', 'rm-meta');
  meta.appendChild(h('span', tone === 'quiet' || tone === 'asking' ? 'warn' : '', i.run ? `Working: ${i.run}` : proofWords(i, data)));
  if (i.owner) meta.appendChild(h('span', undefined, i.owner));
  const due = duePill(i);
  if (due) meta.appendChild(due);
  meta.appendChild(h('span', `end${tone === 'late' ? ' bad' : ''}`, finishWords(i)));
  el.appendChild(meta);
  const open = (e: Event): void => {
    if ((e.target as Element).closest('a,button,input')) return;
    host.item(i.key);
  };
  el.addEventListener('click', open);
  el.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      open(e);
    }
  });
  return el;
}

function shelfText(items: readonly RoadmapItem[]): string {
  const done = items.filter((i) => i.class === 'done').length;
  const parked = items.length - done;
  return [done ? `${done} done` : '', parked ? `${parked} parked` : ''].filter(Boolean).join(', ');
}

export function renderLanes(host: LanesHost): HTMLElement {
  const { data } = host;
  const lanes = [...data.lanes];
  const known = (i: RoadmapItem): boolean => lanes.some((l) => l.id === i.lane);
  if (data.items.some((i) => !known(i))) lanes.push({ id: '', text: 'No lane' });
  const wrap = h('div', 'rm-lanes');
  const tabs = h('div', 'rm-tabs');
  tabs.setAttribute('role', 'tablist');
  const cols = h('div', 'rm-cols');
  const author = data.author === true;
  for (const lane of lanes) {
    const items = data.items.filter((i) => (known(i) ? i.lane === lane.id : lane.id === ''));
    const live = items.filter(isOpen);
    const closed = items.filter((i) => !isOpen(i));
    const col = h('section', 'rm-col');
    col.dataset['lane'] = lane.id;
    col.setAttribute('aria-label', lane.text);
    const title = h('h3', undefined, lane.text);
    title.appendChild(h('span', undefined, `${live.length} open`));
    col.appendChild(title);
    const shown = host.shelves.has(lane.id) ? [...live, ...closed] : live;
    shown.forEach((i) => {
      const c = card(i, data, host);
      if (author && isOpen(i)) c.draggable = true;
      if (host.picks && isOpen(i)) c.appendChild(pickBox(i.key, host.picks));
      col.appendChild(c);
    });
    if (!shown.length) col.appendChild(h('p', 'rm-none', 'Nothing open here.'));
    if (closed.length) {
      const shelf = h('button', 'rm-shelf', host.shelves.has(lane.id) ? `Fold ${shelfText(closed)}` : `${shelfText(closed)}: ${closed.slice(0, 3).map((i) => i.title).join(', ')}${closed.length > 3 ? ', …' : ''}`);
      shelf.type = 'button';
      shelf.addEventListener('click', () => {
        if (host.shelves.has(lane.id)) host.shelves.delete(lane.id);
        else host.shelves.add(lane.id);
        host.redraw();
      });
      col.appendChild(shelf);
      const { earlier } = host;
      if (earlier && host.shelves.has(lane.id)) {
        const more = col.appendChild(h('button', 'rm-shelf', earlier.busy ? 'Reading earlier work…' : `Show work finished before ${dayIn(data.past!.from, data.today)}`));
        more.type = 'button';
        more.dataset['earlier'] = lane.id;
        more.addEventListener('click', () => earlier.show());
      }
    }
    cols.appendChild(col);
    const tab = h('button', undefined, `${lane.text} ${live.length}`);
    tab.type = 'button';
    tab.setAttribute('role', 'tab');
    tab.addEventListener('click', () => cols.scrollTo({ left: col.offsetLeft - cols.offsetLeft, behavior: 'smooth' }));
    tabs.appendChild(tab);
  }
  // On a phone the lane in view is the tab that reads current.
  const mark = (): void => {
    const at = Math.round(cols.scrollLeft / Math.max(1, cols.clientWidth));
    [...tabs.children].forEach((t, n) => t.setAttribute('aria-current', String(n === at)));
  };
  cols.addEventListener('scroll', mark, { passive: true });
  requestAnimationFrame(mark);
  if (author) drag(cols, host);
  wrap.append(tabs, cols);
  return wrap;
}

/** A card dropped over another goes before or after it; dropped on a column's floor, last; in another column, it changes lane. */
function drag(cols: HTMLElement, host: LanesHost): void {
  let dragged: HTMLElement | null = null;
  const clear = (): void => {
    for (const x of cols.querySelectorAll('.drop-to')) x.classList.remove('drop-to');
  };
  cols.addEventListener('dragstart', (e) => {
    const c = (e.target as Element).closest<HTMLElement>('.rm-card');
    if (!c || !e.dataTransfer) return;
    dragged = c;
    e.dataTransfer.setData('text/plain', c.dataset['key'] ?? '');
    e.dataTransfer.effectAllowed = 'move';
    c.classList.add('dragging');
  });
  cols.addEventListener('dragend', () => {
    dragged?.classList.remove('dragging');
    dragged = null;
    clear();
  });
  cols.addEventListener('dragover', (e) => {
    const col = (e.target as Element).closest('.rm-col');
    if (!col || !dragged) return;
    e.preventDefault();
    clear();
    ((e.target as Element).closest('.rm-card') ?? col).classList.add('drop-to');
  });
  cols.addEventListener('drop', (e) => {
    const col = (e.target as Element).closest<HTMLElement>('.rm-col');
    if (!col || !dragged) return;
    e.preventDefault();
    const over = (e.target as Element).closest<HTMLElement>('.rm-card');
    if (over === dragged) return;
    const from = dragged.closest<HTMLElement>('.rm-col')?.dataset['lane'];
    const to = col.dataset['lane'] ?? '';
    let place: Place = 'last';
    if (over?.dataset['key']) {
      const r = over.getBoundingClientRect();
      place = e.clientY < r.top + r.height / 2 ? { before: over.dataset['key'] } : { after: over.dataset['key'] };
    }
    if (to === from) host.place(dragged.dataset['key']!, place);
  });
}
