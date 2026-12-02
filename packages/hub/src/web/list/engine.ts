/**
 * The list engine (VAN-5017): one call draws any source in any view, and
 * one popover sets how. Each view the engine lays out itself; the timeline
 * and the path come from the source's mount (the roadmap surface for
 * work). The Display popover holds the view, the grouping, the ordering,
 * the properties, and the density; a change is the reader's own until an
 * author sets it for everyone (script.ts sends it).
 */
import { escapeHtml } from '../html.ts';
import { displayPop, menuButton, segmented } from '../grammar.ts';
import { VIEW_TEXT, type Display, type Source } from './display.ts';
import type { ListSource } from './model.ts';
import { boardView, treeView } from './board.ts';
import { backlogView, listView, tableView } from './views.ts';

const attr = (s: string): string => escapeHtml(s);

/** The rows in the display's view, inside the peek. */
export function drawList(src: ListSource, d: Display): string {
  if (d.view === 'timeline' || d.view === 'path') return src.mount?.(d.view) ?? `<p class="none-here">This list has no ${VIEW_TEXT[d.view].toLowerCase()}.</p>`;
  if (!src.rows.length) return `<p class="none-here">${src.empty}</p>`;
  const view = d.view === 'board' ? boardView(src, d) : d.view === 'table' ? tableView(src, d) : d.view === 'tree' ? treeView(src, d) : d.view === 'backlog' ? backlogView(src, d) : listView(src, d);
  const more = src.more && src.total > src.rows.length ? `<p class="none-here">${src.more}</p>` : '';
  return `<div class="peek-host" data-view="${d.view}">${view}${more}</div>`;
}

/** The words for what a display shows: "board by state", "grouped by owner". */
export function displayWords(src: ListSource, d: Display): string {
  const g = src.options.groups.find((x) => x.id === d.group);
  const by = g && g.id !== 'none' ? g.text.toLowerCase() : undefined;
  const lanes = d.lanes !== 'none' ? src.options.groups.find((x) => x.id === d.lanes)?.text.toLowerCase() : undefined;
  if (d.view === 'board') return `board by ${by ?? 'state'}${lanes ? `, lanes by ${lanes}` : ''}`;
  if (d.view === 'list') return by ? `grouped by ${by}` : 'one list';
  if (d.view === 'backlog') return 'ranked by hand';
  if (d.view === 'table') return `sorted by ${(src.options.orders.find((o) => o.id === d.order)?.text ?? d.order).toLowerCase()}`;
  return VIEW_TEXT[d.view].toLowerCase();
}

export interface PopContext {
  /** Where the display is kept: `<space>/<prefix>`. */
  readonly place: string;
  /** The display as it settled, and where it came from. */
  readonly display: Display & { readonly source: Source };
  /** Where an author sets the default for everyone; absent for a reader who may not. */
  readonly sharedApi?: string;
  /** Everyone's default today, in words. */
  readonly sharedWords: string;
}

/** The Display popover: what the view shows, the reader's own until an author sets it for everyone. */
export function displayPopover(src: ListSource, c: PopContext): string {
  const d = c.display;
  const o = src.options;
  const laid = d.view !== 'timeline' && d.view !== 'path';
  const row = (label: string, control: string): string => `<div class="pr"><span>${escapeHtml(label)}</span>${control}</div>`;
  const view = row('Layout', menuButton({ label: VIEW_TEXT[d.view], name: 'view', ariaLabel: 'Layout', items: o.views.map((v) => ({ label: VIEW_TEXT[v], value: v, checked: v === d.view })) }));
  // A board's columns are the lifecycle for everyone (VAN-3101); a shared view may fold them.
  const groups = d.view === 'board' ? row('Columns', '<span class="pr-fixed">The lifecycle</span>') : laid && d.view !== 'table' && d.view !== 'tree' ? row('Grouping', menuButton({ label: 'Grouping', name: 'group', ariaLabel: 'Grouping', items: o.groups.map((g) => ({ label: g.text, value: g.id, checked: g.id === d.group })) })) : '';
  const lanes = d.view === 'board' ? row('Swimlanes', menuButton({ label: 'Swimlanes', name: 'lanes', ariaLabel: 'Swimlanes', items: [{ label: 'None', value: 'none', checked: d.lanes === 'none' }, ...o.groups.filter((g) => g.id !== 'none' && g.id !== d.group && g.id !== 'state' && g.id !== 'class').map((g) => ({ label: `By ${g.text.toLowerCase()}`, value: g.id, checked: g.id === d.lanes }))] })) : '';
  const orders = laid && d.view !== 'backlog' ? row('Ordering', menuButton({ label: 'Ordering', name: 'order', ariaLabel: 'Ordering', items: o.orders.map((x) => ({ label: x.text, value: x.id, checked: x.id === d.order })) })) : '';
  const density = laid ? row('Density', segmented('Density', [{ label: 'Comfortable', value: 'comfortable', pressed: d.density === 'comfortable' }, { label: 'Compact', value: 'compact', pressed: d.density === 'compact' }], 'density')) : '';
  const props = laid ? `<hr><div class="pr"><span>Properties</span></div><div class="props" role="group" aria-label="Properties shown">${o.props.map((p) => `<button type="button" class="chip" data-prop="${attr(p.id)}" aria-pressed="${d.props.includes(p.id)}">${escapeHtml(p.text)}</button>`).join('')}</div>` : '';
  const shared = c.sharedApi ? `<button type="button" class="btn sm" data-display-share>Set default for everyone</button>` : '';
  const note = d.source === 'mine' ? `Yours alone${c.sharedApi ? ' until you set it for everyone' : ''}. Everyone's default: ${escapeHtml(c.sharedWords)}.` : `Everyone's default: ${escapeHtml(c.sharedWords)}. A change here is yours alone.`;
  const foot = `<hr><div class="pf"><button type="button" class="btn sm" data-display-reset${d.source === 'mine' ? '' : ' disabled'}>Reset to default</button>${shared}</div><p class="pnote" role="status">${note}</p>`;
  const now = { group: d.group, lanes: d.lanes, order: d.order, props: d.props, density: d.density };
  const contents = `<div class="disp" data-place="${attr(c.place)}" data-view="${d.view}" data-now="${attr(JSON.stringify(now))}"${c.sharedApi ? ` data-shared="${attr(c.sharedApi)}"` : ''}>${view}${groups}${lanes}${orders}${density}${props}${foot}</div>`;
  return displayPop('disp', contents);
}
