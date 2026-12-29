/**
 * One dashboard's page (VAN-5058, VAN-5059 point 12): each of its widgets
 * in the order its person set, read at its size through the widget
 * registry (`widgets/read.ts`) as the reader. A person's own opens beside
 * Today, under the tabs there; a space's opens on the space's page
 * (room-page.ts). The Inbox is read only when a widget on it needs it.
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import type { AccessibleWorkspace } from '../authz.ts';
import { deskOf } from '../desk/held.ts';
import { dayOf } from '../day.ts';
import { homeTabs } from '../dashboards/tabs.ts';
import { dashboardVersion, mayChangeDashboards, openDashboard, type OpenDashboard } from '../dashboards/write.ts';
import { markOpened } from '../dashboards/repo.ts';
import { ownHand } from '../badges/did.ts';
import { OVERVIEW } from '../dashboards/model.ts';
import { memo, readSlot, type Inbox, type WidgetEnv } from '../widgets/read.ts';
import { spaceName } from './library.ts';
import { boardFilters, filtersFrom } from '../widgets/panel/filters.ts';
import type { DashboardBoard, DashboardModel } from './dashboard-model.ts';

/** What every widget on one page shares; `here` is the space whose dashboard it is. */
export function widgetEnv(ctx: AppContext, p: Principal, workspaces: readonly AccessibleWorkspace[], here?: string): WidgetEnv {
  const names = new Map(workspaces.map((w) => [w.slug, spaceName(w, p.userId)]));
  let inbox: Promise<Inbox> | undefined;
  return { ctx, p, inbox: () => (inbox ??= deskOf(ctx, p, (s) => names.get(s) ?? s)), day: dayOf(), once: memo(), ...(here ? { here } : {}) };
}

/** A dashboard with each widget read, and a note that someone opened it. */
export async function readBoard(ctx: AppContext, p: Principal, o: OpenDashboard, base: WidgetEnv, query: Readonly<Record<string, string | undefined>> = {}): Promise<DashboardBoard> {
  const { ws, row } = o;
  // Its panels read over the range and the choices the reader set in the address, else the dashboard's own (VAN-5072).
  const filters = filtersFrom(row.filters, query);
  const env: WidgetEnv = { ...base, filters };
  const bar = row.filters.vars?.length || row.widgets.some((w) => w.kind === 'panel');
  const [widgets] = await Promise.all([Promise.all(row.widgets.map((w) => readSlot(env, w))), row.id ? markOpened(ctx.db, row.id, ownHand(p) ? p.userId : null) : undefined]);
  const shared = !(ws.kind === 'personal' && ws.owner_user_id === p.userId);
  ctx.log.debug('dashboard.render', { userId: p.userId, workspace: ws.slug, slug: row.slug, widgets: widgets.length, hub: o.hub });
  return { ref: `${ws.slug}/${row.slug}`, workspace: ws.slug, slug: row.slug, name: row.name, ...(shared ? { space: ws.name } : {}), canEdit: mayChangeDashboards(p, ws), ...(row.slug === OVERVIEW ? { overview: true } : {}), ...(o.hub ? { hub: true } : {}), version: dashboardVersion(row), widgets, ...(bar ? { filters: boardFilters(row.filters, filters) } : {}) };
}

/** A dashboard as a tab beside Today. */
export async function dashboardModel(ctx: AppContext, p: Principal, workspaces: readonly AccessibleWorkspace[], hiddenTabs: readonly string[], o: OpenDashboard, query: Readonly<Record<string, string | undefined>> = {}): Promise<DashboardModel> {
  const [board, tabs] = await Promise.all([readBoard(ctx, p, o, widgetEnv(ctx, p, workspaces, o.ws.slug), query), homeTabs(ctx, p, workspaces, hiddenTabs)]);
  return { at: new Date().toISOString(), tabs, board };
}

export { openDashboard };
