/**
 * The head every view of a space's work wears (VAN-5017): the board tile,
 * the title, one subtitle line with the facts the hub works out as chips,
 * the actions at the right, and three looks (VAN-5073): List, Board, and
 * Plan. Plan holds the roadmap's looks (Initiatives, Builders, Timeline)
 * and a department's Lineup, picked under it. The Work tab, its analytics,
 * and a kind's lifecycle editor all draw it, so moving between them never
 * moves the head. On a phone the facts fold to one summary line and the
 * tabs to one menu button.
 */
import { OFF_THE_LIST } from './off-the-list.ts';
import type { AccessibleWorkspace } from '../authz.ts';
import { jobOf, rootOf, type KindDef, type KindRow } from '../tracking/kinds.ts';
import { kindWord } from '../tracking/kind-words.ts';
import { type ViewTab } from './view-tabs.ts';
import { withClause } from './work-who.ts';
import { VIEW_TEXT, type ViewId } from './list/display.ts';

/** The kind a head is of; absent for all of a space's work. */
export interface HeadKind {
  readonly address: string;
  readonly name: string;
}

/** A kind whose items the Work tab lists. */
export function isWorkKind(def: Pick<KindDef, 'base' | 'root'>): boolean {
  const root = rootOf(def);
  return !root || !OFF_THE_LIST.includes(root);
}

/** A kind as a head names it: by its job's word where the space keeps one kind for the job, as the Spaces panel does. */
export const headKind = (k: Pick<KindRow, 'address' | 'name' | 'definition'>): HeadKind => ({ address: k.address, name: kindWord(k.name, jobOf(k.definition)) });

/** Where a space's work opens in a view. A kind is a clause of the query like any other (VAN-5073), never a place of its own. */
export function viewHref(ws: Pick<AccessibleWorkspace, 'slug'>, kind: string | undefined, view?: ViewId | 'lineup', keep: Readonly<Record<string, string | undefined>> = {}): string {
  const p = new URLSearchParams({ tab: 'work' });
  const query = kind ? withClause(keep['query'], ['kind'], `kind: ${kind}`) : keep['query'];
  // An empty query is kept: it asks for everything, where no query at all opens the list on Incoming.
  for (const [k, v] of Object.entries({ ...keep, query })) if (v || (k === 'query' && v === '')) p.set(k, v);
  if (view === 'lineup') p.set('look', 'lineup');
  else if (view) p.set('view', view);
  return `/w/${encodeURIComponent(ws.slug)}?${p.toString()}`;
}

/** The place a head stands on: a view of the rows, the lineup, analytics, or the lifecycle. */
export type HeadPlace = ViewId | 'lineup' | 'analytics' | 'lifecycle';

/** The looks Plan holds: the roadmap surface's views, and a department's lineup. */
const PLAN_LOOKS: readonly (ViewId | 'lineup')[] = ['initiatives', 'schedule', 'timeline', 'lineup'];

/** The tabs and Plan's looks, as a row and as the phone's menu: List, Board, and Plan, each where the list draws it. */
export function workTabList(ws: Pick<AccessibleWorkspace, 'slug'>, kind: HeadKind | undefined, views: readonly ViewId[], on: HeadPlace, opts: { readonly lineup?: boolean; readonly keep?: Readonly<Record<string, string | undefined>> } = {}): { readonly label: string; readonly tabs: readonly ViewTab[]; readonly looks: readonly ViewTab[] } {
  const href = (v: ViewId | 'lineup'): string => viewHref(ws, kind?.address, v, opts.keep);
  const looks: ViewTab[] = PLAN_LOOKS.filter((v) => (v === 'lineup' ? opts.lineup : views.includes(v))).map((v) => ({ label: v === 'lineup' ? 'Lineup' : VIEW_TEXT[v], href: href(v), current: on === v, view: v }));
  const tabs: ViewTab[] = [
    ...(['list', 'board'] as const).filter((v) => views.includes(v)).map((v) => ({ label: VIEW_TEXT[v], href: href(v), icon: v === 'list' ? ('list' as const) : ('board' as const), current: on === v, view: v })),
    ...(looks.length ? [{ label: 'Plan', href: looks[0]!.href, icon: 'road' as const, current: looks.some((l) => l.current) }] : []),
  ];
  return { label: kind ? `Views of ${kind.name}` : 'Views of the work', tabs, looks: looks.length > 1 && looks.some((l) => l.current) ? looks : [] };
}

/** The head as the app draws it: the title, the subtitle's words, the tabs, and Plan's looks while Plan is open. */
export interface WorkHeadModel {
  readonly title: string;
  readonly words: string;
  readonly label: string;
  readonly tabs: readonly ViewTab[];
  readonly looks: readonly ViewTab[];
  /** How many were filed today, in the accent, a link to them. */
  readonly today?: { readonly text: string; readonly href: string };
}

/** The head's model, for a view of the work the app draws: titled Work, or the kind's name where a page is about one kind. */
export const workHeadModel = (o: { readonly kind?: HeadKind; readonly spaceName: string; readonly words: string; readonly tabs: { readonly label: string; readonly tabs: readonly ViewTab[]; readonly looks: readonly ViewTab[] } }): WorkHeadModel => ({ title: o.kind ? o.kind.name : 'Work', words: o.words, ...o.tabs });

/** The steps after the space in the top bar: the kind, as a key and its name, then the place when it is not the list. */
export function workCrumbs(ws: Pick<AccessibleWorkspace, 'slug'>, kind: HeadKind | undefined, here?: string): { readonly label: string; readonly href?: string }[] {
  return [{ label: kind ? kind.name : 'Work', href: viewHref(ws, kind?.address) }, ...(here ? [{ label: here }] : [])];
}

/** The views a roadmap kind draws (VAN-3125, VAN-3180, VAN-5073): its items as a list, and Plan's Initiatives, Builders, and Timeline. No board. */
const ROADMAP_VIEWS: readonly ViewId[] = ['list', 'initiatives', 'schedule', 'timeline'];

/**
 * The views a kind draws (VAN-5073): a roadmap kind its list and its plan;
 * any other kind, and all of a space's work, the list and the board. The
 * list's hand order is a sort, so it needs no Ranked of its own.
 */
export function viewsOf(kind: { readonly definition: Pick<KindDef, 'base' | 'root'> } | undefined): readonly ViewId[] {
  if (kind && rootOf(kind.definition) === 'roadmap-item') return ROADMAP_VIEWS;
  return ['list', 'board'];
}
