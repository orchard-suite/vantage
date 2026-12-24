/**
 * Tracked work in the browser: the Work tab of a space, as the list engine
 * draws it (VAN-5017, VAN-5073) under one head: three looks (List, Board,
 * Plan), the views across the top, one query bar with its facets, and the
 * Display popover. A kind is a clause of the query, so one list holds all
 * of a space's work. Each look is a display of the same rows; a row opens
 * in the peek, and the peek opens the item's page. This lays the tab out
 * as data; the app draws it.
 */
import type { AccessibleWorkspace } from '../authz.ts';
import type { KindRow } from '../tracking/kinds.ts';
import { itemUrl } from './work-views.ts';
import { plural } from './library.ts';
import { jobOf } from '../tracking/kinds.ts';
import type { ItemState } from '../tracking/state.ts';
import { bulkBar, filterBar, SHARED_ACTS, type BulkBar, type FilterBar, type NewPlan, type WorkFilters } from './work-bulk.ts';
import type { PlanChoice } from '../tracking/plans.ts';
import { facetsOf, type Facet, type FacetCounts } from './work-facets.ts';
import { kindWords } from './work-day.ts';
import { nameOf } from './people.ts';
import type { SavedQuery } from '../tracking/saved-query.ts';
import { allOf } from '../tracking/query.ts';
import { isRequest } from '../tracking/risk.ts';
import type { LinePressure } from '../tracking/align.ts';
import { isMounted, type Display, type Source, type ViewId } from './list/display.ts';
import type { ListSource, RoadmapMount } from './list/model.ts';
import { orchestrateOf, viewHref, workHeadModel, workTabList, type WorkHeadModel } from './work-head.ts';
import type { Who } from './work-who.ts';
import { workViews, type WorkViews } from './work-saved.ts';
import { boardBar, type BoardBar, type BoardViews } from './work-board-views.ts';

export { itemUrl };

export interface WorkTabModel {
  /** How many domains and features the rows name that the catalog answered, read live (VAN-3211); absent where none. */
  readonly sited?: { readonly domains: number; readonly features: number };
  /** The kinds the list reads: every kind of the space but the agents' watchlist. */
  readonly kinds: readonly KindRow[];
  /** The kind the query names, when it names one. */
  readonly current?: KindRow;
  /** With no kind named: all the space's work across its kinds, as the query that names it (VAN-3068). */
  readonly all?: {
    readonly query: string;
    /** The department scope it opens on, for a space whose owner scope has scopes under it (VAN-3086). */
    readonly dept?: string;
    /** The scope whose lineup the Lineup look shows: the space's owner scope when it steers, else the nearest steering scope above it. */
    readonly steer?: string;
    /** It shows the Lineup look. */
    readonly lineup?: true;
  };
  /** What the engine draws, and how. */
  readonly source?: ListSource;
  readonly display?: Display & { readonly source: Source };
  /** A board's shared views, and which is open (VAN-3101). */
  readonly boardViews?: BoardViews;
  /** Where the display is kept, `<space>/<address>`. */
  readonly place: string;
  /** Everyone's default, in words, for the Display popover. */
  readonly sharedWords: string;
  /** Where an author sets the default for everyone. */
  readonly sharedApi?: string;
  /** A view the address named that the reader's own display does not open on yet: the page remembers it. */
  readonly remember?: ViewId;
  /** The roadmap surface for the lineup, when the tab shows it. */
  readonly lineupMount?: RoadmapMount;
  /** Every item of the kind, or of the space, before any narrowing. */
  readonly all_items: number;
  /** How many match the query in force. */
  readonly matched: number;
  /** What matches, by state for one kind or by state class, when the query narrows the list. */
  readonly tally?: Readonly<Record<string, number>>;
  /** For a list read by what can start (VAN-5084): how many stand in each place, and whether every blocked one comes after the same one item. */
  readonly stands?: { readonly counts: Readonly<Record<string, number>>; readonly oneRoot: boolean };
  /** The kind's items by state, or the space's by state class. */
  readonly counts: Readonly<Record<string, number>>;
  readonly facetCounts?: FacetCounts;
  /** For a request kind its reader writes: its declined items by the line each quotes (VAN-3149). */
  readonly declines?: readonly LinePressure[];
  /** The people and agents the Holder facet offers. */
  readonly who?: Who;
  /** The reader, by the address their items name them by. */
  readonly me: string;
  readonly author: boolean;
  /** The open plans of the space, for the bar's Plan menu. */
  readonly plans?: readonly PlanChoice[];
  /** The space's Plans list, where the Plan menu makes a new plan; absent where the reader may not write the space. */
  readonly newPlan?: NewPlan;
  /** For each kind the rows hold, by its address, the agent that starts on an item handed to agents; a kind no delegation covers is absent (VAN-5043). */
  readonly starts?: Readonly<Record<string, { readonly agent: string; readonly name: string }>>;
  readonly filters: WorkFilters;
  /** The query is Incoming because the address named none. */
  readonly defaulted?: true;
  /** The saved views the tab lists: the reader's own and those shared in the space. */
  readonly saved: readonly SavedQuery[];
  /** How many each view the hub keeps holds, by its id, and how many were filed today. */
  readonly viewCounts?: Readonly<Record<string, number>>;
  readonly error?: string | undefined;
}

