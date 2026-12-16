/**
 * The head every view of a space's work wears (VAN-5017): the board tile,
 * the kind's name, one subtitle line with the facts the hub works out as
 * chips, the actions at the right, and the view tabs: a roadmap kind's Roadmap, List, and Table, or another kind's List, Board,
 * Backlog, Table, and Tree, then Analytics and Lifecycle. The
 * Work tab, its analytics, and a kind's lifecycle editor all draw it, so
 * moving between them never moves the head. On a phone the facts fold to
 * one summary line and the tabs to one menu button.
 */
import type { AccessibleWorkspace } from '../authz.ts';
import { jobOf, rootOf, type KindDef, type KindRow } from '../tracking/kinds.ts';
import { kindWord } from '../tracking/kind-words.ts';
import { type ViewTab } from './view-tabs.ts';
import { VIEW_TEXT, VIEWS, type ViewId } from './list/display.ts';
import type { IconName } from './icons.ts';

/** The kind a head is of; absent for all of a space's work. */
export interface HeadKind {
  readonly address: string;
  readonly name: string;
}

/** A kind as a head names it: by its job's word where the space keeps one kind for the job, as the Spaces panel does. */
export const headKind = (k: Pick<KindRow, 'address' | 'name' | 'definition'>): HeadKind => ({ address: k.address, name: kindWord(k.name, jobOf(k.definition)) });

/** Where a space's work opens in a view. */
export function viewHref(ws: Pick<AccessibleWorkspace, 'slug'>, kind: string | undefined, view?: ViewId | 'lineup', keep: Readonly<Record<string, string | undefined>> = {}): string {
  const p = new URLSearchParams({ tab: 'work' });
  // A list in a space is named by its kind's slug there.
  if (kind) p.set('kind', kind.slice(kind.indexOf('/') + 1));
  for (const [k, v] of Object.entries(keep)) if (v) p.set(k, v);
  if (view === 'lineup') p.set('look', 'lineup');
  else if (view) p.set('view', view);
  return `/w/${encodeURIComponent(ws.slug)}?${p.toString()}`;
}

const VIEW_ICON: Record<ViewId, IconName> = { focus: 'target', schedule: 'board', initiatives: 'rows', ranked: 'rows', timeline: 'timeline', list: 'list', board: 'board', table: 'table', tree: 'tree', picture: 'target', heat: 'grid' };

/** The place a head stands on: a view of the rows, the lineup, analytics, or the lifecycle. */
export type HeadPlace = ViewId | 'lineup' | 'analytics' | 'lifecycle';

/** The tabs, as a row and as the phone's menu: each view the list draws, the lineup for a department, then Analytics and, for a kind, Lifecycle. */
export function workTabList(ws: Pick<AccessibleWorkspace, 'slug'>, kind: HeadKind | undefined, views: readonly ViewId[], on: HeadPlace, opts: { readonly lineup?: boolean; readonly keep?: Readonly<Record<string, string | undefined>> } = {}): { readonly label: string; readonly tabs: readonly ViewTab[] } {
  const tabs: ViewTab[] = [
    ...views.map((v) => ({ label: VIEW_TEXT[v], href: viewHref(ws, kind?.address, v, opts.keep), icon: VIEW_ICON[v], current: on === v, view: v })),
    ...(opts.lineup ? [{ label: 'Lineup', href: viewHref(ws, kind?.address, 'lineup', opts.keep), icon: 'rows' as const, current: on === 'lineup' }] : []),
    { label: 'Analytics', href: `/w/${encodeURIComponent(ws.slug)}?tab=analytics${kind ? `&kind=${encodeURIComponent(kind.address.slice(kind.address.indexOf('/') + 1))}` : ''}`, icon: 'chart', current: on === 'analytics', sep: true },
    ...(kind ? [{ label: 'Lifecycle', href: `/w/${encodeURIComponent(ws.slug)}/flow/${encodeURIComponent(kind.address.slice(kind.address.indexOf('/') + 1))}`, icon: 'flow' as const, current: on === 'lifecycle' }] : []),
  ];
  return { label: kind ? `Views of ${kind.name}` : 'Views of the work', tabs };
}

/** The head as the app draws it: the title, the subtitle's words, and the tabs. */
export interface WorkHeadModel {
  readonly title: string;
  readonly words: string;
  readonly label: string;
  readonly tabs: readonly ViewTab[];
}

/** The head's model, for a view of the work the app draws. */
export const workHeadModel = (o: { readonly kind?: HeadKind; readonly spaceName: string; readonly words: string; readonly tabs: { readonly label: string; readonly tabs: readonly ViewTab[] } }): WorkHeadModel => ({ title: o.kind ? o.kind.name : `${o.spaceName} work`, words: o.words, ...o.tabs });

/** The steps after the space in the top bar: the kind, as a key and its name, then the place. */
export function workCrumbs(ws: Pick<AccessibleWorkspace, 'slug'>, kind: HeadKind | undefined, here: string): { readonly label: string; readonly href?: string }[] {
  return [{ label: kind ? kind.name : 'Work', href: viewHref(ws, kind?.address) }, { label: here }];
}

/** The views a roadmap kind draws (VAN-3125, VAN-3168, VAN-3180): its Builders, Initiatives, and Timeline, and its items as a list and a table. No board, backlog, or tree. */
const ROADMAP_VIEWS: readonly ViewId[] = ['focus', 'schedule', 'initiatives', 'timeline', 'list', 'table'];

/**
 * The views a kind draws: a roadmap kind its three roadmap views, list,
 * and table; any other kind its board, Ranked in place of a backlog
 * (VAN-3168), and its lists, with no schedule or timeline, since its
 * items' outcomes are in another kind; all of a space's work the same,
 * less Ranked, which has no one kind's order to show.
 */
export function viewsOf(kind: { readonly definition: Pick<KindDef, 'base' | 'root'> } | undefined): readonly ViewId[] {
  if (kind && rootOf(kind.definition) === 'roadmap-item') return ROADMAP_VIEWS;
  return VIEWS.filter((v) => v !== 'timeline' && v !== 'schedule' && v !== 'initiatives' && (kind !== undefined || v !== 'ranked'));
}
