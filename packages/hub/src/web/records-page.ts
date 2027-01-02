/**
 * A registry's records as one list (VAN-5017): a search of every word they
 * hold, which says the part each word was found in, and facets that count
 * what each choice would leave. What waits on the reader comes first, with
 * Accept and Decline in place. Every choice is in the address, and a
 * record's page reads the same address, so J and K step through exactly
 * the list the reader left.
 */
import type { AccessibleWorkspace } from '../authz.ts';
import { formsOf, findRecords, stemsOf, type Hit, type Passage } from '../decisions/find.ts';
import { leadOf } from '../decisions/lead.ts';
import { openingOf } from '../decisions/points.ts';
import { recordUrl } from '../decisions/read.ts';
import { GONE } from '../decisions/ties.ts';
import { STATUSES, STATUS_LABEL, type Decision, type DecisionStatus, type Registry, type RulingSuggestion } from '../decisions/types.ts';
import { calendarDay } from '../day.ts';
import { nameOf } from './people.ts';

/** What a reader may ask to see alone. */
export const SHOWS = ['rule', 'broken', 'excused', 'stale'] as const;
export type Show = (typeof SHOWS)[number];
const SHOW_WORDS: Readonly<Record<Show, string>> = { rule: 'Sets a rule', broken: 'Something breaks it', excused: 'Has an exception', stale: 'Cites one that no longer holds' };

export const ORDERS = ['best', 'category', 'newest'] as const;
export type Order = (typeof ORDERS)[number];
const ORDER_WORDS: Readonly<Record<Order, string>> = { best: 'Best match', category: 'By category', newest: 'Newest' };

/** What the address asks of the list; absent is everything, in the list's own order. */
export interface RecordsFilter {
  readonly status?: DecisionStatus;
  readonly category?: number;
  readonly q?: string;
  readonly show?: Show;
  readonly order?: Order;
}

/** The filter an address holds. */
export function filterOf(q: Readonly<Record<string, string | undefined>>): RecordsFilter {
  const status = STATUSES.find((s) => s === q['status']);
  const category = /^\d$/.test(q['category'] ?? '') ? Number(q['category']) : undefined;
  const words = q['q']?.trim();
  const show = SHOWS.find((s) => s === q['show']);
  const order = ORDERS.find((o) => o === q['order'] && (o !== 'best' || !!words));
  return { ...(status ? { status } : {}), ...(category !== undefined ? { category } : {}), ...(words ? { q: words } : {}), ...(show ? { show } : {}), ...(order ? { order } : {}) };
}

/** Whether a filter leaves every record in the list's own order. */
export const isWhole = (f: RecordsFilter): boolean => !Object.keys(f).length;

type Asked = { readonly [K in keyof RecordsFilter]?: RecordsFilter[K] | undefined };

/** A filter as an address holds it, with a question mark when it holds anything. */
export function filterQuery(f: Asked, registry?: string): string {
  const p = new URLSearchParams();
  if (registry) p.set('registry', registry);
  if (f.q) p.set('q', f.q);
  if (f.status) p.set('status', f.status);
  if (f.category !== undefined) p.set('category', String(f.category));
  if (f.show) p.set('show', f.show);
  if (f.order) p.set('order', f.order);
  const s = p.toString();
  return s ? `?${s}` : '';
}

/** What the hub knows of a list's records beside their text, by id. */
export interface RecordFacts {
  /** How many records cite each one. */
  readonly cited: ReadonlyMap<string, number>;
  /** Those in force whose decision cites one that is not. */
  readonly stale: ReadonlySet<string>;
  /** Those whose rule something is excused from now. */
  readonly excused: ReadonlySet<string>;
  /** How many checks fail against each one; absent when the catalog did not say. */
  readonly breaks?: ReadonlyMap<string, number>;
}
export const NO_RECORD_FACTS: RecordFacts = { cited: new Map(), stale: new Set(), excused: new Set() };

export interface RecordsModel {
  readonly ws: AccessibleWorkspace;
  readonly registries: readonly Registry[];
  /** The registry shown; absent when the space holds none. */
  readonly current?: Registry;
  /** Every record of the current registry. */
  readonly all: readonly Decision[];
  /** The proposed records the reader may rule, by id. */
  readonly ruleable: ReadonlySet<string>;
  /** Each record in an open clash, with the records it clashes with, by citation. */
  readonly clashes: ReadonlyMap<string, readonly string[]>;
  readonly facts: RecordFacts;
  readonly filter: RecordsFilter;
  /** Who rules the space's records under its ruling policy, and the layer that names them. */
  readonly ruledBy?: { readonly people: readonly string[]; readonly by: string };
}