/** The Display popover's data: where the display is kept, how it settled, and everyone's default. */
export interface WorkPop {
  readonly place: string;
  readonly display: Display & { readonly source: Source };
  readonly sharedWords: string;
  readonly sharedApi?: string;
  /** Where a kind's lifecycle is changed, for the one kind the list shows. */
  readonly lifecycle?: string;
}

/** What the list holds when the query narrows it, in one sentence and one bar of its states. */
export interface WorkTally {
  readonly text: string;
  readonly parts: readonly { readonly text: string; readonly n: number; readonly cls: ItemState['class'] }[];
  /** The sentence is the list's own first line, at every width, and not a note beside the views. */
  readonly line?: true;
}

/** The Work tab as the app draws it. */
export interface WorkView {
  readonly head: WorkHeadModel;
  /** The space has no work list yet: where to make one. */
  readonly none?: { readonly href: string };
  readonly filter: FilterBar;
  /** The facets beside the bar: Kind, Filed by, State, Holder, Filed. */
  readonly facets: readonly Facet[];
  /** The views across the top, and Save view. */
  readonly views: WorkViews;
  readonly tally?: WorkTally;
  readonly pop?: WorkPop;
  /** A request kind's front door, by its space (VAN-3029). */
  readonly door?: { readonly slug: string; /** The lines its declines quote, the most hit first, each with the declined requests that quote it. */ readonly declines?: readonly { readonly ref: string; readonly quote: string; readonly n: number; readonly keys: readonly { readonly key: string; readonly href: string }[] }[] };
  /** The Lineup look: the scope it orders, or the department that has none. */
  readonly lineup?: { readonly steer?: string; readonly dept?: string; readonly mount?: RoadmapMount };
  readonly list?: { readonly source: ListSource; readonly display: Display };
  readonly board?: BoardBar;
  readonly bulk?: BulkBar;
  readonly remember?: ViewId;
  /** Where this space's work is planned and handed out (VAN-3180 point 1). */
  readonly orchestrate: { readonly text: string; readonly href: string };
}

const CLASS_TEXT: Readonly<Record<ItemState['class'], string>> = { 'not-started': 'not started', 'in-progress': 'in progress', done: 'done', parked: 'set aside' };
/** Where work stands for a person who wants to start it, as a filter's chip says it. */
const STANDS_TEXT: Readonly<Record<string, string>> = { open: 'not done', ready: 'can start now', blocked: 'blocked', moving: 'in progress', incoming: 'new requests', aside: 'set aside', done: 'done' };
const CLASS_ORDER: readonly ItemState['class'][] = ['not-started', 'in-progress', 'done', 'parked'];

