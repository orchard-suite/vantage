/**
 * Tracked work in the browser: the Work tab of a space, one kind or all of
 * them, as the list engine draws it (VAN-5017) under one head: the view
 * tabs, one filter bar, and the Display popover. Each view is a display of
 * the same rows; a row opens in the peek, and the peek opens the item's
 * page. This lays the tab out as data; the app draws it.
 */
import type { AccessibleWorkspace } from '../authz.ts';
import type { KindRow } from '../tracking/kinds.ts';
import { itemUrl } from './work-views.ts';
import { type DueFilter } from '../tracking/due.ts';
import { FACT_TEXT, type Fact } from '../tracking/facts.ts';
import { bulkBar, filterBar, type BulkBar, type FilterBar, type FilterMenu, type WorkFilters } from './work-bulk.ts';
import type { SavedQuery } from '../tracking/saved-query.ts';
import { allOf } from '../tracking/query.ts';
import { isRequest } from '../tracking/risk.ts';
import type { LinePressure } from '../tracking/align.ts';
import { displayWords, isMounted, type Display, type Source, type ViewId } from './list/display.ts';
import type { ListSource, RoadmapMount } from './list/model.ts';
import { viewHref, workHeadModel, workTabList, type WorkHeadModel } from './work-head.ts';
import { whoMenus, type Who } from './work-who.ts';
import { workViews, type WorkViews } from './work-saved.ts';
import { boardBar, type BoardBar, type BoardViews } from './work-board-views.ts';

export { itemUrl };

export interface WorkTabModel {
  readonly kinds: readonly KindRow[];
  readonly current?: KindRow;
  /** With no kind picked: all the space's work across its kinds, as the query that names it (VAN-3068). */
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
  /** How many match the narrowing in force. */
  readonly matched: number;
  readonly state?: string | undefined;
  readonly due?: DueFilter | undefined;
  readonly dueCounts?: { readonly overdue: number; readonly soon: number };
  readonly fact?: Fact | undefined;
  readonly factCounts: Readonly<Partial<Record<Fact, number>>>;
  /** For a request kind its reader writes: its declined items by the line each quotes (VAN-3149). */
  readonly declines?: readonly LinePressure[];
  readonly counts: Readonly<Record<string, number>>;
  /** The people and agents the Owner and Holder menus offer. */
  readonly who?: Who;
  readonly author: boolean;
  /** The agent that starts on an item of the kind handed to agents; absent where no delegation covers it (VAN-5043). */
  readonly starts?: { readonly agent: string; readonly name: string };
  readonly filters: WorkFilters;
  /** The saved views the tab lists: the reader's own and those shared in the space. */
  readonly saved: readonly SavedQuery[];
  /** How many each view the hub keeps holds, by its id. */
  readonly viewCounts?: Readonly<Record<string, number>>;
  readonly error?: string | undefined;
}

/** A fact the hub works out, as a chip that narrows the list to it, or lets go when it already does. */
export interface WorkFact {
  readonly text: string;
  readonly tone: '' | 'bad' | 'warn' | 'ok';
  readonly href: string;
  readonly on: boolean;
}

/** The Display popover's data: where the display is kept, how it settled, and everyone's default. */
export interface WorkPop {
  readonly place: string;
  readonly display: Display & { readonly source: Source };
  readonly sharedWords: string;
  readonly sharedApi?: string;
}

/** The Work tab as the app draws it. */
export interface WorkView {
  readonly head: WorkHeadModel;
  /** The space has no work list yet: where to make one. */
  readonly none?: { readonly href: string };
  readonly facts: readonly WorkFact[];
  /** The facts in words, for a phone. */
  readonly factWords: string;
  readonly filter: FilterBar;
  /** The views down the left, and Save view. */
  readonly views: WorkViews;
  readonly pop?: WorkPop;
  /** A request kind's front door, by its space (VAN-3029). */
  readonly door?: { readonly slug: string; /** The lines its declines quote, the most hit first, each with the declined requests that quote it. */ readonly declines?: readonly { readonly ref: string; readonly quote: string; readonly n: number; readonly keys: readonly { readonly key: string; readonly href: string }[] }[] };
  /** The Lineup look: the scope it orders, or the department that has none. */
  readonly lineup?: { readonly steer?: string; readonly dept?: string; readonly mount?: RoadmapMount };
  readonly list?: { readonly source: ListSource; readonly display: Display };
  readonly board?: BoardBar;
  readonly bulk?: BulkBar;
  readonly remember?: ViewId;
}

const FACT_TONE: Record<Fact, WorkFact['tone']> = { blocked: 'bad', waiting: 'warn', freed: 'ok', stale: 'bad', released: 'warn', orphan: 'warn', unproven: 'ok', quiet: 'warn', backlog: '' };

/** The facts the hub works out, each a chip that narrows the list to it, and the same in words for a phone. */
function facts(ws: AccessibleWorkspace, m: WorkTabModel, view: ViewId | undefined): { chips: WorkFact[]; words: string } {
  const k = m.current?.address;
  const keep = { query: m.filters.query, state: m.state };
  const chips: WorkFact[] = [];
  const words: string[] = [];
  for (const [f, n] of Object.entries(m.factCounts) as [Fact, number][]) {
    if (!n && f !== 'blocked') continue;
    const on = m.fact === f;
    chips.push({ text: `${n} ${FACT_TEXT[f].toLowerCase()}`, tone: FACT_TONE[f], href: viewHref(ws, k, view, { ...keep, due: m.due, fact: on ? undefined : f }), on });
    if (n) words.push(`${n} ${FACT_TEXT[f].toLowerCase()}`);
  }
  const dc = m.dueCounts;
  if (dc) {
    for (const [d, n, tone, text] of [['overdue', dc.overdue, 'bad', 'overdue'], ['soon', dc.soon, 'warn', 'due soon']] as const) {
      if (!n) continue;
      const on = m.due === d;
      chips.push({ text: `${n} ${text}`, tone, href: viewHref(ws, k, view, { ...keep, fact: m.fact, due: on ? undefined : d }), on });
      words.push(`${n} ${text}`);
    }
  }
  return { chips, words: words.join(', ') };
}