const shows = (d: Decision, s: Show, f: RecordFacts): boolean => (s === 'rule' ? !!d.position && !GONE.has(d.status) : s === 'broken' ? !!f.breaks?.get(d.id) : s === 'excused' ? f.excused.has(d.id) : f.stale.has(d.id));
const keeps = (d: Decision, f: Asked, facts: RecordFacts): boolean => (!f.status || d.status === f.status) && (f.category === undefined || d.category === f.category) && (!f.show || shows(d, f.show, facts));
const when = (d: Decision): string => d.decidedOn ?? d.updatedOn;
/** What an order is when the address names none: the best match of a search, else by category. */
const orderOf = (f: RecordsFilter): Order => f.order ?? (f.q ? 'best' : 'category');

/**
 * The records in the order the list draws them: those that wait on the
 * reader first, then each category in the registry's order, newest first
 * within it.
 */
export function recordOrder(all: readonly Decision[], ruleable: ReadonlySet<string>, categories: readonly { readonly digit: number }[]): Decision[] {
  const waiting = all.filter((d) => ruleable.has(d.id));
  const rest = all.filter((d) => !ruleable.has(d.id));
  return [...waiting, ...categories.flatMap((c) => rest.filter((d) => d.category === c.digit)), ...rest.filter((d) => !categories.some((c) => c.digit === d.category))];
}

/** What a filter finds, in the order the list draws it: the hits with their passages, the ones that wait on the reader first unless a search ranks them. */
export function listed(m: Pick<RecordsModel, 'all' | 'ruleable' | 'facts' | 'filter'>, categories: readonly { readonly digit: number }[]): Hit[] {
  const found = findRecords(m.all, m.filter.q ?? '').filter((h) => keeps(h.record, m.filter, m.facts));
  const order = orderOf(m.filter);
  if (order === 'best') return found;
  const by = new Map(found.map((h) => [h.record.id, h]));
  const records = found.map((h) => h.record);
  const sorted = order === 'newest' ? [...records].sort((a, b) => when(b).localeCompare(when(a)) || a.ref.localeCompare(b.ref)) : records.sort((a, b) => m.all.indexOf(a) - m.all.indexOf(b));
  return recordOrder(sorted, m.ruleable, order === 'newest' ? [] : categories).map((d) => by.get(d.id)!);
}

/** Who rules, as the header says it: "Ruled by Avery Example and Blake Example". */
export function ruledByText(r: NonNullable<RecordsModel['ruledBy']>): string {
  const names = r.people.map((x) => nameOf(x));
  if (!names.length) return 'Approved by: admins';
  return `Approved by ${names.length < 3 ? names.join(' and ') : `${names.slice(0, 2).join(', ')}, and ${names.length - 2} more`}`;
}

/** A key and where it opens. */
export interface KeyLink {
  readonly ref: string;
  readonly href: string;
}

/**
 * Who signed it into being, in words: who accepted it, else its owner when the hub never saw
 * it accepted (an import, a record written ruled); who it waits on while it is proposed. Never who wrote it.
 */
export function signedBy(d: Decision): string | undefined {
  const by = d.status !== 'proposed' ? d.accepted?.by : undefined;
  const [names, says] =
    d.status === 'proposed'
      ? [d.waitsOn?.rulers.length ? d.waitsOn.rulers : d.owner ? [d.owner] : [], 'Waits on']
      : by
        ? [[by], 'Approved by']
        : [d.owner ? [d.owner] : [], 'Owned by'];
  return names.length ? `${says} ${names.map(nameOf).join(', ')}` : undefined;
}

/** One record in the list. `rule` puts Accept and Decline under it. */
export interface RecordRow {
  readonly ref: string;
  readonly href: string;
  readonly title: string;
  readonly status: DecisionStatus;
  readonly gone: boolean;
  /** How its decision opens, when no search found words in it. */
  readonly lead?: string;
  /** Where a search found its words. */
  readonly passages?: readonly Passage[];
  /** Its state, when it is not simply in force. */
  readonly state?: string;
  /** The record that took its place. */
  readonly see?: KeyLink;
  readonly clash?: readonly KeyLink[];
  /** What its rule asks of people. */
  readonly sets?: string;
  readonly on: string;
  readonly onTitle: string;
  readonly day: string;
  readonly by: number;
  readonly breaks: number;
  readonly rule: boolean;
  /** The ruling someone suggested for the reader to press, when the row is theirs to rule (VAN-3158). */
  readonly suggested?: RulingSuggestion;
}

