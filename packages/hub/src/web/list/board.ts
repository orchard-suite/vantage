/**
 * The list engine's two laid-out views. Board: a column per group, a card
 * per row; a person who may change the rows drops a card on a column to
 * change it (a move to that state, or a label set to that value) and drags
 * it up and down to order it. A set-aside column folds to a strip. On a
 * phone one column shows at a time under a row of column tabs. A second
 * grouping draws swimlanes across the columns. A person who may write
 * adds an item in place with a column's or a cell's plus: it is made with
 * the values that cell stands for. Tree: rows under their parents, each
 * parent folding its parts.
 */
import { escapeHtml } from '../html.ts';
import { ico } from '../icons.ts';
import type { Display } from './display.ts';
import type { Drop, Group, Grouping, ListRow, ListSource } from './model.ts';
import { grouped, propCells, rowAttrs } from './views.ts';

const attr = (s: string): string => escapeHtml(s);

/** A column's limit on work in flight, marked when it is past it; a person's move still lands. */
function limitHtml(g: Group): string {
  if (!g.limit) return '';
  const over = g.limit.now > g.limit.most;
  return `<span class="bd-lim${over ? ' over' : ''}" title="${attr(`${g.limit.now} in flight, limit ${g.limit.most}${over ? ': past its limit' : ''}`)}">${g.limit.now}/${g.limit.most}</span>`;
}

/** The plus that makes an item with a cell's values, when the reader may and the cell stands for a change. */
function addButton(src: ListSource, drop: Group['drop'], where: string): string {
  if (!src.add || !drop) return '';
  return `<button type="button" class="bd-add" data-add="${attr(JSON.stringify(drop))}" data-kind="${attr(src.add.kind)}" data-start="${attr(src.add.start)}" aria-label="${attr(`Add an item to ${where}`)}" title="${attr(`Add an item to ${where}`)}">${ico('plus', 12)}</button>`;
}

/** The properties a card shows as faces at its top right, beside its key: who holds it and who owns it. */
const FACES = ['holder', 'owner'];

function card(src: ListSource, d: Display, r: ListRow, at?: Group): string {
  const pick = src.pick ? `<input class="wb-pick" type="checkbox" data-key="${attr(r.key)}" aria-label="Select ${attr(r.key)}">` : '';
  const faces = propCells(r, d, { only: FACES });
  const props = propCells(r, d, { except: FACES });
  return `<article class="bd-card${r.quiet ? ' quiet' : ''}"${rowAttrs(src, d, r, at)}><div class="bd-l1">${pick}${r.mark}${r.chip}<span class="sp"></span>${faces}</div><span class="ls-t">${escapeHtml(r.title)}</span>${r.sub ? `<span class="ls-sub">${r.sub}</span>` : ''}${props ? `<div class="bd-l3">${props}</div>` : ''}</article>`;
}

/** Board: a column per group of the display's grouping, the kind's states when it groups by state. */
export function boardView(src: ListSource, d: Display): string {
  const g = src.groupings.find((x) => x.id === d.group) ?? src.groupings[0];
  const parts = grouped(src.rows, g);
  const lanes = d.lanes !== 'none' ? src.groupings.find((x) => x.id === d.lanes) : undefined;
  if (lanes) return laneBoard(src, d, parts, lanes);
  const firstOpen = parts.findIndex((p) => !p.group.folded);
  const tabs = `<div class="bd-tabs" role="tablist" aria-label="Columns">${parts.map((p, i) => `<button type="button" role="tab" data-col="${attr(p.group.id)}" aria-selected="${i === firstOpen}"><span class="n">${p.group.count ?? p.rows.length}</span><span class="lb">${escapeHtml(p.group.text)}</span></button>`).join('')}</div>`;
  const cols = parts
    .map((p, i) => {
      const n = p.group.count ?? p.rows.length;
      const head = `<div class="bd-h">${p.group.mark ?? ''}<b>${escapeHtml(p.group.text)}</b><span class="n">${n}</span>${limitHtml(p.group)}${addButton(src, p.group.drop, p.group.text)}</div>${p.group.note ? `<p class="bd-note">${p.group.note}</p>` : ''}`;
      const cards = p.rows.map((r) => card(src, d, r, p.group)).join('') || '<p class="bd-empty">Nothing here.</p>';
      const more = p.group.more && n > p.rows.length ? `<a class="btn sm bd-more" href="${attr(p.group.more.href)}">${escapeHtml(p.group.more.text)}</a>` : '';
      const drop = p.group.drop ? ` data-drop="${attr(JSON.stringify(p.group.drop))}"` : '';
      const on = i === firstOpen ? ' on' : '';
      if (p.group.folded) return `<details class="bd-col bd-fold${on}" data-col="${attr(p.group.id)}"${drop}><summary title="${attr(`${p.group.text}, folded`)}">${ico('right', 12)}<span class="vt">${escapeHtml(p.group.text)} ${n}</span></summary><div class="bd-in">${head}${cards}${more}</div></details>`;
      const over = p.group.limit && p.group.limit.now > p.group.limit.most ? ' bd-over' : '';
      return `<section class="bd-col${on}${over}" data-col="${attr(p.group.id)}" aria-label="${attr(p.group.text)}"${drop}><div class="bd-in">${head}${cards}${more}</div></section>`;
    })
    .join('');
  return `<div class="ls ls-board ${d.density}">${tabs}<div class="bd" tabindex="0" aria-label="${attr(src.label)}">${cols}</div></div>`;
}

