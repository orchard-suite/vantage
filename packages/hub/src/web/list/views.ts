/**
 * The list engine's row views: List (sections by group, a row per thing,
 * its properties at the right), Table (a column per property), and
 * Backlog (the open rows ranked by hand, numbered, each with a grip). Every
 * row opens in the peek; a row a person may order carries a grip and drags
 * to its place. Each cell sits in a named grid column (look.ts), so a row
 * can never hand its title the width of another cell.
 */
import { escapeHtml } from '../html.ts';
import { ico } from '../icons.ts';
import type { Display } from './display.ts';
import type { Group, Grouping, ListRow, ListSource } from './model.ts';

const attr = (s: string): string => escapeHtml(s);

/** The cells a list row draws, each in the grid column of its own name. */
export const ROW_CELLS = ['pick', 'grip', 'num', 'mark', 'key', 'title', 'props'] as const;
export type RowCell = (typeof ROW_CELLS)[number];

const cell = (name: RowCell, html: string, extra = ''): string => `<span class="ls-${name}"${extra}>${html}</span>`;

const pickBox = (r: ListRow): string => `<input class="wb-pick" type="checkbox" data-key="${attr(r.key)}" aria-label="Select ${attr(r.key)}">`;

/** What a row carries for the peek, the drag, and the drop. */
export function rowAttrs(src: ListSource, d: Display, r: ListRow, group?: Group): string {
  const drag = src.author && src.ranked(d.order) && r.movable;
  return ` tabindex="0" data-peek="${attr(r.href)}" data-key="${attr(r.key)}"${drag ? ' draggable="true" data-drag' : ''}${group?.drop ? ` data-drop="${attr(JSON.stringify(group.drop))}"` : ''}`;
}

const grip = (on: boolean): string => (on ? `<span class="grip" aria-hidden="true">${ico('grip', 14)}</span>` : '');

/** The properties shown at the right of a row or on a card, in the display's order, each in its brief form where it has one; `only` keeps some, `except` leaves some out. */
export function propCells(r: ListRow, d: Display, pick: { readonly only?: readonly string[]; readonly except?: readonly string[] } = {}): string {
  return d.props.filter((p) => (!pick.only || pick.only.includes(p)) && !pick.except?.includes(p)).map((p) => r.brief?.[p] ?? r.cells[p]).filter((c): c is string => !!c).join('');
}

/** One row of a list. */
export function listRow(src: ListSource, d: Display, r: ListRow, opts: { readonly group?: Group; readonly num?: number } = {}): string {
  const drag = src.author && src.ranked(d.order) && r.movable === true;
  const title = `<span class="ls-t">${escapeHtml(r.title)}</span>${r.sub ? `<span class="ls-sub">${r.sub}</span>` : ''}`;
  return `<div class="ls-row${r.quiet ? ' quiet' : ''}" role="listitem"${rowAttrs(src, d, r, opts.group)}>${src.pick ? cell('pick', pickBox(r)) : ''}${opts.num !== undefined ? `${cell('grip', grip(drag))}${cell('num', String(opts.num))}` : ''}${cell('mark', r.mark)}${cell('key', r.chip)}${cell('title', title)}${cell('props', propCells(r, d))}</div>`;
}

/** The rows of each group of a grouping, in the grouping's order; a grouping of none is one group of all. */
export function grouped(rows: readonly ListRow[], g: Grouping | undefined): { group: Group; rows: ListRow[] }[] {
  if (!g) return [{ group: { id: 'all', text: 'All' }, rows: [...rows] }];
  const by = new Map<string, ListRow[]>(g.groups.map((x) => [x.id, []]));
  for (const r of rows) {
    const id = r.groups[g.id] ?? '';
    if (!by.has(id)) by.set(id, []);
    by.get(id)!.push(r);
  }
  const known = new Map(g.groups.map((x) => [x.id, x]));
  return [...by].map(([id, rs]) => ({ group: known.get(id) ?? { id, text: id || 'None' }, rows: rs }));
}