/** What a list read by what can start opens with (VAN-5084): what can start, what is blocked, and what is in progress, each said even when it is none. */
export function startSentence(counts: Readonly<Record<string, number>>, oneRoot: boolean): string {
  const [ready, blocked, moving, incoming] = (['ready', 'blocked', 'moving', 'incoming'] as const).map((k) => counts[k] ?? 0) as [number, number, number, number];
  const n = (x: number): string => x.toLocaleString('en-US');
  const by = oneRoot ? (blocked === 1 ? ', by one item' : blocked === 2 ? ', both by one item' : ', all by one item') : '';
  return [
    ready ? `${n(ready)} can start now.` : 'Nothing can start now.',
    blocked ? `${n(blocked)} ${blocked === 1 ? 'is' : 'are'} blocked${by}.` : 'None is blocked.',
    moving ? `${n(moving)} ${moving === 1 ? 'is' : 'are'} in progress.` : 'None is in progress.',
    ...(incoming ? [`${n(incoming)} new ${incoming === 1 ? 'request waits' : 'requests wait'} for an answer.`] : []),
  ].join(' ');
}

/** The sentence a narrowed list opens with: how many match, then how many stand in each state, in the lifecycle's order. */
export function tallyOf(m: WorkTabModel): WorkTally | undefined {
  if (m.stands) return { text: startSentence(m.stands.counts, m.stands.oneRoot), parts: [], line: true };
  if (!m.tally) return undefined;
  const states = m.current?.definition.states;
  const parts = (states ? states.map((s) => ({ text: s.text.toLowerCase(), n: m.tally![s.id] ?? 0, cls: s.class })) : CLASS_ORDER.map((c) => ({ text: CLASS_TEXT[c], n: m.tally![c] ?? 0, cls: c }))).filter((x) => x.n);
  // The bar counts the list; the sentence says only how it splits.
  if (!parts.length) return undefined;
  return { text: parts.length === 1 ? `All ${parts[0]!.text}` : parts.map((x) => `${x.n.toLocaleString('en-US')} ${x.text}`).join(', '), parts };
}

/** The words a field reads as on its chip, and the value as a person reads it: a kind by its word, a person by their name. */
export function tokenWords(m: WorkTabModel, field: string | undefined, value: string): { label?: string; shown?: string } {
  if (field === 'kind') {
    const k = m.kinds.find((x) => x.address === value) ?? m.current;
    return { label: 'Kind', ...(k ? { shown: kindWords(k.name, jobOf(k.definition)).many } : {}) };
  }
  if (field === 'asker' || field === 'holder' || field === 'owner') return { label: field === 'asker' ? 'Filed by' : field === 'holder' ? 'Working on it' : 'Owner', shown: value === 'me' || value === m.me ? 'You' : value === 'none' ? 'Nobody' : nameOf(value) };
  if (field === 'created') return { label: 'Created', shown: value.replace(/^-(\d+)d$/, 'last $1 days') };
  if (field === 'start') return { label: 'Work', shown: value.split(',').map((v) => STANDS_TEXT[v.trim()] ?? v).join(', ') };
  if (field === 'class') return { label: 'State', shown: CLASS_TEXT[value as ItemState['class']] ?? value };
  if (field === 'state') return { label: 'State', shown: m.current?.definition.states.find((s) => s.id === value)?.text ?? value };
  return {};
}

