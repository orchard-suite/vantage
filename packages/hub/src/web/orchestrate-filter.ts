/**
 * The filters of the work list and of Orchestrate's Map (VAN-3180,
 * VAN-5073): a person picks them from lists, and may type one. The item
 * query (VAN-3042) stays the stored form, so a saved view reads the same
 * on every list and to an agent: a chip is one clause, and several picks
 * in one list are one clause with commas. A view that ships is a query
 * with a shape; what a person adds goes beside its clauses, and comes off
 * without them. The page judges a row by the clauses it can read off the
 * row at once, and the hub's own answer follows. Pure, so the app and the
 * hub share it.
 */
import { dateRange, parseQuery, queryText, type Clause, type ParsedQuery } from '../tracking/query.ts';
import type { CountedRow } from './orchestrate-work-model.ts';
import type { Column, GroupBy, SortBy } from './worklist-model.ts';

/** A view that ships: a name, what it holds, as a query or a rule the page reads off the rows, and how it opens. */
export interface ShippedView {
  readonly id: string;
  readonly name: string;
  readonly query: string;
  /** What no query says: what waits on the reader, and work someone started and left. */
  readonly only?: 'you' | 'resting';
  /** How it is grouped and ordered as it opens; else by what can start, the last changed first. */
  readonly group?: GroupBy;
  readonly sort?: SortBy;
  /** The columns it opens with, while it is grouped its own way. */
  readonly cols?: readonly Column[];
  /** A space's list has it, and Orchestrate, which is the reader's own work already, does not. */
  readonly space?: true;
}

export const OPEN = 'state: open';
export const VIEWS: readonly ShippedView[] = [
  { id: 'start', name: 'What can start', query: OPEN },
  { id: 'you', name: 'Needs you', query: OPEN, only: 'you' },
  { id: 'freed', name: 'Just came free', query: 'is: freed' },
  { id: 'resting', name: 'Started, nobody on it', query: OPEN, only: 'resting' },
  { id: 'incoming', name: 'Incoming', query: `created: -7d ${OPEN}`, group: 'day', sort: 'created' },
  { id: 'mine', name: 'Mine', query: 'holder: me', space: true },
  { id: 'loose', name: 'In no plan', query: `plan: none ${OPEN}` },
  { id: 'bugs', name: 'Bugs', query: `type: bug,problem ${OPEN}` },
  { id: 'untyped', name: 'No type yet', query: `type: none ${OPEN}` },
  { id: 'requests', name: 'Requests', query: `base: request ${OPEN}`, group: 'turn', sort: 'left', cols: ['type', 'state', 'askers', 'left', 'created'] },
  { id: 'look', name: 'Requests that need a look', query: 'is: needs-look', group: 'none', sort: 'left', cols: ['type', 'state', 'askers', 'left', 'created'] },
  { id: 'open', name: 'Everything open', query: OPEN, group: 'none', sort: 'created' },
  { id: 'all', name: 'Everything, with finished', query: '', group: 'none' },
];
/** Work that is out of the way until someone asks for it. */
export const APART: readonly ShippedView[] = [
  { id: 'aside', name: 'Set aside', query: 'start: aside', group: 'none' },
  { id: 'machines', name: 'Found by machines', query: `base: insight ${OPEN}`, group: 'none', sort: 'created' },
];
export const viewNamed = (id: string | undefined): ShippedView | undefined => [...VIEWS, ...APART].find((v) => v.id === id);

/** The orders a person picks for a view, as a query's sort, and what each reads as. */
export const VIEW_ORDERS: readonly { readonly sort: string; readonly word: string }[] = [
  { sort: '-created', word: 'oldest first' },
  { sort: 'created', word: 'newest first' },
  { sort: 'updated', word: 'last changed first' },
  { sort: 'age', word: 'longest where it stands first' },
];

/** The most a view puts in a plan at one press. */
export const MOST_PLANNED = 60;

/** The order and the size of a view's batch, read from its query. */
export function orderIn(query: string): { readonly sort?: string; readonly word?: string; readonly limit?: number } {
  const q = readQuery(query);
  if (!q) return {};
  const sort = q.sort ? `${q.sort.desc ? '-' : ''}${q.sort.by}` : undefined;
  const word = VIEW_ORDERS.find((o) => o.sort === sort)?.word ?? (sort ? `by ${sort.replace('-', '')}${q.sort!.desc ? ', turned round' : ''}` : undefined);
  return { ...(sort ? { sort } : {}), ...(word ? { word } : {}), ...(q.limit === undefined ? {} : { limit: q.limit }) };
}