/** A choice in a menu or a facet: a link, whether it is the one in force, and how many records it leaves. */
export interface FilterLink {
  readonly label: string;
  readonly href: string;
  readonly on: boolean;
  readonly count?: number;
}

/** One facet: its name, and its choices. */
export interface Facet {
  readonly label: string;
  readonly links: readonly FilterLink[];
}

/** The list as the page draws it, when the space holds a registry. */
export interface RecordsList {
  readonly title: string;
  readonly ruledBy?: { readonly text: string; readonly title: string };
  /** Whether the reader may write a new record here. */
  readonly create: boolean;
  /** The registries, when the space has more than one. */
  readonly registries: readonly FilterLink[];
  readonly facets: readonly Facet[];
  readonly orders: readonly FilterLink[];
  /** The search: where it goes, the filters it keeps, what it holds, and how many records it reads. */
  readonly find: { readonly action: string; readonly keep: readonly (readonly [string, string])[]; readonly q: string; readonly of: number };
  /** The patterns of the words found, for the page to mark. */
  readonly marks: readonly string[];
  /** What the list holds, in words: a bold count, then the rest. */
  readonly says: { readonly count: string; readonly rest: string; /** Nothing was asked for: the list is all there is. */ readonly whole?: boolean };
  readonly waiting: readonly RecordRow[];
  /** The rows under their category; one group with no name when a search or a day orders them. */
  readonly groups: readonly { readonly name?: string; readonly rows: readonly RecordRow[] }[];
  /** Why nothing shows: a filter matched nothing, or there is nothing yet. */
  readonly empty?: 'filtered' | 'none';
}

export interface RecordsView {
  readonly slug: string;
  /** The catalog did not answer, so what breaks each record is not known. */
  readonly silent?: true;
  /** Absent when the space holds no registry. */
  readonly list?: RecordsList;
}

const link = (ws: string, s: { readonly ref: string }): KeyLink => ({ ref: s.ref, href: recordUrl(ws, s.ref) });
const count = (n: number, one: string, many = `${one}s`): string => `${n.toLocaleString('en-US')} ${n === 1 ? one : many}`;

function row(m: RecordsModel, h: Hit, query: string, waits: boolean): RecordRow {
  const d = h.record;
  const gone = GONE.has(d.status);
  const clash = m.clashes.get(d.ref);
  const lead = leadOf(d.decision) || openingOf(d.decision);
  const signed = signedBy(d);
  return {
    ref: d.ref,
    href: `${recordUrl(d.workspace, d.ref)}${query}`,
    title: d.title,
    status: d.status,
    gone,
    ...(h.passages.length ? { passages: h.passages } : m.filter.q || !lead ? {} : { lead }),
    ...(d.status === 'accepted' ? {} : { state: STATUS_LABEL[d.status] }),
    ...(d.status === 'superseded' && d.supersededBy ? { see: link(d.workspace, d.supersededBy) } : {}),
    ...(clash?.length ? { clash: clash.map((r) => link(d.workspace, { ref: r })) } : {}),
    ...(d.position && !gone ? { sets: `Sets a rule people ${d.position.binding.toLowerCase()} follow` } : {}),
    on: when(d),
    onTitle: `${d.decidedOn ? 'Decided' : 'Last updated'}${signed ? `. ${signed}` : ''}`,
    day: calendarDay(when(d)),
    by: m.facts.cited.get(d.id) ?? 0,
    breaks: m.facts.breaks?.get(d.id) ?? 0,
    rule: waits,
    ...(waits && d.waitsOn?.suggested ? { suggested: d.waitsOn.suggested } : {}),
  };
}

/** The facets, each choice with how many records it would leave under everything else chosen. */
function facetsOf(m: RecordsModel, cur: Registry, at: (f: Asked) => string): Facet[] {
  const f = m.filter;
  const found = findRecords(m.all, f.q ?? '').map((h) => h.record);
  const left = (x: Asked): number => found.filter((d) => keeps(d, x, m.facts)).length;
  const choice = (label: string, key: 'status' | 'category' | 'show', value: string | number | undefined): FilterLink => {
    const on = f[key] === value;
    const next = { ...f, [key]: value } as Asked;
    return { label, href: at(on ? { ...f, [key]: undefined } : next), on, count: left(next) };
  };
  const some = (xs: readonly FilterLink[]): FilterLink[] => xs.filter((x) => x.count || x.on);
  const categories = some(cur.categories.map((c) => choice(c.name, 'category', c.digit)));
  const show = some(SHOWS.map((s) => choice(SHOW_WORDS[s], 'show', s)));
  return [
    { label: 'Status', links: [choice('All', 'status', undefined), ...some((['accepted', 'proposed', 'superseded', 'deprecated', 'declined'] as const).map((s) => choice(STATUS_LABEL[s], 'status', s)))] },
    ...(categories.length > 1 || f.category !== undefined ? [{ label: 'Category', links: categories }] : []),
    ...(show.length ? [{ label: 'Show', links: show }] : []),
  ];
}

