/**
 * The filters of Orchestrate's Work and Map (VAN-3180): a person picks
 * them from lists and never types one. The item query (VAN-3042) stays
 * the stored form, so a saved view reads the same here, on a space's Work
 * tab, and to an agent: a chip is one clause, and several picks in one
 * list are one clause with commas. The page judges a row by the clauses it
 * can read off the row at once, and the hub's own answer follows. Pure, so
 * the app and the hub share it.
 */
import { dateRange, parseQuery, queryText, type Clause, type ParsedQuery } from '../tracking/query.ts';
import type { CountedRow } from './orchestrate-work-model.ts';

/** A view that ships: a name and what it holds, as a query, or a rule the page reads off the rows. */
export interface ShippedView {
  readonly id: string;
  readonly name: string;
  readonly query: string;
  /** What no query says: what waits on the reader, and work someone started and left. */
  readonly only?: 'you' | 'resting';
}

export const OPEN = 'state: open';
export const VIEWS: readonly ShippedView[] = [
  { id: 'open', name: 'Everything open', query: OPEN },
  { id: 'you', name: 'Needs you', query: OPEN, only: 'you' },
  { id: 'freed', name: 'Just came free', query: 'is: freed' },
  { id: 'resting', name: 'Started, nobody on it', query: OPEN, only: 'resting' },
  { id: 'loose', name: 'In no plan', query: `plan: none ${OPEN}` },
  { id: 'bugs', name: 'Bugs', query: `type: bug ${OPEN}` },
  { id: 'untyped', name: 'No type yet', query: `type: none ${OPEN}` },
  { id: 'requests', name: 'Requests', query: `base: request ${OPEN}` },
];
/** Work that is out of the way until someone asks for it. */
export const APART: readonly ShippedView[] = [
  { id: 'aside', name: 'Set aside', query: 'start: aside' },
  { id: 'machines', name: 'Found by machines', query: `base: insight ${OPEN}` },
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

/** What the page is narrowed by: the view in force, if a rule of its own is on, and the query. */
export interface Narrowed {
  readonly view?: string;
  readonly query: string;
}

/** The view and the query an address asks for: a query wins over the view's own, and a view's rule stays on beside it. */
export function narrowedBy(view: string | undefined, query: string | undefined): Narrowed {
  const v = viewNamed(view);
  const text = query?.trim() || v?.query || OPEN;
  const on = v?.only ? v.id : [...VIEWS, ...APART].find((x) => !x.only && x.query === text)?.id;
  return { ...(on ? { view: on } : {}), query: text };
}

const list = (v: string): string[] => v.split(',').map((x) => x.trim().toLowerCase()).filter(Boolean);
const SIZES: Readonly<Record<string, string>> = { s: 's', small: 's', m: 'm', medium: 'm', l: 'l', large: 'l', xl: 'xl' };
const sizeOf = (v: string): string => SIZES[v.toLowerCase()] ?? v.toLowerCase();

/** Whether a row has what a clause asks; undefined when only the hub can say. */
function clause(r: CountedRow, c: Clause, today: string): boolean | undefined {
  const v = c.value;
  const oneOf = (have: string | undefined): boolean => (v === '*' ? !!have : v.toLowerCase() === 'none' ? !have : !!have && list(v).includes(have.toLowerCase()));
  switch (c.field) {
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
export function judged(r: CountedRow, q: ParsedQuery, today: string): boolean | undefined {
  let sure = true;
  for (const c of q.clauses) {
    const at = clause(r, c, today);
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

/** The clause on a field, by the picker's own name for it: size is a label. */
const isOn = (field: string) => (c: Clause): boolean => (field === 'size' ? c.field === 'label' && c.value.startsWith('size=') : c.field === field);

/** What is ticked in one of the picker's lists. */
export function ticked(query: string, field: string): readonly string[] {
  const c = readQuery(query)?.clauses.find((x) => isOn(field)(x) && !x.not);
  const v = field === 'size' ? c?.value.slice(5) : c?.value;
  return v === undefined ? [] : v === '' ? ['none'] : v.split(',').map((x) => x.trim()).filter(Boolean);
}

const PLACES = ['state', 'start'];

/** A query with a list's picks set: none takes the clause out. Where it stands (start) and whether it is open (state) are one list, so a pick of one takes the other's place. */
export function picked(query: string, field: string, values: readonly string[]): string {
  const q = readQuery(query);
  if (!q) return query;
  const place = PLACES.includes(field);
  const rest = q.clauses.filter((c) => !(isOn(field)(c) || (place && PLACES.includes(c.field))));
  const next = values.join(',');
  const made: Clause[] = next ? [field === 'size' ? { field: 'label', value: `size=${next === 'none' ? '' : next}`, not: false } : { field: field as Clause['field'], value: next, not: false }] : [];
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
    ...q.clauses.map((c, i): Chip => ({ field: c.field === 'label' && c.value.startsWith('size=') ? 'size' : c.field, value: c.field === 'label' && c.value.startsWith('size=') ? c.value.slice(5) || 'none' : c.value, ...(c.not ? { not: true as const } : {}), rest: without({ clauses: q.clauses.filter((_, j) => j !== i) }) })),
    ...q.words.map((w, i): Chip => ({ field: '', value: w, rest: without({ words: q.words.filter((_, j) => j !== i) }) })),
    ...(q.any ?? []).map((a, i): Chip => ({ field: '', value: queryText({ clauses: [], words: [], any: [a], columns: [] }), rest: without({ any: q.any!.filter((_, j) => j !== i) }) })),
  ];
}