/** A query with its order and its limit set, or taken off. */
export function withOrder(query: string, sort: string | undefined, limit: number | undefined): string {
  const q = readQuery(query);
  if (!q) return query;
  const { sort: _sort, limit: _limit, ...rest } = q;
  return [queryText(rest), ...(sort ? [`sort: ${sort}`] : []), ...(limit ? [`limit: ${limit}`] : [])].filter(Boolean).join(' ');
}

/** A view a person saved, as far as the filter reads it. */
export interface Saved {
  readonly slug: string;
  readonly query: string;
}

/** What the page is narrowed by: the view it stands in, by its id, the whole query, and what of the query a person added to the view; nothing added is told where the query does not read. */
export interface Narrowed {
  readonly view: string;
  readonly query: string;
  readonly added?: ParsedQuery;
}

/** The view and the query an address asks for: a query with no view stands in the view it says all of, and a view stays on while the query still holds it. */
export function narrowedBy(view: string | undefined, query: string | undefined, saved: readonly Saved[] = []): Narrowed {
  const own = saved.map((s) => ({ id: s.slug, query: s.query }));
  const named = viewNamed(view) ?? own.find((s) => s.id === view);
  const text = query?.trim() || (named?.query ?? OPEN);
  const on = standsIn(named, text, own);
  const added = addedTo(on.query, text);
  return { view: on.id, query: text, ...(added ? { added } : {}) };
}

const said = (c: Clause): string => `${c.not ? '-' : ''}${c.field}:${c.value.toLowerCase()}`;

/** What a query adds to a view's own, or nothing when it does not hold all the view asks. A query that says where open work stands is inside open work. */
function addedTo(own: string, query: string): ParsedQuery | undefined {
  const [base, whole] = [readQuery(own), readQuery(query)];
  if (!base || !whole) return undefined;
  const left = [...whole.clauses];
  for (const c of base.clauses) {
    const at = left.findIndex((x) => said(x) === said(c));
    if (at >= 0) left.splice(at, 1);
    else if (said(c) !== 'state:open' || !left.some((x) => x.field === 'start' && !x.not && !x.value.includes('done'))) return undefined;
  }
  return { ...whole, clauses: left };
}

/** A view's own query with what a person added after it. */
export const withAdded = (own: string, added: ParsedQuery): string => {
  const base = readQuery(own);
  return base ? queryText({ ...added, clauses: [...base.clauses, ...added.clauses], words: added.words }) : queryText(added);
};

type ViewQuery = Pick<ShippedView, 'id' | 'query'>;

/** The view a list stands in: the one its address names while the query still holds it, else the one that is this very query, else all open work, or everything. */
function standsIn(view: ViewQuery | undefined, query: string, own: readonly ViewQuery[]): ViewQuery {
  if (view && addedTo(view.query, query)) return view;
  return [...VIEWS.filter((v) => !v.only), ...APART, ...own].find((x) => x.query === query) ?? viewNamed(addedTo(OPEN, query) ? 'start' : 'all')!;
}

const list = (v: string): string[] => v.split(',').map((x) => x.trim().toLowerCase()).filter(Boolean);
const SIZES: Readonly<Record<string, string>> = { s: 's', small: 's', m: 'm', medium: 'm', l: 'l', large: 'l', xl: 'xl' };
const sizeOf = (v: string): string => SIZES[v.toLowerCase()] ?? v.toLowerCase();

/** The address each person the rows name is filtered by, by their name. */
export type Addresses = Readonly<Record<string, string>>;