/**
 * A board in swimlanes: the columns once across the top, then a lane per
 * group of the second grouping, a cell per column in each. A card dropped
 * in a cell takes the column's change and the lane's, when the lane stands
 * for one; a person's lane stands for none, since a lane names them by name.
 */
function laneBoard(src: ListSource, d: Display, cols: readonly { group: Group; rows: ListRow[] }[], lanes: Grouping): string {
  const tabs = `<div class="bd-tabs" role="tablist" aria-label="Columns">${cols.map((c, i) => `<button type="button" role="tab" data-col="${attr(c.group.id)}" aria-selected="${i === 0}"><span class="n">${c.group.count ?? c.rows.length}</span><span class="lb">${escapeHtml(c.group.text)}</span></button>`).join('')}</div>`;
  const heads = cols.map((c, i) => `<div class="bd-colh bd-col${i === 0 ? ' on' : ''}" data-col="${attr(c.group.id)}">${c.group.mark ?? ''}<b>${escapeHtml(c.group.text)}</b><span class="n">${c.group.count ?? c.rows.length}</span>${limitHtml(c.group)}</div>`).join('');
  const body = grouped(src.rows, lanes)
    .filter((l) => l.rows.length)
    .map((l) => {
      const keys = new Set(l.rows.map((r) => r.key));
      const cells = cols.map((c, i) => {
        const drops = [c.group.drop, l.group.drop].flat().filter((x): x is Drop => x !== undefined);
        const at: Group = { ...c.group, ...(drops.length ? { drop: drops } : {}) };
        const cards = c.rows.filter((r) => keys.has(r.key)).map((r) => card(src, d, r, at)).join('');
        const add = drops.length ? addButton(src, drops, `${c.group.text}, ${l.group.text}`) : '';
        return `<div class="bd-cell bd-col${i === 0 ? ' on' : ''}" data-col="${attr(c.group.id)}"${drops.length ? ` data-drop="${attr(JSON.stringify(drops))}"` : ''}>${cards}${add}</div>`;
      });
      return `<div class="bd-lane-h">${l.group.mark ?? ''}<b>${escapeHtml(l.group.text)}</b><span class="n">${l.rows.length}</span></div>${cells.join('')}`;
    })
    .join('');
  return `<div class="ls ls-board ${d.density}">${tabs}<div class="bd bd-lanes" tabindex="0" aria-label="${attr(src.label)}" style="--cols:${cols.length}">${heads}${body}</div></div>`;
}

/** Tree: each row under its parent, at any depth, a parent folding its parts; rows whose parent the list does not hold stand at the top. */
export function treeView(src: ListSource, d: Display): string {
  const keys = new Set(src.rows.map((r) => r.key));
  const kids = new Map<string, ListRow[]>();
  for (const r of src.rows) {
    const up = r.parent && keys.has(r.parent) && r.parent !== r.key ? r.parent : '';
    if (!kids.has(up)) kids.set(up, []);
    kids.get(up)!.push(r);
  }
  const props = d.props.map((id) => src.props.find((p) => p.id === id)).filter((p): p is NonNullable<typeof p> => !!p);
  const tracks = ['minmax(280px,3fr)', ...props.map((p) => p.track ?? 'minmax(96px,1fr)')];
  const seen = new Set<string>();
  const rows: string[] = [];
  const walk = (r: ListRow, depth: number, under: string): void => {
    if (seen.has(r.key)) return;
    seen.add(r.key);
    const below = kids.get(r.key) ?? [];
    const toggle = below.length ? `<button type="button" class="tr-tog" aria-expanded="true" aria-label="Fold the parts of ${attr(r.key)}">${ico('chevron', 12)}</button>` : '<span class="tr-tog" aria-hidden="true"></span>';
    rows.push(`<div class="tb-r tr-r${r.quiet ? ' quiet' : ''}" role="row" data-depth="${depth}"${under ? ` data-under="${attr(under)}"` : ''}${rowAttrs(src, d, r)}><span role="cell" class="tr-title" style="--depth:${depth}">${toggle}<span class="tb-mark">${r.mark}</span><span class="tr-words">${r.chip} <span class="ls-t">${escapeHtml(r.title)}</span></span></span>${props.map((p) => `<span role="cell">${r.cells[p.id] ?? ''}</span>`).join('')}</div>`);
    for (const k of below) walk(k, depth + 1, `${under} ${r.key}`.trim());
  };
  for (const r of kids.get('') ?? []) walk(r, 0, '');
  const head = `<div class="tb-r tb-h" role="row"><span role="columnheader">Title</span>${props.map((p) => `<span role="columnheader">${escapeHtml(p.text)}</span>`).join('')}</div>`;
  const tools = `<div class="tr-tools"><button type="button" class="btn sm" data-tree="open">Expand all</button><button type="button" class="btn sm" data-tree="fold">Collapse all</button></div>`;
  return `<div class="ls ls-tree ${d.density}">${tools}<div class="tb" role="treegrid" aria-label="${attr(src.label)}" style="--tb-cols:${attr(tracks.join(' '))}">${head}${rows.join('')}</div></div>`;
}
