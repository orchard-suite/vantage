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
import { isMounted, type Display, type Source, type ViewId } from './list/display.ts';
import type { ListSource } from './list/model.ts';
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
    /** The scope whose order the Lineup tab shows: the space's owner scope when it steers, else the nearest steering scope above it. */
    readonly steer?: string;
  };
  /** What the engine draws, and how. */
  readonly source?: ListSource;
  readonly display?: Display & { readonly source: Source };
  /** A board's shared views, and which is open (VAN-3101). */
  readonly boardViews?: BoardViews;
  /** The kinds the open view shows, when a tracker's board spans several: its tally is by state class, and its acts by each row's kind. */
  readonly across?: readonly KindRow[];
  /** Where the display is kept, `<space>/<address>`. */
  readonly place: string;
  /** Everyone's default, in words, for the Display popover. */
  readonly sharedWords: string;
  /** Where an author sets the default for everyone. */
  readonly sharedApi?: string;
  /** A view the address named that the reader's own display does not open on yet: the page remembers it. */
  readonly remember?: ViewId;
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
  const states = m.across ? undefined : m.current?.definition.states;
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
  const tabs = workTabList(ws, undefined, src?.options.views ?? [], view ?? 'list', { lineup: m.all?.dept !== undefined || m.all?.steer !== undefined, keep: { query: m.filters.query } });
  const head = { ...workHeadModel({ spaceName: ws.name, words, tabs }), ...(today ? { today: { text: `${today} filed today`, href: viewHref(ws, undefined, 'list', { query: 'created: today' }) } } : {}) };
  const bar = filterBar(ws, m.filters, { view }, m.error);
  const filter: FilterBar = { ...bar, tokens: bar.tokens.map((t) => ({ ...t, ...tokenWords(m, t.field, t.value) })) };
  const facets = m.facetCounts ? facetsOf({ kinds: m.kinds, current: cur, query: m.filters.query, counts: m.facetCounts, who: m.who, me: m.me, href: at }) : [];
  const views = workViews(ws, undefined, view, m.filters.query, m.viewCounts ?? {}, m.saved);
  const tally = tallyOf(m);
  const base = { head, filter, facets, views, orchestrate: orchestrateOf(ws), ...(tally ? { tally } : {}) };
  if (!cur && !m.all) return { ...base, none: { href: `/w/${encodeURIComponent(ws.slug)}/flow/new` } };
  if (!src || !d) return base;
  const board = m.boardViews && d.view === 'board' ? boardBar(m.boardViews, (k) => viewHref(ws, undefined, 'board', { query: m.filters.query, ...k }), { query: allOf(m.boardViews.active?.query, m.filters.query), lanes: d.lanes, props: d.props, order: d.order }) : undefined;
  // Across kinds Assign is shared, and Plan where every kind is work; picked rows all of one kind get that kind's acts.
  const byKind = (): BulkBar => {
    const bars = (m.across ?? m.kinds).filter((k) => src.rows.some((r) => r.groups['kind'] === k.address)).map((k) => [k.address, bulkBar(k, m.starts?.[k.address], m.plans, m.newPlan)] as const);
    const plannable = bars.length && bars.every(([, b]) => b.plans);
    return { ...SHARED_ACTS, ...(plannable ? { plans: m.plans ?? [], ...(m.newPlan ? { newPlan: m.newPlan } : {}) } : {}), byKind: Object.fromEntries(bars) };
  };
  const bulk = src.pick && (d.view === 'list' || d.view === 'board' || isMounted(d.view)) ? (cur && !m.across ? bulkBar(cur, m.starts?.[cur.address], m.plans, m.newPlan) : byKind()) : undefined;
  const lifecycle = cur && m.author ? `/w/${encodeURIComponent(ws.slug)}/flow/${encodeURIComponent(cur.address.slice(cur.address.indexOf('/') + 1))}` : undefined;
  return {
    ...base,
    pop: { place: m.place, display: d, sharedWords: m.sharedWords, ...(m.sharedApi ? { sharedApi: m.sharedApi } : {}), ...(lifecycle ? { lifecycle } : {}) },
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
/* What may answer a request already: beside the form where there is room, else under what the person wrote. */
.rq-words{position:relative;width:100%;display:flex;flex-direction:column;gap:8px;align-items:flex-start}
.rq-near{width:100%;max-width:640px;display:flex;flex-direction:column;gap:16px;margin:4px 0 6px;padding:14px 16px;border:1px solid var(--line);border-radius:var(--r-m);background:var(--panel)}
.rq-near.none{position:absolute;width:0;margin:0;padding:0;border:0}
.rq-near h2{margin:0 0 8px;font:var(--w-strong) var(--fs-s) var(--font);color:var(--ink2)}
.rq-near ul,.rp-help ul,.rj ul{list-style:none;margin:0;padding:0;display:flex;flex-direction:column;gap:12px}
.rq-near li{display:flex;gap:10px;align-items:flex-start}
.rq-near li>svg{flex:none;margin-top:2px;color:var(--muted)}
.rq-near li>div{display:flex;flex-direction:column;align-items:flex-start;gap:2px;min-width:0}
.rq-near li a{font-weight:var(--w-medium);overflow-wrap:anywhere}
.rq-near li span{color:var(--muted);font-size:var(--fs-s);line-height:1.45}
.rq-near li .btn{margin-top:6px}
.rq-near li b{font-weight:var(--w-medium);overflow-wrap:anywhere}
.rq-near .rq-turn{display:flex;align-items:center;gap:8px;margin-top:6px}
.rq-near .rq-turn>span{color:var(--ink)}
@container main (min-width:940px){.rq-near:not(.none){position:absolute;left:664px;top:0;width:calc(100% - 664px);max-width:380px;margin:0}}
.rq-where{width:100%;display:flex;flex-direction:column;gap:8px;align-items:flex-start}
.rq-else{display:flex;flex-wrap:wrap;gap:8px 10px;align-items:center;margin:0;max-width:640px;color:var(--ink2);font-size:var(--fs-s)}
.rq-types{width:100%;max-width:960px;margin:0 0 6px;padding:0;border:0}
.rq-types legend{padding:0;margin:0 0 8px}

`;
