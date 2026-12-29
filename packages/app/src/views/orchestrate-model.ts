/**
 * How Orchestrate reads its page (VAN-3180), pure, so each tab, the bar of
 * picks, and their tests share one answer: what the address asks for,
 * which rows that leaves, how a table orders and groups them, what a
 * filter may pick, and what a set of picks would put in a plan. Work and
 * Map read the same rows through here, so a count and a tile agree.
 */
import { NOW, TABS, type OrchestratePage, type Tab } from '../../../hub/src/web/orchestrate-page-model.ts';
import { LENSES, type OrchestrateWork, type WorkRow } from '../../../hub/src/web/orchestrate-work-model.ts';
import { typeWord as wordOfType } from '../../../hub/src/tracking/kind-words.ts';
import { resting, rowsIn } from '../../../hub/src/web/orchestrate-rest.ts';
import { judged, leavesAside, narrowedBy, OPEN, orderIn, picked, readQuery, ticked, viewNamed } from '../../../hub/src/web/orchestrate-filter.ts';

export const count = (n: number, w: string): string => `${n.toLocaleString('en-US')} ${w}${n === 1 ? '' : 's'}`;
export const and = (l: readonly string[]): string => (l.length < 2 ? (l[0] ?? '') : `${l.slice(0, -1).join(', ')} and ${l[l.length - 1]}`);
const cap = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);

/** What a type reads as: a story is a feature to the person who reads it. */
export const typeWord = (t: string | undefined): string => (t ? wordOfType(t) : '');
const SIZE_WORD: Readonly<Record<string, string>> = { s: 'Small', m: 'Medium', l: 'Large', xl: 'Extra large' };
export const sizeWord = (s: string | undefined): string => (!s ? '' : (SIZE_WORD[s.toLowerCase()] ?? cap(s)));

