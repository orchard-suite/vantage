/**
 * How Orchestrate and a space's Work read their page (VAN-3180, VAN-5073),
 * pure, so each tab, the bar of picks, and their tests share one answer:
 * what the address asks for, which rows that leaves, and what they are
 * called. The list and the map read the same rows through here, so a count
 * and a tile agree.
 */
import { NOW, TABS, type OrchestratePage, type Tab } from '../../../hub/src/web/orchestrate-page-model.ts';
import { LENSES, type OrchestrateWork, type WorkRow } from '../../../hub/src/web/orchestrate-work-model.ts';
import { typeWord as wordOfType } from '../../../hub/src/tracking/kind-words.ts';
import type { ParsedQuery } from '../../../hub/src/tracking/query.ts';
import { narrowedBy, resting, rowsIn, viewNamed, type Narrowed } from '../../../hub/src/web/orchestrate-filter.ts';

export const count = (n: number, w: string): string => `${n.toLocaleString('en-US')} ${w}${n === 1 ? '' : 's'}`;
export const and = (l: readonly string[]): string => (l.length < 2 ? (l[0] ?? '') : `${l.slice(0, -1).join(', ')} and ${l[l.length - 1]}`);
export const cap = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);

/** What a type reads as: a story is a feature to the person who reads it. */
export const typeWord = (t: string | undefined): string => (t ? wordOfType(t) : '');
const SIZE_WORD: Readonly<Record<string, string>> = { xs: 'Extra small', s: 'Small', m: 'Medium', l: 'Large', xl: 'Extra large' };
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
  const { at: _at, in: _in, program: _program, view: _view, query: _query, sort: _sort, group: _group, cols: _cols, rows: _rows, all: _all, plan, now, batch, ...held } = p;
  const q = (k: string): string | undefined => u.searchParams.get(k)?.trim() || undefined;
  const tab: Tab = p.of ? 'work' : (oneOf(TABS, u.searchParams.get('tab')) ?? (p.yours ? 'work' : 'plans'));
  const at = q('at') ?? (tab === 'plans' ? NOW : undefined);
  const lens = oneOf(LENSES, u.searchParams.get('lens')) ?? 'state';
  const named = Object.fromEntries((['in', 'program', 'view', 'query', 'sort', 'group', 'cols', 'rows', 'all'] as const).flatMap((k) => (q(k) ? [[k, q(k)!]] : [])));
  return { ...held, ...named, tab, lens, ...(at ? { at } : {}), ...(tab === 'plans' && plan && plan.key === at ? { plan } : {}), ...(tab === 'plans' && now && at === NOW ? { now } : {}), ...(tab === 'plans' && batch && batch.at === at ? { batch } : {}) };
}

/* The rows in view. */

/** What the list and the map draw: the rows a filter leaves, and what the hub said of the filter. */
export interface InView {
  /** The view in force, one that ships or a saved one by its slug, the whole query, and what of it a person added to the view. */
  readonly view: string;
  readonly query: string;
  readonly added?: ParsedQuery;
  readonly rows: readonly WorkRow[];
  /** How many there are: more than the rows while a page over much open work holds only the first of them. */
  readonly n: number;
  /** The hub's own answer to this very query is in: until then the page judges what it can. */
  readonly settled: boolean;
  /** Found, and more than the page draws. */
  readonly more?: number;
  readonly error?: string;
}

/** The view and the query the address asks for. */
export const queryOf = (p: OrchestratePage): Narrowed => narrowedBy(p.view, p.query, p.saved);
/** Whether a person added anything to the view in force. */
export const isNarrowed = (v: Pick<Narrowed, 'added'>): boolean => !!v.added && (v.added.clauses.length > 0 || v.added.words.length > 0 || !!v.added.any?.length);
/** The view whose own rule narrows the rows beside its query. */
export const ruleOf = (view: string): string | undefined => (viewNamed(view)?.only ? view : undefined);

export { resting };

export function inView(p: OrchestratePage, today: string): InView {
  const n = queryOf(p);
  const w = p.work;
  if (!w) return { ...n, rows: [], n: 0, settled: false };
  const rule = ruleOf(n.view);
  const at = { query: n.query, ...(rule ? { view: rule } : {}), ...(p.program ? { program: p.program } : {}) };
  // The first rows stand for what they were narrowed by alone: another filter waits for the rest.
  const fits = !w.rest || (w.rest.query === at.query && w.rest.view === at.view && w.rest.program === at.program);
  const settled = w.filter.query === n.query && fits;
  const kept = rowsIn(w.rows, { ...at, who: w.askers }, settled && w.filter.keys ? new Set(w.filter.keys) : undefined, today);
  const extra = settled && !rule ? (w.filter.extra ?? []).filter((r) => !p.program || r.lane === p.program) : [];
  const rows = [...kept, ...extra];
  return { ...n, rows, n: w.rest && fits ? w.rest.n + extra.length : rows.length, settled, ...(settled && w.filter.more ? { more: w.filter.more } : {}), ...(settled && w.filter.error ? { error: w.filter.error } : {}) };
}

/* The names. */

export const byName = (a: string, b: string): number => a.localeCompare(b, 'en', { numeric: true, sensitivity: 'base' });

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