export function recordsView(m: RecordsModel): RecordsView {
  const cur = m.current;
  if (!cur) return { slug: m.ws.slug };
  const f = m.filter;
  const registry = m.registries.length > 1 ? cur.prefix : undefined;
  const base = `/w/${encodeURIComponent(m.ws.slug)}/records`;
  const at = (x: Asked): string => `${base}${filterQuery(x, registry)}`;
  const query = filterQuery(f);
  const order = orderOf(f);
  const hits = listed(m, cur.categories);
  const first = (h: Hit): boolean => m.ruleable.has(h.record.id) && order !== 'best';
  const rest = hits.filter((h) => !first(h));
  const rows = (xs: readonly Hit[], waits = false): RecordRow[] => xs.map((h) => row(m, h, query, waits || m.ruleable.has(h.record.id)));
  const used = new Set(m.all.map((d) => d.category)).size;
  const facets = facetsOf(m, cur, at);
  const chosen = isWhole({ ...(f.status ? { status: f.status } : {}), ...(f.category !== undefined ? { category: f.category } : {}), ...(f.show ? { show: f.show } : {}) });
  return {
    slug: m.ws.slug,
    list: {
      title: m.registries.length > 1 ? cur.name : `${cur.prefix} records`,
      ...(m.ruledBy ? { ruledBy: { text: ruledByText(m.ruledBy), title: `By ${m.ruledBy.by}` } } : {}),
      create: m.ws.role === 'author',
      registries: m.registries.length > 1 ? m.registries.map((r) => ({ label: `${r.prefix} ${r.name}`, href: `${base}${filterQuery(f.q ? { q: f.q } : {}, r.prefix)}`, on: r.prefix === cur.prefix })) : [],
      facets,
      orders: ORDERS.filter((o) => o !== 'best' || f.q).map((o) => ({ label: ORDER_WORDS[o], href: at({ ...f, order: o === orderOf(f.q ? { q: f.q } : {}) ? undefined : o }), on: o === order })),
      find: { action: base, keep: [...new URLSearchParams(filterQuery({ ...f, q: undefined, order: f.order === 'best' ? undefined : f.order }, registry))], q: f.q ?? '', of: m.all.length },
      marks: f.q ? stemsOf(f.q).map(formsOf) : [],
      says: { count: count(hits.length, 'record'), rest: f.q ? `${hits.length === 1 ? 'says' : 'say'} “${f.q}”` : chosen ? `in ${count(used, 'category', 'categories')}` : `of ${m.all.length.toLocaleString('en-US')}`, ...(chosen && !f.q ? { whole: true } : {}) },
      waiting: rows(hits.filter(first), true),
      groups: order === 'category' ? cur.categories.map((c) => ({ name: c.name, rows: rows(rest.filter((h) => h.record.category === c.digit)) })).filter((g) => g.rows.length) : rest.length ? [{ rows: rows(rest) }] : [],
      ...(hits.length ? {} : { empty: m.all.length ? ('filtered' as const) : ('none' as const) }),
    },
  };
}

/** Where a record sits in its list, and the records before and after it, for J and K on its page. */
export interface RecordSteps {
  readonly at: number;
  readonly total: number;
  readonly prev?: string;
  readonly next?: string;
  /** The search or filter the reader came from: its words when it has them, the patterns to mark, and the way back. */
  readonly from?: { readonly q?: string; readonly marks: readonly string[]; readonly href: string };
}

export function recordSteps(order: readonly Decision[], ref: string, from?: { readonly filter: RecordsFilter; readonly href: string }): RecordSteps | undefined {
  const i = order.findIndex((d) => d.ref === ref);
  if (i < 0 || (order.length < 2 && !from)) return undefined;
  const at = (d: Decision | undefined): string | undefined => d && `${recordUrl(d.workspace, d.ref)}${from ? filterQuery(from.filter) : ''}`;
  const prev = at(order[i - 1]);
  const next = at(order[i + 1]);
  const q = from?.filter.q;
  return { at: i + 1, total: order.length, ...(prev ? { prev } : {}), ...(next ? { next } : {}), ...(from ? { from: { ...(q ? { q } : {}), marks: q ? stemsOf(q).map(formsOf) : [], href: from.href } } : {}) };
}