/** The menus beside the query: the kind's states and its due dates, each a link that keeps the rest. */
function menus(ws: AccessibleWorkspace, m: WorkTabModel, view: ViewId | undefined): { states?: FilterMenu; due?: FilterMenu; owner?: FilterMenu; holder?: FilterMenu; clear?: string } {
  const k = m.current;
  const keep = { query: m.filters.query, fact: m.fact };
  const states: FilterMenu | undefined = k && [{ label: 'Any state', href: viewHref(ws, k.address, view, { ...keep, due: m.due }), checked: !m.state }, ...k.definition.states.map((s) => ({ label: `${s.text} ${m.counts[s.id] ?? 0}`, href: viewHref(ws, k.address, view, { ...keep, due: m.due, state: s.id }), checked: m.state === s.id }))];
  const due: FilterMenu | undefined = m.dueCounts && [{ label: 'Any due date', href: viewHref(ws, k?.address, view, { ...keep, state: m.state }), checked: !m.due }, { label: `Overdue ${m.dueCounts.overdue}`, href: viewHref(ws, k?.address, view, { ...keep, state: m.state, due: 'overdue' }), checked: m.due === 'overdue' }, { label: `Due soon ${m.dueCounts.soon}`, href: viewHref(ws, k?.address, view, { ...keep, state: m.state, due: 'soon' }), checked: m.due === 'soon' }];
  const narrowed = m.filters.query || m.state || m.due || m.fact;
  // People and agents side by side: who owns it, who holds it, which agent works it (VAN-5017).
  const who = m.who && whoMenus(m.who, m.filters.query, (query) => viewHref(ws, k?.address, view, { query, state: m.state, due: m.due, fact: m.fact }));
  return { ...(states ? { states } : {}), ...(who ? who : {}), ...(due ? { due } : {}), ...(narrowed ? { clear: viewHref(ws, k?.address, view) } : {}) };
}

/** The Work tab, laid out: its head, filters, display, and the rows in the view the display names. */
export function workView(ws: AccessibleWorkspace, m: WorkTabModel): WorkView {
  const cur = m.current;
  const d = m.display;
  const src = m.source;
  const view = d?.view;
  const kind = cur ? { address: cur.address, name: cur.name } : undefined;
  const narrowed = [m.filters.query, m.state, m.due, m.fact].filter(Boolean).length;
  // A shared view and Mine narrow the board too, and the count says which (VAN-3101).
  const sliced = m.boardViews && d?.view === 'board' ? [m.boardViews.active ? `in ${m.boardViews.active.name}` : '', m.boardViews.mine ? 'yours' : ''].filter(Boolean).join(', ') : '';
  const count = narrowed ? `${m.matched} of ${m.all_items} match the filter` : sliced ? `${m.matched} of ${m.all_items} ${sliced}` : `${m.all_items} item${m.all_items === 1 ? '' : 's'}`;
  const words = m.all?.lineup ? (m.all.steer ? `${count}, in the order agents take them` : count) : src && d ? `${count}, ${displayWords(src.options, d)}` : count;
  const tabs = workTabList(ws, kind, src?.options.views ?? [], m.all?.lineup ? 'lineup' : (view ?? 'list'), { lineup: m.all?.dept !== undefined || m.all?.steer !== undefined, keep: { query: m.filters.query } });
  const head = workHeadModel({ ...(kind ? { kind } : {}), spaceName: ws.name, words, tabs });
  const f = facts(ws, m, view);
  const filter = filterBar(ws, cur, m.filters, { view, state: m.state, due: m.due, fact: m.fact, ...(m.all?.lineup ? { look: 'lineup' } : {}) }, menus(ws, m, view), m.error);
  const views = workViews(ws, cur?.address, view, m.filters.query, m.viewCounts ?? {}, m.saved);
  const base = { head, facts: f.chips, factWords: f.words, filter, views };
  if (!cur && !m.all) return { ...base, none: { href: `/w/${encodeURIComponent(ws.slug)}/flow/new` } };
  if (m.all?.lineup) return { ...base, lineup: { ...(m.all.steer ? { steer: m.all.steer } : {}), ...(m.all.dept ? { dept: m.all.dept } : {}), ...(m.lineupMount ? { mount: m.lineupMount } : {}) } };
  if (!src || !d) return base;
  const board = m.boardViews && d.view === 'board' ? boardBar(m.boardViews, (k) => viewHref(ws, cur?.address, 'board', { query: m.filters.query, state: m.state, due: m.due, fact: m.fact, ...k }), { query: allOf(m.boardViews.active?.query, m.filters.query), lanes: d.lanes, props: d.props, order: d.order }) : undefined;
  const bulk = cur && src.pick && (d.view === 'list' || d.view === 'board' || d.view === 'table' || isMounted(d.view)) ? bulkBar(cur, m.starts) : undefined;
  return {
    ...base,
    pop: { place: m.place, display: d, sharedWords: m.sharedWords, ...(m.sharedApi ? { sharedApi: m.sharedApi } : {}) },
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
.work-error{flex-basis:100%;margin:0;color:var(--bad-ink)}
`;