/** Whether a row has what a clause asks; undefined when only the hub can say. */
function clause(r: CountedRow, c: Clause, today: string, who?: Addresses): boolean | undefined {
  const v = c.value;
  const oneOf = (have: string | undefined): boolean => (v === '*' ? !!have : v.toLowerCase() === 'none' ? !have : !!have && list(v).includes(have.toLowerCase()));
  const person = (name: string | undefined): boolean | undefined => (v.toLowerCase() === 'none' ? !name : !name ? false : who?.[name] === undefined ? undefined : who[name] === v);
  switch (c.field) {
    case 'is':
      return v === 'freed' ? r.freed === true : v === 'needs-look' ? !!r.look : undefined;
    case 'holder':
      return v === 'me' ? r.holds === true : person(r.holder);
    case 'owner':
      return v === 'me' ? r.owns === true : person(r.owner);
    case 'asker':
      return v === 'me' ? undefined : person(r.asker);
    case 'kind':
      return r.kind === undefined ? undefined : r.kind.toLowerCase() === v.toLowerCase() || undefined;
    case 'due':
      return v === 'overdue' ? r.due === 'late' : v === 'soon' ? r.due === 'soon' : undefined;
    case 'state':
      return v === 'open' ? !r.closed : undefined;
    case 'start':
      return v === 'open' ? !r.closed : list(v).includes(r.ready ?? '');
    case 'type':
      return oneOf(r.type);
    case 'priority':
      return oneOf(r.priority);
    case 'epic':
      return v === '*' || v.toLowerCase() === 'none' || /-\d+$/.test(v) ? oneOf(r.epic) : undefined;
    case 'plan':
      return v === '*' || v.toLowerCase() === 'none' || /-\d+$/.test(v) ? oneOf(r.plan) : undefined;
    case 'scope':
      return r.lane === v;
    case 'key':
      return list(v).includes(r.key.toLowerCase());
    case 'base':
      return v === 'request' ? r.request === true : undefined;
    case 'ref':
      return v.endsWith('*') ? !!r.ref?.startsWith(v.slice(0, -1)) : r.ref === v;
    case 'tag': {
      const have = r.tags ?? [];
      return v === '*' ? have.length > 0 : v.toLowerCase() === 'none' ? !have.length : list(v).some((t) => have.includes(t));
    }
    case 'label':
      if (/^(feature|domain)=/.test(v)) return v === 'feature=' ? !r.site || r.site.startsWith('domain:') : r.site === (v.startsWith('domain=') ? `domain:${v.slice(7)}` : v.slice(8)) || undefined;
      return v.startsWith('size=') ? (v === 'size=*' ? !!r.size : v === 'size=' ? !r.size : !!r.size && list(v.slice(5)).map(sizeOf).includes(sizeOf(r.size))) : undefined;
    case 'created':
    case 'updated': {
      const day = c.field === 'created' ? r.created : r.moved;
      const { from, to } = dateRange(c.field, v, today);
      return !!day && (!from || day >= from) && (!to || day < to);
    }
    default:
      return undefined;
  }
}

/** Whether a row is in a query; undefined when a part of it is the hub's to say. */
export function judged(r: CountedRow, q: ParsedQuery, today: string, who?: Addresses): boolean | undefined {
  let sure = true;
  for (const c of q.clauses) {
    const at = clause(r, c, today, who);
    if (at === undefined) sure = false;
    else if (at === c.not) return false;
  }
  if (q.any?.length || q.words.length) sure = false;
  return sure ? true : undefined;
}

/** A query's clauses, or nothing when it does not read. */
export function readQuery(text: string): ParsedQuery | undefined {
  try {
    return parseQuery(text);
  } catch {
    return undefined;
  }
}

/** Whether a query asks for open work and says no more of where it stands: work set aside is then kept out of the way, until a filter or its own view asks for it. */
export const leavesAside = (q: ParsedQuery | undefined): boolean => !!q && q.clauses.some((c) => c.field === 'state' && c.value === 'open' && !c.not) && !q.clauses.some((c) => c.field === 'start');

/** A clause as the picker names it: size, and the place in the product, are labels; a request is a kind of work. A value that is empty asks for the rows with nothing there. */
function named(c: Clause): { readonly field: string; readonly value: string } {
  const label = c.field === 'label' ? /^(size|feature|domain)=(.*)$/.exec(c.value) : null;
  if (label) return { field: label[1] === 'size' ? 'size' : 'site', value: label[2] ? (label[1] === 'domain' ? `domain:${label[2]}` : label[2]) : 'none' };
  if (c.field === 'base') return { field: 'kind', value: c.value };
  return c.field === 'ref' && c.value === '*' && c.not ? { field: 'ref', value: 'none' } : { field: c.field, value: c.value };
}

