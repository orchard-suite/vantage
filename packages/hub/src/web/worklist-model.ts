/**
 * The one work list, as Orchestrate's Work and a space's Work both draw it
 * (VAN-5073): how a view's rows are grouped, ordered, and counted, which
 * columns they show, and the sentence over them. What a person picked in
 * the address wins, then their own kept choices for the view, then the
 * space's, then the view's own. Pure, so the first rows a page over much
 * open work sends (orchestrate-rest.ts) are the first ones the app draws.
 */
import type { ViewDisplay } from '../prefs/display.ts';
import { typeWord } from '../tracking/kind-words.ts';
import { APART, OPEN, rowsIn, VIEWS, viewNamed } from './orchestrate-filter.ts';
import type { CountedRow } from './orchestrate-work-model.ts';

export const GROUPS = ['start', 'none', 'epic', 'plan', 'program', 'type', 'priority', 'size', 'day', 'asker', 'site', 'owner', 'holder', 'turn'] as const;
export type GroupBy = (typeof GROUPS)[number];
export const GROUP_WORD: Readonly<Record<GroupBy, string>> = { start: 'What can start', none: 'No groups', epic: 'Epic', plan: 'Plan', program: 'Program', type: 'Type', priority: 'Priority', size: 'Size', day: 'Day filed', asker: 'Filed by', site: 'Domain and feature', owner: 'Owner', holder: 'Working on it', turn: 'Whose move it is' };
/** What a group of the rows with nothing there is called. */
export const NONE_WORD: Readonly<Partial<Record<GroupBy, string>>> = { epic: 'In no epic', plan: 'In no plan', program: 'In no program', type: 'No type yet', size: 'Not sized', priority: 'No priority', site: 'No domain or feature yet', owner: 'Nobody', holder: 'Nobody', turn: 'Not a request' };
/** Whose move a request waits for, the team's first. */
export const TURNS = ['team', 'asker'] as const;
export const TURN_WORD: Readonly<Record<(typeof TURNS)[number], string>> = { team: 'Waits on the team', asker: 'Waits on the asker' };

export const COLUMNS = ['type', 'state', 'askers', 'left', 'program', 'plan', 'epic', 'priority', 'size', 'asker', 'asked', 'created', 'updated', 'site', 'owner', 'holder', 'due', 'forecast', 'parts', 'tags', 'waits', 'frees', 'built', 'age', 'failed', 'ref'] as const;
export type Column = (typeof COLUMNS)[number];
export const COLUMN_WORD: Readonly<Record<Column, string>> = { type: 'Type', state: 'State', askers: 'Asker group', left: 'Time left', program: 'Program', plan: 'In plan', epic: 'Epic', priority: 'Priority', size: 'Size', asker: 'Filed by', asked: 'Asked by', created: 'Filed', updated: 'Updated', site: 'Domain and feature', owner: 'Owner', holder: 'Working on it', due: 'Due', forecast: 'Forecast', parts: 'Parts', tags: 'Tags', waits: 'Waits on', frees: 'Frees', built: 'Built by', age: 'Since it moved', failed: 'Failed', ref: 'Outside link' };
/** The columns read apart, for the rows drawn, and only while one is shown. */
export const WIDE = ['forecast', 'parts', 'failed'] as const satisfies readonly Column[];
export type Wide = (typeof WIDE)[number];

export type SortBy = Column | 'title' | 'key' | 'lineup';
const SORTABLE: readonly SortBy[] = [...COLUMNS, 'title', 'key', 'lineup'];
/** The orders the Display menu offers; a press on any column's head sorts by that column. */
export const SORTS: readonly { readonly by: SortBy; readonly text: string }[] = [
  { by: 'updated', text: 'Updated' },
  { by: 'created', text: 'Filed' },
  { by: 'asked', text: 'Most asked for' },
  { by: 'priority', text: 'Priority' },
  { by: 'size', text: 'Size' },
  { by: 'left', text: 'Time left' },
  { by: 'title', text: 'Title' },
  { by: 'lineup', text: 'Lineup' },
];

