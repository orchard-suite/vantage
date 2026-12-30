/**
 * A Jira dashboard's tile as a panel (VAN-3175 point 7, VAN-5072). A tile
 * that lists items is a table of a saved query; a tile that counts them
 * is a chart or a table of counts over the hub's own items. A tile whose
 * numbers would not be Jira's makes no panel and says why: a kind with no
 * form here, a field the mirror does not carry, a field that holds several
 * values (the mirror joins them in one label, so a count by it would count
 * lists), or a filter that does not translate. Pure.
 */
import type { SetupFilter, SetupTile, TileSetting } from '@vantage/connectors';
import type { Width } from '../widgets/panel/names.ts';
import type { PanelSpec, PanelView } from '../widgets/panel/spec.ts';
import { jqlQuery, type JqlPlace } from './jql.ts';

/** What a tile is drawn from. */
export interface TilePlace {
  readonly jql: JqlPlace;
  /** The project's id in the tracker, as a tile names a whole project. */
  readonly projectId: string;
  /** The clause every query of the mirror's items starts with. */
  readonly items: string;
  /** Whether an item's owner is its ticket's assignee. */
  readonly assignee: boolean;
  /** The fields that hold several values, by the names a label's field goes by, lower case. */
  readonly several: ReadonlySet<string>;
}

/** What a filter reads as here: its query without the clause for the mirror's items, or why it has none. */
export type FilterRead = { readonly query: string; readonly sort: string; readonly partial: boolean; readonly order?: string | undefined } | { readonly problem: string };

export type TileDrawn = {
  readonly title: string;
  readonly subtitle?: string;
  readonly panel: PanelSpec;
  /** It showed other projects too, and here shows this one's part. */
  readonly partial: boolean;
  /** Columns the tile showed that no item carries. */
  readonly dropped: readonly string[];
};
export type TileResult = TileDrawn | { readonly problem: string };

const GADGETS = 'com.atlassian.jira.gadgets:';
/** The tiles that draw here, by Jira's module, each with Jira's own name for it. */
const DRAWS: Readonly<Record<string, string>> = {
  'filter-results-gadget': 'Filter Results',
  'assigned-to-me-gadget': 'Assigned to Me',
  'in-progress-gadget': 'Issues in progress',
  'pie-chart-gadget': 'Pie Chart',
  'stats-gadget': 'Issue Statistics',
  'two-dimensional-stats-gadget': 'Two Dimensional Filter Statistics',
};
/** The lists of the reader's own work, as the filter each is. */
const OWN: Readonly<Record<string, string>> = { 'assigned-to-me-gadget': 'assignee = currentUser() AND resolution = Unresolved', 'in-progress-gadget': 'assignee = currentUser() AND statusCategory = "In Progress"' };

const kindOf = (t: SetupTile): string => (t.kind.startsWith(GADGETS) ? t.kind.slice(GADGETS.length) : t.kind);

/** A tile's kind in words: Jira's module name with its dashes read as spaces. */
const kindWords = (t: SetupTile): string => DRAWS[kindOf(t)] ?? kindOf(t).replace(/^.*:/, '').replace(/-gadget$/, '').replace(/[-_]+/g, ' ');

/** What a tile is called: its title, or its filter's name while it keeps Jira's name for its kind. */
export function tileTitle(t: SetupTile, filter: SetupFilter | undefined): string {
  const plain = !t.title || t.title.toLowerCase() === (DRAWS[kindOf(t)] ?? '').toLowerCase();
  return (plain && filter && filter.name !== filter.id ? filter.name : t.title || kindWords(t)).trim().slice(0, 120);
}

/** Jira's order, where the hub keeps one like it: its first field, as a query's sort says it. The hub's created and updated read newest first by themselves. */
const SORTS: Readonly<Record<string, { readonly up: string; readonly down: string }>> = {
  created: { up: '-created', down: 'created' },
  createddate: { up: '-created', down: 'created' },
  updated: { up: '-updated', down: 'updated' },
  updateddate: { up: '-updated', down: 'updated' },
  key: { up: 'key', down: '-key' },
  issuekey: { up: 'key', down: '-key' },
};