/** One of the picker's picks as a clause. */
function clauseOf(field: string, value: string): Clause {
  if (field === 'size') return { field: 'label', value: `size=${value === 'none' ? '' : value}`, not: false };
  if (field === 'site') return { field: 'label', value: value === 'none' ? 'feature=' : value.startsWith('domain:') ? `domain=${value.slice(7)}` : `feature=${value}`, not: false };
  if (field === 'kind' && (value === 'request' || value === 'insight')) return { field: 'base', value, not: false };
  if (field === 'ref' && value === 'none') return { field: 'ref', value: '*', not: true };
  return { field: field as Clause['field'], value, not: false };
}

/** What is ticked in one of the picker's lists. */
export function ticked(query: string, field: string): readonly string[] {
  const c = readQuery(query)?.clauses.find((x) => named(x).field === field && (!x.not || named(x).value === 'none'));
  return c ? named(c).value.split(',').map((x) => x.trim()).filter(Boolean) : [];
}

const PLACES = ['state', 'start'];

/** A query with a list's picks set: none takes the clause out. Where it stands (start) and whether it is open (state) are one list, so a pick of one takes the other's place. */
export function picked(query: string, field: string, values: readonly string[]): string {
  const q = readQuery(query);
  if (!q) return query;
  const place = PLACES.includes(field);
  const rest = q.clauses.filter((c) => !(named(c).field === field || (place && PLACES.includes(c.field))));
  const next = values.join(',');
  const made: Clause[] = next ? [clauseOf(field, next)] : [];
  return queryText({ ...q, clauses: [...rest, ...made] });
}

/** One thing the query asks for, as its chip reads, with the query left when it is taken off. */
export interface Chip {
  readonly field: string;
  readonly value: string;
  readonly not?: true;
  readonly rest: string;
}

/** The query as chips, one for each clause, each word, and each group of alternatives. */
export function chipsIn(query: string): readonly Chip[] {
  const q = readQuery(query);
  if (!q) return query.trim() ? [{ field: '', value: query, rest: '' }] : [];
  const without = (over: Partial<ParsedQuery>): string => queryText({ ...q, ...over });
  return [
    ...q.clauses.map((c, i): Chip => ({ ...named(c), ...(c.not && named(c).value !== 'none' ? { not: true as const } : {}), rest: without({ clauses: q.clauses.filter((_, j) => j !== i) }) })),
    ...q.words.map((w, i): Chip => ({ field: '', value: w, rest: without({ words: q.words.filter((_, j) => j !== i) }) })),
    ...(q.any ?? []).map((a, i): Chip => ({ field: '', value: queryText({ clauses: [], words: [], any: [a], columns: [] }), rest: without({ any: q.any!.filter((_, j) => j !== i) }) })),
  ];
}

/* The rows a filter keeps. */

/** Someone started it, and nobody is on it now. */
export const resting = (r: CountedRow): boolean => r.started === true && r.state !== 'building' && r.state !== 'you' && r.state !== 'aside' && !r.off;

/** What narrows the page: a view with a rule of its own, a query, and one program. */
export interface Narrow {
  readonly view?: string;
  readonly query: string;
  readonly program?: string;
  /** The address of each person the rows name, so a filter by a person reads off the rows. */
  readonly who?: Addresses;
}

/** The open rows a page keeps. `keys` is the hub's own answer to the query; without it a row is judged by what it says of itself. */
export function rowsIn<R extends CountedRow>(rows: readonly R[], at: Narrow, keys: ReadonlySet<string> | undefined, today: string): readonly R[] {
  const rule = viewNamed(at.view)?.only;
  const parsed = readQuery(at.query);
  const plain = at.query === OPEN;
  const words = parsed?.words.map((w) => w.toLowerCase()) ?? [];
  const leaves = rule !== 'you' && leavesAside(parsed);
  return rows.filter((r) => {
    if (at.program && r.lane !== at.program) return false;
    if (rule === 'you' ? r.state !== 'you' : r.off) return false;
    if (rule === 'resting' && !resting(r)) return false;
    if (leaves && r.state === 'aside') return false;
    if (plain) return true;
    if (keys) return keys.has(r.key) || (r.off === true && rule === 'you');
    // Words are the hub's to find in the whole item: until it answers, the ones a title or a key holds show.
    const text = words.length ? `${r.key} ${'title' in r ? String(r.title) : ''}`.toLowerCase() : '';
    return !parsed || (judged(r, parsed, today, at.who) !== false && words.every((w) => text.includes(w)));
  });
}