export const ROWS = ['S', 'M', 'L'] as const;
export type RowSize = (typeof ROWS)[number];
export const ROW_WORD: Readonly<Record<RowSize, string>> = { S: 'Small', M: 'Medium', L: 'Large' };
const DENSITY = { S: 'compact', M: 'comfortable', L: 'roomy' } as const;

/** How a view is drawn. */
export interface Shape {
  readonly group: GroupBy;
  readonly sort: SortBy;
  /** The order turned round: a column pressed twice. */
  readonly turned: boolean;
  readonly cols: readonly Column[];
  readonly rows: RowSize;
}

/** What an address says of the shape, each part as typed. */
export interface ShapeAsk {
  readonly group?: string | undefined;
  readonly sort?: string | undefined;
  readonly cols?: string | undefined;
  readonly rows?: string | undefined;
}

const oneOf = <T extends string>(of: readonly T[], v: string | undefined): T | undefined => of.find((x) => x === v);
/** Names the lists used before they were one, which a kept choice or a link may still say. */
const WAS: Readonly<Record<string, string>> = { target: 'left', 'l-type': 'type', 'l-priority': 'priority', 'l-size': 'size', moved: 'updated', state: 'start', class: 'start', when: 'start', 'l-feature': 'site', domain: 'site', feature: 'site' };
const groupNamed = (v: string | undefined): GroupBy | undefined => (v === 'created' ? 'day' : (oneOf(GROUPS, v) ?? oneOf(GROUPS, WAS[v ?? ''])));
const columnNamed = (v: string): Column | undefined => oneOf(COLUMNS, v) ?? oneOf(COLUMNS, WAS[v]);
/** An order by its name: `-created` in an address and `created_r` in a kept choice are the same order turned round. */
function sortNamed(v: string | undefined): Pick<Shape, 'sort' | 'turned'> | undefined {
  if (!v) return undefined;
  const turned = v.startsWith('-') || v.endsWith('_r');
  const bare = v.replace(/^-|_r$/g, '');
  const sort = oneOf(SORTABLE, bare) ?? oneOf(SORTABLE, WAS[bare]);
  return sort ? { sort, turned } : undefined;
}
export const sortText = (s: Pick<Shape, 'sort' | 'turned'>): string => `${s.turned ? '-' : ''}${s.sort}`;

/** The columns a list opens with: where a row stands is said by its group, or by a column. */
const opensWith = (group: GroupBy): readonly Column[] => ['type', ...(group === 'start' ? [] : (['state'] as const)), 'plan', 'size', 'created'];
const colsNamed = (names: readonly string[] | undefined): readonly Column[] | undefined => {
  const named = new Set((names ?? []).flatMap((c) => columnNamed(c.trim()) ?? []));
  // Every column turned off is a choice too; names that mean nothing here are none.
  return named.size || names?.length === 0 ? COLUMNS.filter((c) => named.has(c)) : undefined;
};

/** How a view is drawn: the address first, then the reader's own choices for it, then the space's, then the order its query names, then its own. */
export function shapeOf(view: string | undefined, ask: ShapeAsk, mine?: ViewDisplay, shared?: ViewDisplay, order?: string): Shape {
  const v = viewNamed(view);
  const by = sortNamed(ask.sort) ?? sortNamed(mine?.order) ?? sortNamed(shared?.order) ?? sortNamed(order) ?? { sort: v?.sort ?? 'updated', turned: false };
  // The lineup is one order over everything, so it has no groups.
  const group = by.sort === 'lineup' ? 'none' : (groupNamed(ask.group) ?? groupNamed(mine?.group) ?? groupNamed(shared?.group) ?? v?.group ?? 'start');
  const kept = mine?.density ?? shared?.density;
  return {
    ...by,
    group,
    cols: (ask.cols === undefined ? undefined : ask.cols === 'none' ? [] : colsNamed(ask.cols.split(','))) ?? colsNamed(mine?.props) ?? colsNamed(shared?.props) ?? (group === v?.group ? v.cols : undefined) ?? opensWith(group),
    rows: oneOf(ROWS, ask.rows) ?? ROWS.find((r) => DENSITY[r] === kept) ?? 'S',
  };
}

/** The order a view comes in. */
export const viewShape = (view: string): Pick<Shape, 'sort' | 'turned'> => ({ sort: viewNamed(view)?.sort ?? 'updated', turned: false });

