/**
 * One dashboard's page (VAN-5058): the tabs beside Today, then each of its
 * widgets in the order its person set, read at its size through the widget
 * registry (`widgets/read.ts`) as the reader. The Inbox is read only when
 * a widget on it needs it.
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import type { AccessibleWorkspace } from '../authz.ts';
import { deskOf } from '../desk/held.ts';
import { dayOf } from '../day.ts';
import { homeTabs } from '../dashboards/tabs.ts';
import { dashboardVersion, mayChangeDashboards, openDashboard } from '../dashboards/write.ts';
import { markOpened } from '../dashboards/repo.ts';
import { memo, readSlot, type Inbox, type WidgetEnv } from '../widgets/read.ts';
import { spaceName } from './library.ts';
import type { DashboardModel } from './dashboard-model.ts';

export async function dashboardModel(ctx: AppContext, p: Principal, workspaces: readonly AccessibleWorkspace[], hiddenTabs: readonly string[], workspace: string, slug: string): Promise<DashboardModel> {
  const { ws, row } = await openDashboard(ctx, p, workspace, slug);
  const names = new Map(workspaces.map((w) => [w.slug, spaceName(w, p.userId)]));
  let inbox: Promise<Inbox> | undefined;
  const env: WidgetEnv = { ctx, p, inbox: () => (inbox ??= deskOf(ctx, p, (s) => names.get(s) ?? s)), day: dayOf(), once: memo() };
  const [widgets, tabs] = await Promise.all([Promise.all(row.widgets.map((w) => readSlot(env, w))), homeTabs(ctx, p, workspaces, hiddenTabs), markOpened(ctx.db, row.id)]);
  const shared = !(ws.kind === 'personal' && ws.owner_user_id === p.userId);
  ctx.log.debug('dashboard.render', { userId: p.userId, workspace: ws.slug, slug, widgets: widgets.length });
  return { at: new Date().toISOString(), tabs, board: { ref: `${ws.slug}/${row.slug}`, workspace: ws.slug, slug: row.slug, name: row.name, ...(shared ? { space: ws.name } : {}), canEdit: mayChangeDashboards(p, ws), version: dashboardVersion(row), widgets } };
}
