/**
 * The tabs beside Today (VAN-5059 point 11): the reader's own dashboards
 * from their personal workspace, then each shared one from a space they
 * belong to, less those they hid.
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import type { AccessibleWorkspace } from '../authz.ts';
import type { DashboardTab, HomeTabs } from '../web/dashboard-model.ts';
import { dashboardsIn } from './repo.ts';
import { dashboardHref, mayChangeDashboards } from './write.ts';

/** The reader's own workspace: the personal one they own. */
export const ownWorkspace = (p: Principal, workspaces: readonly AccessibleWorkspace[]): AccessibleWorkspace | undefined => workspaces.find((w) => w.kind === 'personal' && w.owner_user_id === p.userId);

export async function homeTabs(ctx: AppContext, p: Principal, workspaces: readonly AccessibleWorkspace[], hidden: readonly string[]): Promise<HomeTabs> {
  const own = ownWorkspace(p, workspaces);
  // A space shares its boards with its members; another person's own workspace, opened through a share, shares none.
  const spaces = workspaces.filter((w) => w.kind !== 'personal' && !w.through && !w.disabled_at);
  const rows = await dashboardsIn(ctx.dbRead, [...(own ? [own.id] : []), ...spaces.map((w) => w.id)]);
  const byId = new Map(workspaces.map((w) => [w.id, w]));
  const tab = (ws: AccessibleWorkspace, slug: string, name: string, shared: boolean): DashboardTab => ({ ref: `${ws.slug}/${slug}`, name, href: dashboardHref(ws.slug, slug), ...(shared ? { space: ws.name } : {}) });
  const ownTabs = rows.filter((r) => r.workspace_id === own?.id).map((r) => tab(own!, r.slug, r.name, false));
  const shared = rows.filter((r) => r.workspace_id !== own?.id).map((r) => tab(byId.get(r.workspace_id)!, r.slug, r.name, true));
  const gone = new Set(hidden);
  return {
    own: ownTabs,
    shared: shared.filter((t) => !gone.has(t.ref)),
    hidden: shared.filter((t) => gone.has(t.ref)),
    spaces: spaces.filter((w) => mayChangeDashboards(p, w)).map((w) => ({ slug: w.slug, name: w.name })),
  };
}
