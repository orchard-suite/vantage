/**
 * The head every view of a space's work wears (VAN-5017): the board tile,
 * the kind's name, one subtitle line with the facts the hub works out as
 * chips, the actions at the right, and the view tabs: List, Board,
 * Backlog, Timeline, Path, Table, Tree, then Analytics and Lifecycle. The
 * Work tab, its analytics, and a kind's lifecycle editor all draw it, so
 * moving between them never moves the head. On a phone the facts fold to
 * one summary line and the tabs to one menu button.
 */
import type { AccessibleWorkspace } from '../authz.ts';
import { escapeHtml } from './html.ts';
import { pageHeader } from './grammar.ts';
import { viewMenu, viewTabs, type ViewTab } from './view-tabs.ts';
import { VIEW_TEXT, VIEWS, type ViewId } from './list/display.ts';
import type { IconName } from './icons.ts';

/** The kind a head is of; absent for all of a space's work. */
export interface HeadKind {
  readonly prefix: string;
  readonly name: string;
}

/** Where a space's work opens in a view. */
export function viewHref(ws: Pick<AccessibleWorkspace, 'slug'>, kind: string | undefined, view?: ViewId | 'lineup', keep: Readonly<Record<string, string | undefined>> = {}): string {
  const p = new URLSearchParams({ tab: 'work' });
  if (kind) p.set('kind', kind);
  for (const [k, v] of Object.entries(keep)) if (v) p.set(k, v);
  if (view === 'lineup') p.set('look', 'lineup');
  else if (view) p.set('view', view);
  return `/w/${encodeURIComponent(ws.slug)}?${p.toString()}`;
}

const VIEW_ICON: Record<ViewId, IconName> = { list: 'list', board: 'board', backlog: 'rows', timeline: 'timeline', path: 'path', table: 'table', tree: 'tree' };

/** The place a head stands on: a view of the rows, the lineup, analytics, or the lifecycle. */
export type HeadPlace = ViewId | 'lineup' | 'analytics' | 'lifecycle';

/** The tabs, as a row and as the phone's menu: each view the list draws, the lineup for a department, then Analytics and, for a kind, Lifecycle. */
export function workTabList(ws: Pick<AccessibleWorkspace, 'slug'>, kind: HeadKind | undefined, views: readonly ViewId[], on: HeadPlace, opts: { readonly lineup?: boolean; readonly keep?: Readonly<Record<string, string | undefined>> } = {}): { readonly label: string; readonly tabs: readonly ViewTab[] } {
  const tabs: ViewTab[] = [
    ...views.map((v) => ({ label: VIEW_TEXT[v], href: viewHref(ws, kind?.prefix, v, opts.keep), icon: VIEW_ICON[v], current: on === v, view: v })),
    ...(opts.lineup ? [{ label: 'Lineup', href: viewHref(ws, kind?.prefix, 'lineup', opts.keep), icon: 'rows' as const, current: on === 'lineup' }] : []),
    { label: 'Analytics', href: `/w/${encodeURIComponent(ws.slug)}?tab=analytics${kind ? `&kind=${encodeURIComponent(kind.prefix)}` : ''}`, icon: 'chart', current: on === 'analytics', sep: true },
    ...(kind ? [{ label: 'Lifecycle', href: `/w/${encodeURIComponent(ws.slug)}/flow/${encodeURIComponent(kind.prefix)}`, icon: 'flow' as const, current: on === 'lifecycle' }] : []),
  ];
  return { label: kind ? `Views of ${kind.prefix}` : 'Views of the work', tabs };
}

/** The tabs as HTML, for a page the hub still draws: a row, and the phone's menu. */
export function workTabs(...args: Parameters<typeof workTabList>): { readonly row: string; readonly menu: string } {
  const { label, tabs } = workTabList(...args);
  return { row: viewTabs(label, tabs, { menuApart: true }), menu: viewMenu(label, tabs) };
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

export interface WorkHead {
  readonly kind?: HeadKind;
  /** The space's name, for the title of all its work. */
  readonly spaceName: string;
  /** The subtitle's first part, in words: "34 items, board by state". */
  readonly words: string;
  /** The facts as chips, HTML; the phone shows `factWords` instead. */
  readonly facts?: string;
  readonly factWords?: string;
  /** Buttons at the right, HTML: Filter and Display. */
  readonly actions?: string;
  /** The tabs, as a row and as the phone's menu among the actions. */
  readonly tabs: { readonly row: string; readonly menu: string };
}

/** The steps after the space in the top bar: the kind, as a key and its name, then the place. */
export function workCrumbs(ws: Pick<AccessibleWorkspace, 'slug'>, kind: HeadKind | undefined, here: string): { readonly label: string; readonly href?: string }[] {
  return [{ label: kind ? `${kind.prefix} ${kind.name}` : 'Work', href: viewHref(ws, kind?.prefix) }, { label: here }];
}

/** The views every kind draws, and those of all a space's work, which has no one hand order to rank a backlog by. */
export const viewsOf = (kind: HeadKind | undefined): readonly ViewId[] => (kind ? VIEWS : VIEWS.filter((v) => v !== 'backlog'));

/** The head: tile, title, subtitle with facts, actions, then the tabs. */
export function workHead(h: WorkHead): string {
  const header = pageHeader({ tile: { form: 'work' }, title: h.kind ? h.kind.name : `${h.spaceName} work`, sub: [escapeHtml(h.words), ...(h.facts ? [`<span class="work-facts">${h.facts}</span>`] : [])], actions: `${h.tabs.menu}${h.actions ?? ''}` });
  const sum = h.factWords ? `<p class="facts-sum">${escapeHtml(h.factWords)}</p>` : '';
  return `${header}${sum}${h.tabs.row}`;
}