/** A shape as a preference keeps it. */
export const keptOf = (s: Shape): ViewDisplay => ({ group: s.group, order: `${s.sort}${s.turned ? '_r' : ''}`, props: [...s.cols], density: DENSITY[s.rows] });

/* Rows in order. */

const names = new Intl.Collator('en', { numeric: true, sensitivity: 'base' });
const PRIORITY: Readonly<Record<string, number>> = { highest: 0, high: 1, medium: 2, low: 3, lowest: 4 };
const SIZE: Readonly<Record<string, number>> = { xs: 0, s: 1, small: 1, m: 2, medium: 2, l: 3, large: 3, xl: 4 };
export const PRIORITIES = Object.keys(PRIORITY);

/** Where a row stands: a group of What can start. */
export const STANDS = ['you', 'ready', 'blocked', 'moving', 'incoming', 'aside', 'done'] as const;
export type Stand = (typeof STANDS)[number];
/** An ask that is no open item of its own waits on the reader; anything else stands where every list says it does. */
export const standOf = (r: CountedRow): Stand => (r.off ? 'you' : r.closed ? 'done' : (r.ready ?? 'ready'));
export const STAND_WORD: Readonly<Record<Stand, string>> = { you: 'Needs you', ready: 'Can start now', blocked: 'Blocked', moving: 'In progress', incoming: 'New requests', aside: 'Set aside', done: 'Done' };

/** What only the page that draws the rows knows of them. */
export interface Knows {
  /** The plan a row is in: a request's is the plan of the work that answers it. */
  readonly plan: (r: CountedRow) => string | undefined;
  /** What a key reads as, for an order by name: an epic, a plan, a place. */
  readonly name: (key: string) => string | undefined;
  readonly line: (r: CountedRow) => number | undefined;
  /** Where an epic stands in the order they start in, by its key (tracking/start-order.ts). */
  readonly starts?: (epic: string) => number | undefined;
}
export const KNOWS_KEYS: Knows = { plan: (r) => r.plan, name: () => undefined, line: () => undefined };

/** Whether a list's groups and order read from the outline of a row alone, so its first rows are known before their words are (orchestrate-rest.ts). */
export const OUTLINED = (s: Pick<Shape, 'group' | 'sort'>): boolean => ['start', 'none', 'epic', 'program', 'type', 'day', 'asker', 'turn'].includes(s.group) && ['updated', 'created', 'state', 'key', 'type', 'waits', 'frees', 'ref', 'askers', 'left', 'asked'].includes(s.sort);

/** What a row sorts by: a number, or words, and nothing where it has none. Days and counts lead with the most, everything else with the first. */
function valueOf(r: CountedRow & { readonly title?: string }, by: SortBy, k: Knows): number | string | undefined {
  const named = (key: string | undefined): string | undefined => key && (k.name(key) ?? key);
  switch (by) {
    case 'updated':
    case 'age':
      return by === 'age' ? r.since && Date.parse(r.since) : r.changed === undefined ? undefined : -r.changed;
    case 'created':
      return r.created && -Date.parse(r.created);
    case 'due':
      return r.dueOn;
    case 'type':
      return r.type && typeWord(r.type);
    case 'priority':
      return r.priority && (PRIORITY[r.priority.toLowerCase()] ?? 9);
    case 'size':
      return r.size && (SIZE[r.size.toLowerCase()] ?? 9);
    case 'state':
      return STANDS.indexOf(standOf(r));
    case 'plan':
      return named(k.plan(r));
    case 'program':
      return named(r.lane);
    case 'epic':
      return named(r.epic);
    case 'site':
      return named(r.site);
    case 'left':
      return r.left?.due;
    case 'askers':
    case 'asker':
    case 'owner':
    case 'holder':
    case 'ref':
    case 'title':
      return r[by];
    case 'tags':
      return r.tags?.[0];
    case 'built':
      return r.built?.[0];
    case 'waits':
      return r.waits?.length ? -r.waits.length : undefined;
    case 'frees':
      return r.frees ? -r.frees : undefined;
    case 'asked':
      return r.asked ? -r.asked : undefined;
    case 'key':
      return r.key;
    case 'lineup':
      return k.line(r);
    case 'forecast':
    case 'parts':
    case 'failed':
      return undefined;
  }
}