/** Dec 21, with its year when it is not this one. */
export const dayText = (d: string, today: string): string => new Date(`${d}T12:00:00Z`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC', ...(d.slice(0, 4) === today.slice(0, 4) ? {} : { year: 'numeric' }) });

/** The reader's day, as the hub writes days. */
export function todayHere(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** Agent time: 45 min, then 6 h 10 m. */
export const hours = (minutes: number): string => (minutes < 60 ? `${Math.round(minutes)} min` : `${Math.floor(Math.round(minutes) / 60)} h ${String(Math.round(minutes) % 60).padStart(2, '0')} m`);

/* What the address asks. */

const oneOf = <T extends string>(of: readonly T[], v: string | null): T | undefined => of.find((x) => x === v);

/**
 * The page as the address in the bar asks for it, before the hub's own
 * answer: a tab, a filter, or a sort takes at once, and what the page does
 * not hold yet is left out, for the tab to say it is reading it.
 */
export function pageAt(p: OrchestratePage, here: string): OrchestratePage {
  const u = new URL(here, 'http://hub');
  if (u.pathname !== p.base) return p;
  const { at: _at, in: _in, program: _program, view: _view, query: _query, sort: _sort, group: _group, cols: _cols, plan, now, batch, ...held } = p;
  const q = (k: string): string | undefined => u.searchParams.get(k)?.trim() || undefined;
  const tab: Tab = oneOf(TABS, u.searchParams.get('tab')) ?? (p.yours ? 'work' : 'plans');
  const at = q('at') ?? (tab === 'plans' ? NOW : undefined);
  const lens = oneOf(LENSES, u.searchParams.get('lens')) ?? 'state';
  const named = Object.fromEntries((['in', 'program', 'view', 'query', 'sort', 'group', 'cols'] as const).flatMap((k) => (q(k) ? [[k, q(k)!]] : [])));
  return { ...held, ...named, tab, lens, ...(at ? { at } : {}), ...(tab === 'plans' && plan && plan.key === at ? { plan } : {}), ...(tab === 'plans' && now && at === NOW ? { now } : {}), ...(tab === 'plans' && batch && batch.at === at ? { batch } : {}) };
}

/* The rows in view. */

/** What Work and Map draw: the rows a filter leaves, and what the hub said of the filter. */
export interface InView {
  /** The view whose name leads, and the query in force. */
  readonly view?: string;
  readonly query: string;
  readonly rows: readonly WorkRow[];
  /** How many there are: more than the rows while a page over much open work holds only the first of them. */
  readonly n: number;
  /** The hub's own answer to this very query is in: until then the page judges what it can. */
  readonly settled: boolean;
  /** Found, and more than the page draws. */
  readonly more?: number;
  readonly error?: string;
}

/** The query in force, by a view that ships, one the reader saved, or the filter itself. */
export function queryOf(p: OrchestratePage): { readonly view?: string; readonly query: string } {
  const saved = p.saved.find((s) => s.slug === p.view);
  const n = narrowedBy(p.view, p.query ?? saved?.query);
  const same = saved ?? p.saved.find((s) => s.query === n.query);
  return { query: n.query, ...(n.view ? { view: n.view } : same && same.query === n.query ? { view: same.slug } : {}) };
}

export { resting };

export function inView(p: OrchestratePage, today: string): InView {
  const n = queryOf(p);
  const w = p.work;
  if (!w) return { ...n, rows: [], n: 0, settled: false };
  const at = { query: n.query, ...(viewNamed(n.view)?.only ? { view: n.view! } : {}), ...(p.program ? { program: p.program } : {}) };
  // The first rows stand for what they were narrowed by alone: another filter waits for the rest.
  const fits = !w.rest || (w.rest.query === at.query && w.rest.view === at.view && w.rest.program === at.program);
  const settled = w.filter.query === n.query && fits;
  const kept = rowsIn(w.rows, at, settled && w.filter.keys ? new Set(w.filter.keys) : undefined, today);
  const extra = settled ? (w.filter.extra ?? []).filter((r) => !p.program || r.lane === p.program) : [];
  const rows = [...kept, ...extra];
  return { ...n, rows, n: w.rest && fits ? w.rest.n + extra.length : rows.length, settled, ...(settled && w.filter.more ? { more: w.filter.more } : {}), ...(settled && w.filter.error ? { error: w.filter.error } : {}) };
}

/* The table. */

export const COLUMNS = ['key', 'ref', 'title', 'type', 'priority', 'size', 'state', 'built', 'plan', 'program', 'epic', 'asker', 'tags', 'waits', 'frees', 'lineup', 'moved', 'created'] as const;
export type Column = (typeof COLUMNS)[number];
export const COLUMN_WORD: Readonly<Record<Column, string>> = { key: 'Key', ref: 'Ref', title: 'Title', type: 'Type', priority: 'Priority', size: 'Size', state: 'State', built: 'Built by', plan: 'In plan', program: 'Program', epic: 'Epic', asker: 'Asked by', tags: 'Tags', waits: 'Waits on', frees: 'Frees', lineup: 'Lineup', moved: 'Changed', created: 'Filed' };
const WORK_COLS: readonly Column[] = ['key', 'title', 'type', 'size', 'state', 'plan', 'created'];
const ASKED_COLS: readonly Column[] = ['ref', 'title', 'type', 'size', 'built', 'plan', 'created'];

/** Every row in view is something a person asked for: the table reads as requests, by the id each came with. */
export const asksOnly = (rows: readonly WorkRow[]): boolean => rows.length > 0 && rows.every((r) => r.request);

/** The columns drawn: the ones the address names, else the ones that suit the rows. A title is always there. */
export function columnsOf(cols: string | undefined, asked: boolean): readonly Column[] {
  const named = (cols ?? '').split(',').flatMap((c) => oneOf(COLUMNS, c.trim()) ?? []);
  if (!named.length) return asked ? ASKED_COLS : WORK_COLS;
  return COLUMNS.filter((c) => c === 'title' || named.includes(c));
}

export interface Order {
  readonly by: Column;
  readonly desc: boolean;
}

/** A query's own sort as a column's, where a column shows it. */
const SHOWN: Readonly<Record<string, string>> = { created: '-created', '-created': 'created', updated: '-moved', '-updated': 'moved' };
/** The sort in force: the column a person pressed, else the order the query itself names, as a saved view does. */
export const sortOf = (pressed: string | undefined, query: string): string | undefined => pressed ?? SHOWN[orderIn(query).sort ?? ''];

/** What the table is sorted by: the sort in force, else requests by their id and work by the day it was filed. */
export function orderOf(sort: string | undefined, asked: boolean): Order {
  const by = oneOf(COLUMNS, (sort ?? '').replace(/^-/, ''));
  return by ? { by, desc: sort!.startsWith('-') } : asked ? { by: 'ref', desc: false } : { by: 'created', desc: true };
}

const PRIORITY: Readonly<Record<string, number>> = { highest: 0, high: 1, medium: 2, low: 3, lowest: 4 };
const SIZE: Readonly<Record<string, number>> = { s: 0, small: 0, m: 1, medium: 1, l: 2, large: 2, xl: 3 };
const STATE: Readonly<Record<WorkRow['state'], number>> = { you: 0, building: 1, ready: 2, waiting: 3, aside: 4 };
export const PRIORITIES = Object.keys(PRIORITY);
const byName = (a: string, b: string): number => a.localeCompare(b, 'en', { numeric: true, sensitivity: 'base' });

/** The names a row's cells read by: its place, its epic, its plan. */
export interface Names {
  readonly lane: ReadonlyMap<string, string>;
  readonly epic: ReadonlyMap<string, string>;
  readonly plan: Readonly<Record<string, { readonly title: string }>>;
  readonly byKey: ReadonlyMap<string, WorkRow>;
  readonly lineup: ReadonlyMap<string, number>;
}

export function namesOf(p: OrchestratePage): Names {
  const w = p.work;
  const rows = [...(w?.rows ?? []).filter((r) => !r.off), ...(w?.filter.extra ?? [])];
  return {
    lane: new Map(p.lanes.map((l) => [l.id, l.name])),
    epic: new Map((w?.epics ?? []).map((e) => [e.key, e.title])),
    plan: { ...Object.fromEntries(p.plans.map((x) => [x.key, { title: x.title }])), ...(w?.plans ?? {}) },
    byKey: new Map(rows.map((r) => [r.key, r])),
    lineup: new Map((p.lineup?.keys ?? []).map((k, i) => [k, i])),
  };
}

/** The plans a row is in: its own, or, for a request, the ones its builds are in. */
export const plansOf = (r: WorkRow, n: Names): readonly string[] => [...new Set(r.request ? (r.built ?? []).flatMap((k) => n.byKey.get(k)?.plan ?? []) : r.plan ? [r.plan] : [])];

/** Its place in the lineup: its own, or its epic's. */
export const lineOf = (r: WorkRow, n: Names): number | undefined => n.lineup.get(r.key) ?? (r.epic ? n.lineup.get(r.epic) : undefined);

/** Where a row stands, in words. */
export function stateWord(r: WorkRow): string {
  if (r.epicItself) return r.says ?? (r.state === 'building' ? 'Building' : 'An epic');
  if (r.says) return r.says;
  if (r.state === 'you') return 'Needs you';
  if (resting(r)) return 'Started, nobody on it';
  return { building: 'Building', ready: 'Ready', waiting: r.request ? 'Asked for' : 'Waiting', aside: 'Set aside' }[r.state];
}

/** What a cell sorts by: a number or words, and nothing where the row has none. */
function valueOf(r: WorkRow, by: Column, n: Names): number | string | undefined {
  switch (by) {
    case 'key':
      return r.key;
    case 'ref':
      return r.ref;
    case 'title':
      return r.title;
    case 'type':
      return typeWord(r.type) || undefined;
    case 'priority':
      return r.priority === undefined ? undefined : PRIORITY[r.priority.toLowerCase()];
    case 'size':
      return r.size === undefined ? undefined : SIZE[r.size.toLowerCase()];
    case 'state':
      return STATE[r.state] * 1000 + (r.rank ?? 999);
    case 'built':
      return r.built?.[0];
    case 'plan':
      return plansOf(r, n).map((k) => n.plan[k]?.title ?? k)[0];
    case 'program':
      return r.lane && n.lane.get(r.lane);
    case 'epic':
      return r.epic && (n.epic.get(r.epic) ?? r.epic);
    case 'asker':
      return r.asker;
    case 'tags':
      return r.tags?.[0];
    case 'waits':
      return r.waits?.length || undefined;
    case 'frees':
      return r.frees || undefined;
    case 'lineup':
      return lineOf(r, n);
    case 'moved':
      return r.moved;
    case 'created':
      return r.created;
  }
}

/** Rows by one column, the ones with nothing there last either way, and among equals the newest key first, or the oldest where the oldest day leads. */
export function sorted(rows: readonly WorkRow[], o: Order, n: Names): WorkRow[] {
  return rows
    .map((r) => ({ r, v: valueOf(r, o.by, n) }))
    .sort((a, b) => {
      if (a.v === undefined || b.v === undefined) return Number(a.v === undefined) - Number(b.v === undefined) || byName(b.r.key, a.r.key);
      const d = typeof a.v === 'number' && typeof b.v === 'number' ? a.v - b.v : byName(String(a.v), String(b.v));
      return (o.desc ? -d : d) || (o.by === 'created' && !o.desc ? byName(a.r.key, b.r.key) : byName(b.r.key, a.r.key));
    })
    .map((x) => x.r);
}

export const GROUPS = ['none', 'program', 'epic', 'state', 'plan', 'when', 'type'] as const;
export type GroupBy = (typeof GROUPS)[number];
export const GROUP_BY_WORD: Readonly<Record<GroupBy, string>> = { none: 'No groups', program: 'Program', epic: 'Epic', state: 'State', plan: 'Plan', when: 'When', type: 'Type' };
export const groupOf = (g: string | undefined): GroupBy => oneOf(GROUPS, g ?? null) ?? 'none';

/** When a row moves, now to later: the first of these it is. */
const WHEN: readonly (readonly [string, (r: WorkRow) => boolean])[] = [
  ['Needs you', (r) => r.state === 'you'],
  ['Stopped before it finished', (r) => r.stopped === true],
  ['Just came free', (r) => r.freed === true],
  ['Due soon', (r) => r.due !== undefined && r.state !== 'aside'],
  ['Set aside', (r) => r.state === 'aside'],
  ['Started', (r) => r.started === true || r.state === 'building'],
  ['Waits on other work', (r) => r.state === 'waiting'],
  ['Now', (r) => r.horizon === 'now'],
  ['Next', (r) => r.horizon === 'next'],
  ['Later', () => true],
];
const whenOf = (r: WorkRow): string => WHEN.find(([, is]) => is(r))![0];
const WHEN_ORDER = ['Needs you', 'Started', 'Stopped before it finished', 'Due soon', 'Just came free', 'Now', 'Next', 'Waits on other work', 'Later', 'Set aside'];
const STATE_ORDER = ['Needs you', 'Building', 'Started, nobody on it', 'Ready', 'Waiting', 'Asked for', 'Set aside'];

export interface RowGroup {
  readonly id: string;
  readonly name: string;
  readonly rows: readonly WorkRow[];
}

/** The state a group stands for, whatever a row's own words say. */
const stateGroup = (r: WorkRow): string => (r.closed ? 'Closed' : stateWord({ ...r, says: undefined } as unknown as WorkRow));

/** The table's groups, each in the order its rows came in: a set of steps in their order, epics in the order they start in where `starts` holds it, any other the biggest first with the rest last. */
export function grouped(rows: readonly WorkRow[], by: GroupBy, n: Names, starts?: readonly { readonly epic: string }[]): readonly RowGroup[] {
  if (by === 'none') return [{ id: '', name: '', rows }];
  const name = (r: WorkRow): string | undefined => {
    if (by === 'program') return r.lane && n.lane.get(r.lane);
    if (by === 'epic') return r.epic && (n.epic.get(r.epic) ?? r.epic);
    if (by === 'plan') return plansOf(r, n).map((k) => n.plan[k]?.title ?? k)[0];
    if (by === 'type') return typeWord(r.type) || undefined;
    return by === 'when' ? whenOf(r) : stateGroup(r);
  };
  const none = { program: 'In no program', epic: 'In no epic', plan: 'In no plan', type: 'No type yet', when: 'Later', state: 'Ready' }[by];
  const out = new Map<string, WorkRow[]>();
  for (const r of rows) {
    const k = name(r) ?? none;
    (out.get(k) ?? out.set(k, []).get(k)!).push(r);
  }
  const steps = by === 'when' ? WHEN_ORDER : by === 'state' ? STATE_ORDER : by === 'epic' && starts ? starts.map((s) => n.epic.get(s.epic) ?? s.epic) : undefined;
  const place = (k: string): number => (steps ? (steps.indexOf(k) + steps.length + 1) % (steps.length + 1) : k === none ? 1 : 0);
  return [...out].map(([k, l]) => ({ id: k, name: k, rows: l })).sort((a, b) => place(a.name) - place(b.name) || (steps ? 0 : b.rows.length - a.rows.length || byName(a.name, b.name)));
}

/* The filter's lists. */

export const FIELDS = ['type', 'priority', 'size', 'start', 'tag', 'scope', 'epic', 'plan', 'asker', 'ref', 'updated', 'link'] as const;
export type Field = (typeof FIELDS)[number];
export const FIELD_WORD: Readonly<Record<Field, string>> = { type: 'Type', priority: 'Priority', size: 'Size', start: 'State', tag: 'Tag', scope: 'Program', epic: 'Epic', plan: 'Plan', asker: 'Asked by', ref: 'Ref', updated: 'Updated', link: 'Goal' };
/** Lists where one pick takes the place of another. */
export const SINGLE: ReadonlySet<Field> = new Set(['scope', 'epic', 'plan', 'asker', 'ref', 'updated', 'link']);
const START_WORD: Readonly<Record<string, string>> = { open: 'Open', ready: 'Ready', moving: 'Started', blocked: 'Waiting', incoming: 'Asked for, not answered', aside: 'Set aside', done: 'Done' };
const UPDATED_WORD: Readonly<Record<string, string>> = { today: 'Today', '-7d': 'In the last 7 days', '-30d': 'In the last 30 days', '-90d': 'In the last 90 days' };

export interface Choice {
  readonly value: string;
  readonly text: string;
  /** How many rows it would leave; none where only the hub can count. */
  readonly n?: number;
  readonly on: boolean;
}

const refStem = (ref: string): string => /^[A-Za-z]+-/.exec(ref)?.[0] ?? ref;

/** What a list of the filter offers: each value the rows hold, with how many of them the rest of the filter leaves. */
export function choicesOf(p: OrchestratePage, field: Field, query: string, today: string): readonly Choice[] {
  const w = p.work;
  if (!w) return [];
  const n = namesOf(p);
  const on = new Set((field === 'start' ? [...ticked(query, 'start'), ...ticked(query, 'state')] : ticked(query, field)).map((x) => x.toLowerCase()));
  const rest = readQuery(picked(query, field, []));
  const leaves = leavesAside(rest);
  const keys = w.filter.query === query && w.filter.keys ? new Set(w.filter.keys) : undefined;
  const all = [...w.rows.filter((r) => !r.off), ...(w.filter.query === query ? (w.filter.extra ?? []) : [])].filter((r) => {
    if (p.program && r.lane !== p.program) return false;
    if (leaves && r.state === 'aside' && !r.closed) return false;
    const is = rest ? judged(r, rest, today) : true;
    return is ?? (!keys || keys.has(r.key));
  });
  const made = new Map<string, { text: string; n: number }>();
  const put = (value: string | undefined, text: string): void => {
    if (!value) return;
    const at = made.get(value) ?? made.set(value, { text, n: 0 }).get(value)!;
    at.n++;
  };
  const none = (text: string, has: (r: WorkRow) => unknown): void => {
    const left = all.filter((r) => !has(r)).length;
    if (left) made.set('none', { text, n: left });
  };
  const list = (order?: readonly string[]): Choice[] => {
    for (const v of on) if (![...made.keys()].some((k) => k.toLowerCase() === v)) made.set(v, { text: v, n: 0 });
    const place = (v: string): number => (v === 'none' ? 1e6 : order ? (order.indexOf(v.toLowerCase()) + 1 || 1e5) : 0);
    return [...made].map(([value, x]) => ({ value, ...x, on: on.has(value.toLowerCase()) })).sort((a, b) => place(a.value) - place(b.value) || b.n - a.n || byName(a.text, b.text));
  };
  /** Values a person says with one word are one choice, which ticks them all: a bug and the problem a request asks about. */
  const byWord = (of: (r: WorkRow) => string | undefined, say: (v: string) => string, left: string, order?: readonly string[]): Choice[] => {
    const held = [...new Set([...all.flatMap((r) => of(r)?.toLowerCase() ?? []), ...[...on].filter((v) => v !== 'none')])];
    const words = [...new Set(held.map(say))].map((text) => {
      const values = held.filter((v) => say(v) === text);
      return { value: values.join(','), text, n: all.filter((r) => values.includes(of(r)?.toLowerCase() ?? '')).length, on: values.some((v) => on.has(v)) };
    });
    const place = (c: Choice): number => (order ? order.indexOf(c.text) : -c.n!);
    const bare = all.filter((r) => !of(r)).length;
    return [...words.sort((a, b) => place(a) - place(b) || byName(a.text, b.text)), ...(bare || on.has('none') ? [{ value: 'none', text: left, n: bare, on: on.has('none') }] : [])];
  };
  switch (field) {
    case 'type':
      return byWord((r) => r.type, typeWord, 'No type yet');
    case 'priority':
      for (const r of all) put(r.priority, cap(r.priority ?? ''));
      none('No priority', (r) => r.priority);
      return list(PRIORITIES);
    case 'size':
      return byWord((r) => r.size, sizeWord, 'No size', ['s', 'm', 'l', 'xl'].map(sizeWord));
    case 'start': {
      for (const r of all) put(r.ready, START_WORD[r.ready ?? ''] ?? '');
      const words = ['ready', 'moving', 'blocked', 'incoming', 'aside', 'done'];
      const held = list(words).filter((c) => c.value !== 'open' && c.value !== 'done');
      return [{ value: 'open', text: 'Open', n: all.filter((r) => !r.closed && r.state !== 'aside').length, on: on.has('open') }, ...held, { value: 'done', text: 'Done', on: on.has('done') }];
    }
    case 'tag':
      for (const r of all) for (const t of r.tags ?? []) put(t, t);
      none('No tag', (r) => r.tags?.length);
      return list();
    case 'scope':
      for (const r of all) if (p.lanes.some((l) => l.id === r.lane && l.program)) put(r.lane, n.lane.get(r.lane!)!);
      return list();
    case 'epic':
      for (const r of all) put(r.epic, n.epic.get(r.epic ?? '') ?? r.epic ?? '');
      none('In no epic', (r) => r.epic);
      return list();
    case 'plan':
      for (const r of all) put(r.plan, n.plan[r.plan ?? '']?.title ?? r.plan ?? '');
      none('In no plan', (r) => r.plan);
      return list();
    case 'asker':
      for (const r of all) put(r.asker && w.askers[r.asker], r.asker ?? '');
      return list();
    case 'ref':
      for (const r of all) put(r.ref && `${refStem(r.ref)}*`, r.ref ? refStem(r.ref).replace(/-$/, '') : '');
      return list();
    case 'updated': {
      const q = (v: string) => readQuery(`updated: ${v}`)!;
      return Object.entries(UPDATED_WORD).map(([value, text]) => ({ value, text, n: all.filter((r) => judged(r, q(value), today)).length, on: on.has(value) }));
    }
    case 'link':
      return p.goals.map((g) => ({ value: `toward=${g.key}`, text: g.title, on: on.has(`toward=${g.key}`.toLowerCase()) }));
  }
}

/** A chip's words: the field and what it holds, as a person says them. */
export function chipText(p: OrchestratePage, field: string, value: string): string {
  const n = namesOf(p);
  const lane = (v: string): string => n.lane.get(v) ?? v;
  const each = (say: (v: string) => string): string => [...new Set(value.split(',').map((v) => (v.trim().toLowerCase() === 'none' ? 'none' : say(v.trim()))))].join(' or ');
  const lead = field === 'state' ? 'State' : field === 'created' ? 'Filed' : (FIELD_WORD[field as Field] ?? cap(field));
  if (!field) return value;
  const words =
    field === 'state' || field === 'start'
      ? each((v) => (START_WORD[v] ?? v).toLowerCase())
      : field === 'type'
        ? each((v) => typeWord(v))
        : field === 'size'
          ? each((v) => sizeWord(v))
          : field === 'scope'
            ? each(lane)
            : field === 'epic'
              ? each((v) => n.epic.get(v.toUpperCase()) ?? v)
              : field === 'plan'
                ? each((v) => n.plan[v.toUpperCase()]?.title ?? v)
                : field === 'asker'
                  ? each((v) => Object.entries(p.work?.askers ?? {}).find(([, a]) => a === v)?.[0] ?? v)
                  : field === 'ref'
                    ? each((v) => v.replace(/-?\*$/, ''))
                    : field === 'updated' || field === 'created'
                      ? (UPDATED_WORD[value] ?? value).toLowerCase()
                      : field === 'link' && value.startsWith('toward=')
                        ? (p.goals.find((g) => g.key === value.slice(7))?.title ?? value.slice(7))
                        : field === 'base'
                          ? each((v) => ({ request: 'requests', insight: 'found by machines' })[v] ?? v)
                          : value;
  return field === 'base' ? cap(words) : `${lead}: ${words}`;
}

/** What a filter is called when nothing else names it: the one thing it picks by. */
export function filterName(p: OrchestratePage, v: Pick<InView, 'view' | 'query'>): string | undefined {
  const named = viewNamed(v.view)?.name ?? p.saved.find((s) => s.slug === v.view)?.name;
  if (named) return v.view === 'open' ? undefined : named;
  const own = (readQuery(v.query)?.clauses ?? []).filter((c) => !c.not && c.field !== 'state' && c.field !== 'start');
  if (own.length !== 1) return undefined;
  const words = chipText(p, own[0]!.field === 'label' && own[0]!.value.startsWith('size=') ? 'size' : own[0]!.field, own[0]!.value.replace(/^size=/, ''));
  const [, what] = /^[^:]+: (.+)$/.exec(words) ?? [];
  return cap(what ?? words);
}