function sortOf(jql: string): { readonly sort: string; readonly order?: string } {
  const first = /\border\s+by\s+([^"]*)$/i.exec(jql)?.[1]?.split(',')[0]?.trim();
  if (!first) return { sort: 'updated' };
  const m = /^(.+?)(?:\s+(asc|desc))?$/i.exec(first)!;
  const by = SORTS[m[1]!.toLowerCase()];
  return by ? { sort: m[2]?.toLowerCase() === 'desc' ? by.down : by.up } : { sort: 'updated', order: m[1]! };
}

/** A filter as a query of the mirror's items. */
export function filterRead(f: SetupFilter, at: TilePlace): FilterRead {
  if (f.jql === undefined) return { problem: `its filter could not be read: ${f.unread ?? 'Jira gave no query for it'}` };
  if (!at.assignee && /\bassignee\b/i.test(f.jql)) return { problem: 'its filter names the assignee, whom the mapping does not make the owner' };
  const q = jqlQuery(f.jql, at.jql);
  if ('problem' in q) return { problem: `its filter does not come across, as ${q.problem}` };
  // A count that leaves some of its people out is a wrong number, so the tile is named, never drawn.
  if (q.partly?.length) return { problem: `its filter comes across only in part: it also shows ${q.partly.join('; ')}` };
  // A filter that names no project shows every project the reader opens.
  return { query: q.query, ...sortOf(f.jql), partial: q.others.length > 0 || !/\bproject\b/i.test(f.jql) };
}

/** The field a chart counts by, by the names Jira's tiles give it, to the names a mapping knows it by. */
const STAT: Readonly<Record<string, string>> = { assignees: 'assignee', reporter: 'reporter', reporters: 'reporter', statuses: 'status', priorities: 'priority', issuetype: 'issue type', issuetypes: 'issue type', component: 'components', fixfor: 'fix versions', allfixfor: 'fix versions', version: 'affects versions', labels: 'labels' };
const WORDS: Readonly<Record<string, string>> = { assignee: 'the assignee', reporter: 'the reporter', status: 'the status' };

/** The column of the hub's items a field of Jira's reads as, or why none does. */
function columnOf(field: string, at: TilePlace): { readonly column: string } | { readonly problem: string } {
  const f = field.trim().toLowerCase();
  const name = STAT[f] ?? f;
  if (name === 'assignee') return at.assignee ? { column: 'owner' } : { problem: 'it counts by the assignee, whom the mapping does not make the owner' };
  if (name === 'reporter') return { column: 'asker' };
  if (name === 'status') return { column: 'state' };
  if (at.several.has(name)) return { problem: `it counts by ${name}, which holds several values on one ticket, and the hub counts them as one` };
  const label = at.jql.labels?.get(name);
  return label ? { column: `labels.${label.label}` } : { problem: `it counts by ${WORDS[name] ?? name}, which the mirror does not map` };
}

/** The columns of a list, in Jira's order, the key and the title always among them; and those no item carries. */
function columnsOf(said: string | undefined, at: TilePlace): { readonly fields: readonly string[]; readonly dropped: readonly string[] } {
  const columns: Readonly<Record<string, string>> = { issuekey: 'key', key: 'key', summary: 'title', status: 'state', reporter: 'asker', updated: 'updated', project: 'workspace', ...(at.assignee ? { assignee: 'owner' } : {}) };
  const fields: string[] = [];
  const dropped: string[] = [];
  for (const raw of (said ?? '').split('|').map((x) => x.trim()).filter((x) => x && !x.startsWith('--'))) {
    const label = at.jql.labels?.get(STAT[raw.toLowerCase()] ?? raw.toLowerCase());
    const column = columns[raw.toLowerCase()] ?? (label ? `labels.${label.label}` : undefined);
    if (!column) dropped.push(raw);
    else if (!fields.includes(column)) fields.push(column);
  }
  if (!fields.length) return { fields: ['key', 'title', 'state', ...(at.assignee ? ['owner'] : []), 'updated'], dropped };
  return { fields: [...['key', 'title'].filter((x) => !fields.includes(x)), ...fields].slice(0, 30), dropped };
}

const rowsOf = (s: Readonly<Partial<Record<TileSetting, string>>>, fallback: number): number => {
  const n = Number(s.num ?? s.numberToShow);
  return Number.isInteger(n) && n > 0 ? Math.min(n, 200) : fallback;
};

const NO_ASSIGNEE = 'A ticket with no assignee in Jira counts under whoever answers for this space.';

/** One tile as a panel. `saved` names the saved query a filter became, when it became one. */
export function tilePanel(t: SetupTile, filter: SetupFilter | undefined, read: FilterRead | undefined, saved: string | undefined, at: TilePlace): TileResult {
  const kind = kindOf(t);
  const title = tileTitle(t, filter);
  if (!DRAWS[kind]) return { problem: `Vantage has no form for ${kindWords(t)}` };
  const s = t.settings ?? {};
  const draw = (query: string, view: PanelView, o: { readonly fields?: readonly string[]; readonly partial: boolean; readonly dropped?: readonly string[]; readonly by?: readonly string[] }): TileDrawn => ({
    title,
    ...(o.by?.includes('owner') ? { subtitle: NO_ASSIGNEE } : {}),
    panel: { source: { items: { query, ...(o.fields ? { fields: [...o.fields] } : {}) } }, view },
    partial: o.partial,
    dropped: o.dropped ?? [],
  });
  const own = OWN[kind];
  if (own) {
    const mine = filterRead({ id: '', name: '', jql: own }, at);
    if ('problem' in mine) return { problem: mine.problem };
    const c = columnsOf(s.columnNames, at);
    return draw(`${at.items} ${mine.query} sort: ${mine.sort}`, { show: 'table', rows: rowsOf(s, 10) }, { fields: c.fields, dropped: c.dropped, partial: true });
  }
  if (t.unread) return { problem: `its settings could not be read: ${t.unread}` };
  if (t.project !== undefined && t.project !== at.projectId) return { problem: `it shows another project than ${at.jql.project}` };
  if (t.project === undefined && !filter) return { problem: 'its settings name no filter and no project' };
  if (read && 'problem' in read) return { problem: read.problem };
  const base = saved ? `saved: ${saved}` : [at.items, read?.query, `sort: ${read?.sort ?? 'updated'}`].filter(Boolean).join(' ');
  const partial = read?.partial ?? false;
  if (kind === 'filter-results-gadget') {
    const c = columnsOf(s.columnNames, at);
    return draw(base, { show: 'table', rows: rowsOf(s, 10) }, { fields: c.fields, dropped: c.dropped, partial });
  }
  const names = kind === 'two-dimensional-stats-gadget' ? [s.xstattype, s.ystattype] : [s.statType];
  const by: string[] = [];
  for (const name of names) {
    if (!name) return { problem: 'its settings do not say what it counts by' };
    const c = columnOf(name, at);
    if ('problem' in c) return c;
    by.push(c.column);
  }
  if (kind === 'pie-chart-gadget') return draw(base, { show: 'pie', x: by[0]!, total: 'count' }, { partial, by });
  // Jira's tables of counts leave finished work out unless the tile says to count it.
  const counted = s.includeResolvedIssues?.toLowerCase() === 'true' ? base : `${base} state: open`;
  if (kind === 'stats-gadget') return draw(counted, { show: 'table', x: by[0]!, total: 'count', rows: 200 }, { partial, by });
  if (by[0] === by[1]) return { problem: 'it counts one field against itself' };
  return draw(base, { show: 'stacked-bars', x: by[0]!, split: by[1]!, total: 'count' }, { partial, by });
}

/** How wide a tile sits, by how many columns its dashboard has. */
export const widthOf = (tiles: readonly Pick<SetupTile, 'column'>[]): Width => {
  const columns = new Set(tiles.map((t) => t.column)).size;
  return columns <= 1 ? 'full' : columns === 2 ? '1/2' : '1/3';
};