/** Rows in an order: the ones with nothing there last either way, and among equals the last changed first, then the newest. */
export function sorted<R extends CountedRow>(rows: readonly R[], s: Pick<Shape, 'sort' | 'turned'>, k: Knows = KNOWS_KEYS): R[] {
  const turn = s.turned ? -1 : 1;
  return rows
    .map((r) => ({ r, v: valueOf(r, s.sort, k) }))
    .sort((a, b) => {
      const d = a.v === undefined || a.v === '' || b.v === undefined || b.v === '' ? Number(a.v === undefined || a.v === '') - Number(b.v === undefined || b.v === '') : turn * (typeof a.v === 'number' && typeof b.v === 'number' ? a.v - b.v : names.compare(String(a.v), String(b.v)));
      return d || (s.sort === 'created' ? turn : 1) * names.compare(b.r.key, a.r.key);
    })
    .map((x) => x.r);
}

/** The group a row falls in, by the group's own id; empty for a row with nothing there. */
function groupKey(r: CountedRow, by: GroupBy, k: Knows): string {
  switch (by) {
    case 'start':
      return standOf(r);
    case 'none':
      return '';
    case 'type':
      return r.type ? typeWord(r.type) : '';
    case 'priority':
      return r.priority?.toLowerCase() ?? '';
    case 'size':
      return r.size?.toUpperCase().replace(/^(SMALL|MEDIUM|LARGE)$/, (w) => w[0]!) ?? '';
    case 'day':
      return r.created ?? '';
    case 'plan':
      return k.plan(r) ?? '';
    case 'program':
      return r.lane ?? '';
    default:
      return r[by] ?? '';
  }
}

export interface Grouped<R> {
  readonly id: string;
  readonly rows: readonly R[];
}

/** Rows in their groups, each in the order it was given: a set of steps in their order, days newest first, epics in the order they start in where that is known, any other the biggest first, and the rows with nothing there last. */
export function groupedBy<R extends CountedRow>(rows: readonly R[], by: GroupBy, k: Knows = KNOWS_KEYS): readonly Grouped<R>[] {
  if (by === 'none') return rows.length ? [{ id: '', rows }] : [];
  const out = new Map<string, R[]>();
  for (const r of rows) {
    const id = groupKey(r, by, k);
    (out.get(id) ?? out.set(id, []).get(id)!).push(r);
  }
  const step = (id: string): number => (by === 'turn' ? (TURNS as readonly string[]).indexOf(id) : by === 'start' ? (STANDS as readonly string[]).indexOf(id) : by === 'priority' ? (PRIORITY[id] ?? 9) : by === 'size' ? (SIZE[id.toLowerCase()] ?? 9) : by === 'epic' && k.starts ? (k.starts(id) ?? Infinity) : 0);
  const before = (a: number, b: number): number => (a === b ? 0 : a - b);
  return [...out]
    .map(([id, l]) => ({ id, rows: l }))
    .sort((a, b) => Number(!a.id) - Number(!b.id) || before(step(a.id), step(b.id)) || (by === 'day' ? names.compare(b.id, a.id) : by === 'start' ? 0 : b.rows.length - a.rows.length) || names.compare(a.id, b.id));
}

/* Counts and words. */

/** How a set of rows stands, and what of it was asked for: all a head says of its group. */
export interface Head {
  readonly id: string;
  readonly n: number;
  /** How many of it can start now. */
  readonly can: number;
  readonly asked: number;
  /** For a day: how many each person filed, by name, the most first. */
  readonly by?: readonly (readonly [string, number])[];
}

export function headOf(id: string, rows: readonly CountedRow[], day = false): Head {
  const by = new Map<string, number>();
  if (day) for (const r of rows) by.set(r.asker ?? '', (by.get(r.asker ?? '') ?? 0) + 1);
  return { id, n: rows.length, can: rows.filter((r) => standOf(r) === 'ready').length, asked: rows.filter((r) => r.request).length, ...(day ? { by: [...by].sort((a, b) => b[1] - a[1] || names.compare(a[0], b[0])) } : {}) };
}