/** The Work tab, laid out: its head, the views, the bar and its facets, and the rows in the look the display names. */
export function workView(ws: AccessibleWorkspace, m: WorkTabModel): WorkView {
  const cur = m.current;
  const d = m.display;
  const src = m.source;
  const view = d?.view;
  const word = cur ? kindWords(cur.name, jobOf(cur.definition)).many : undefined;
  const today = m.viewCounts?.['today'];
  const words = [ws.name, `${m.all_items.toLocaleString('en-US')} ${word ? (cur && kindWords(cur.name, jobOf(cur.definition)).common ? word.toLowerCase() : word) : m.all_items === 1 ? 'item' : 'items'}`, ...(m.sited ? [`${plural(m.sited.domains, 'domain')}, ${plural(m.sited.features, 'feature')}, read live from the catalog`] : [])].join(' · ');
  const at = (query: string | undefined): string => viewHref(ws, undefined, view, { query });
  const tabs = workTabList(ws, undefined, src?.options.views ?? [], m.all?.lineup ? 'lineup' : (view ?? 'list'), { lineup: m.all?.dept !== undefined || m.all?.steer !== undefined, keep: { query: m.defaulted ? undefined : m.filters.query } });
  const head = { ...workHeadModel({ spaceName: ws.name, words, tabs }), ...(today ? { today: { text: `${today} filed today`, href: viewHref(ws, undefined, 'list', { query: 'created: today' }) } } : {}) };
  const bar = filterBar(ws, m.filters, { view, ...(m.all?.lineup ? { look: 'lineup' } : {}) }, m.error);
  const filter: FilterBar = { ...bar, tokens: bar.tokens.map((t) => ({ ...t, ...tokenWords(m, t.field, t.value) })) };
  const facets = m.facetCounts ? facetsOf({ kinds: m.kinds, current: cur, query: m.filters.query, counts: m.facetCounts, who: m.who, me: m.me, href: at }) : [];
  const views = workViews(ws, undefined, view, m.filters.query, m.viewCounts ?? {}, m.saved);
  const tally = tallyOf(m);
  const base = { head, filter, facets, views, orchestrate: orchestrateOf(ws), ...(tally ? { tally } : {}) };
  if (!cur && !m.all) return { ...base, none: { href: `/w/${encodeURIComponent(ws.slug)}/flow/new` } };
  if (m.all?.lineup) return { ...base, lineup: { ...(m.all.steer ? { steer: m.all.steer } : {}), ...(m.all.dept ? { dept: m.all.dept } : {}), ...(m.lineupMount ? { mount: m.lineupMount } : {}) } };
  if (!src || !d) return base;
  const board = m.boardViews && d.view === 'board' ? boardBar(m.boardViews, (k) => viewHref(ws, undefined, 'board', { query: m.filters.query, ...k }), { query: allOf(m.boardViews.active?.query, m.filters.query), lanes: d.lanes, props: d.props, order: d.order }) : undefined;
  // Across kinds Assign is shared, and Plan where every kind is work; picked rows all of one kind get that kind's acts.
  const byKind = (): BulkBar => {
    const bars = m.kinds.filter((k) => src.rows.some((r) => r.groups['kind'] === k.address)).map((k) => [k.address, bulkBar(k, m.starts?.[k.address], m.plans, m.newPlan)] as const);
    const plannable = bars.length && bars.every(([, b]) => b.plans);
    return { ...SHARED_ACTS, ...(plannable ? { plans: m.plans ?? [], ...(m.newPlan ? { newPlan: m.newPlan } : {}) } : {}), byKind: Object.fromEntries(bars) };
  };
  const bulk = src.pick && (d.view === 'list' || d.view === 'board' || isMounted(d.view)) ? (cur ? bulkBar(cur, m.starts?.[cur.address], m.plans, m.newPlan) : byKind()) : undefined;
  const lifecycle = cur && m.author ? `/w/${encodeURIComponent(ws.slug)}/flow/${encodeURIComponent(cur.address.slice(cur.address.indexOf('/') + 1))}` : undefined;
  return {
    ...base,
    pop: { place: m.place, display: d, sharedWords: m.sharedWords, ...(m.sharedApi ? { sharedApi: m.sharedApi } : {}), ...(lifecycle ? { lifecycle } : {}) },
    // A space's request kind has a front door its members and filers file through, named for the space (VAN-3029, VAN-3103, VAN-2027).
    ...(cur && isRequest(cur.definition) ? { door: { slug: ws.slug, ...(m.declines?.length ? { declines: m.declines.slice(0, 5).map((d) => ({ ref: d.ref, quote: d.quote, n: d.declines, keys: d.keys.slice(0, 6).map((key) => ({ key, href: `/w/${encodeURIComponent(ws.slug)}/work/${encodeURIComponent(key)}` })) })) } : {}) } } : {}),
    list: { source: src, display: d },
    ...(board ? { board } : {}),
    ...(bulk ? { bulk } : {}),
    ...(m.remember ? { remember: m.remember } : {}),
  };
}

export const WORK_CSS = `
.work-actions{display:flex;flex-wrap:wrap;gap:8px;align-items:center}
.work-move,.dec-ruling{display:flex;flex-wrap:wrap;gap:6px;align-items:center;max-width:100%}
.work-move .field,.dec-ruling .field{height:30px;min-width:min(220px,100%)}
.work-note{display:flex;flex-direction:column;gap:8px;align-items:flex-start;margin:0 0 14px}
.work-note .field{width:100%;max-width:640px}

`;