const groupHead = (x: Group, shown: number, tag = 'div'): string => {
  const n = x.count ?? shown;
  return `<${tag} class="ls-gh">${x.mark ?? ''}<b>${escapeHtml(x.text)}</b><span class="n">${n}</span>${n > shown ? `<span class="muted">${shown} shown</span>` : ''}${x.note ? `<span class="muted">${x.note}</span>` : ''}</${tag}>`;
};

const moreLink = (x: Group, shown: number): string => (x.more && (x.count ?? shown) > shown ? `<a class="ls-more" href="${attr(x.more.href)}">${escapeHtml(x.more.text)}</a>` : '');

/** List: a section per group, a row per thing. A grouping of none is one plain list. */
export function listView(src: ListSource, d: Display): string {
  const g = src.groupings.find((x) => x.id === d.group);
  const parts = grouped(src.rows, g).filter((p) => p.rows.length || (g && p.group.count));
  const body = parts
    .map((p) => {
      const rows = p.rows.map((r) => listRow(src, d, r, { group: p.group })).join('');
      return `<section class="ls-group"${p.group.drop ? ` data-drop="${attr(JSON.stringify(p.group.drop))}"` : ''}>${g ? groupHead(p.group, p.rows.length) : ''}<div class="ls-rows" role="list">${rows}</div>${moreLink(p.group, p.rows.length)}</section>`;
    })
    .join('');
  return `<div class="ls ls-list ${d.density}">${body}</div>`;
}

/** Backlog: the open rows ranked by hand, a numbered section per group, each row with a grip and a box. */
export function backlogView(src: ListSource, d: Display): string {
  const g = src.groupings.find((x) => x.id === d.group);
  let n = 0;
  const parts = grouped(src.rows, g).filter((p) => p.rows.length || p.group.drop);
  const body = parts
    .map((p, i) => {
      const rows = p.rows.map((r) => listRow(src, d, r, { group: p.group, num: ++n })).join('');
      const hint = src.author && src.ranked(d.order) ? '<span class="muted">Drag to rank.</span>' : '';
      const empty = p.rows.length ? '' : '<p class="ls-empty">Nothing here. Drag a row in to give it this place.</p>';
      return `<details class="ls-group bl" ${i === parts.length - 1 || p.rows.length ? 'open' : ''}${p.group.drop ? ` data-drop="${attr(JSON.stringify(p.group.drop))}"` : ''}><summary>${ico('right', 12)}${groupHead(p.group, p.rows.length, 'span')}${hint}</summary><div class="ls-rows" role="list">${rows}</div>${empty}${moreLink(p.group, p.rows.length)}</details>`;
    })
    .join('');
  return `<div class="ls ls-backlog ${d.density}">${body}</div>`;
}

/** Table: a column per property shown, the key and title first; the column the list is ordered by is marked. */
export function tableView(src: ListSource, d: Display): string {
  const props = d.props.map((id) => src.props.find((p) => p.id === id)).filter((p): p is NonNullable<typeof p> => !!p);
  const tracks = ['minmax(80px,max-content)', 'minmax(240px,2fr)', ...props.map((p) => p.track ?? 'minmax(96px,1fr)')];
  const head = `<div class="tb-r tb-h" role="row"><span role="columnheader">Key</span><span role="columnheader">Title</span>${props.map((p) => `<span role="columnheader"${p.id === d.order ? ' aria-sort="ascending"' : ''}>${escapeHtml(p.text)}</span>`).join('')}</div>`;
  const rows = src.rows
    .map((r) => `<div class="tb-r${r.quiet ? ' quiet' : ''}" role="row"${rowAttrs(src, d, r)}><span role="cell" class="tb-key">${src.pick ? pickBox(r) : ''}${r.chip}</span><span role="cell" class="tb-title"><span class="tb-mark">${r.mark}</span><span class="ls-t">${escapeHtml(r.title)}</span></span>${props.map((p) => `<span role="cell">${r.cells[p.id] ?? ''}</span>`).join('')}</div>`)
    .join('');
  return `<div class="ls ls-table ${d.density}"><div class="tb" role="table" aria-label="${attr(src.label)}" style="--tb-cols:${attr(tracks.join(' '))}">${head}${rows}</div></div>`;
}