export type Tally = Readonly<Record<Stand, number>>;
export function tallyOf(rows: readonly CountedRow[]): Tally {
  const t = Object.fromEntries(STANDS.map((s) => [s, 0])) as Record<Stand, number>;
  for (const r of rows) t[standOf(r)]++;
  return t;
}

const num = (n: number): string => n.toLocaleString('en-US');
const some = (n: number, one: string, many: string): string => `${num(n)} ${n === 1 ? one : many}`;

/** The one sentence over a list: what can start, what stands in the way, and what waits for an answer. */
export function sentenceOf(t: Tally, view?: string): string {
  if (view === 'aside') return t.aside ? `${some(t.aside, 'item', 'items')} set aside until you bring ${t.aside === 1 ? 'it' : 'them'} back.` : 'Nothing here right now.';
  const says = [
    ...(t.you ? [`${some(t.you, 'ask waits', 'asks wait')} for you.`] : []),
    ...(t.ready ? [`${num(t.ready)} can start now.`] : []),
    ...(t.blocked ? [`${num(t.blocked)} ${t.blocked === 1 ? 'is' : 'are'} blocked.`] : []),
    ...(t.moving ? [`${num(t.moving)} ${t.moving === 1 ? 'is' : 'are'} in progress.`] : []),
    ...(t.incoming ? [`${some(t.incoming, 'new request waits', 'new requests wait')} for an answer.`] : []),
  ];
  return says.join(' ') || 'Nothing here right now.';
}

/** What came in on a day, and from whom: `me` is the reader's own name. */
export function daySentence(h: Head, me: string | undefined): string {
  const work = h.n - h.asked;
  const what = [...(h.asked ? [some(h.asked, 'request', 'requests')] : []), ...(work ? [some(work, 'work item', 'work items')] : [])].join(' and ');
  const who = (h.by ?? []).filter(([name]) => name).map(([name, n]) => ({ name: name === me ? 'you' : name, n }));
  const named = who.reduce((s, x) => s + x.n, 0);
  const from = !who.length ? '' : who.length === 1 && named === h.n ? `, ${h.n === 1 ? '' : 'all '}from ${who[0]!.name}` : `; ${listed(who.slice(0, 3).map((x) => `${num(x.n)} from ${x.name}`), who.length - 3)}`;
  return `${num(h.n)} filed: ${what}${from}.`;
}
const listed = (l: readonly string[], more: number): string => (more > 0 ? `${l.join(', ')}, and more` : l.length < 2 ? (l[0] ?? '') : `${l.slice(0, -1).join(', ')} and ${l[l.length - 1]}`);

/** How many of the open rows each view that ships holds; What can start says what can. What only the hub finds (finished work, a machine's card) is not here. */
export function viewCounts(rows: readonly CountedRow[], program: string | undefined, today: string): Readonly<Record<string, number>> {
  const at = program ? { program } : {};
  return Object.fromEntries(
    [...VIEWS, ...APART].flatMap((v) => {
      if (v.id === 'all' || v.id === 'machines') return [];
      const held = rowsIn(rows, { ...at, query: v.query || OPEN, ...(v.only ? { view: v.id } : {}) }, undefined, today);
      return [[v.id, v.id === 'start' ? held.filter((r) => r.ready === 'ready').length : held.length] as const];
    }),
  );
}

/** Rows a group shows, and a list with no groups shows, before the reader asks for the rest. */
export const FEW = 20;
export const MANY = 120;

/** The first rows of a list as it opens, and its groups' heads: what a page over much open work sends, up to `most` rows. */
export function firstOf<R extends CountedRow>(rows: readonly R[], shape: Pick<Shape, 'group' | 'sort' | 'turned'>, most: number): { readonly rows: readonly R[]; readonly heads: readonly Head[] } {
  const groups = groupedBy(sorted(rows, shape), shape.group);
  const each = shape.group === 'none' ? MANY : FEW;
  const out: R[] = [];
  for (const g of groups) out.push(...g.rows.slice(0, Math.min(each, Math.max(0, most - out.length))));
  return { rows: out, heads: groups.map((g) => headOf(g.id, g.rows, shape.group === 'day')) };
}

