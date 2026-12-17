/**
 * The tabs beside Today (VAN-5059 points 11 and 12): the reader's own
 * dashboards from their personal workspace, then each dashboard of a space
 * they belong to, then each a bundle shares with them from a space they
 * are not in (VAN-5079), less those they hid. A member's tab opens on the
 * space's page, and its Overview is the space's page itself, so it is no
 * tab here; a bundle's opens beside Today, its Overview too.
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import type { AccessibleWorkspace } from '../authz.ts';
import type { DashboardTab, HomeTabs } from '../web/dashboard-model.ts';
import { OVERVIEW, OVERVIEW_NAME } from './model.ts';
import { bundleTabs } from './shared.ts';
import { dashboardsIn } from './repo.ts';
import { dashboardHref } from './write.ts';

/** The reader's own workspace: the personal one they own. */
export const ownWorkspace = (p: Principal, workspaces: readonly AccessibleWorkspace[]): AccessibleWorkspace | undefined => workspaces.find((w) => w.kind === 'personal' && w.owner_user_id === p.userId);

/** The spaces whose dashboards a member gets: another person's own workspace, opened through a share, shares none. */
export const sharingSpaces = (workspaces: readonly AccessibleWorkspace[]): AccessibleWorkspace[] => workspaces.filter((w) => w.kind !== 'personal' && !w.through && !w.disabled_at);

/** The dashboards a bundle shares with the reader from spaces they are not in, each opening beside Today (VAN-5079); an Overview its owner never saved has the hub's name for it. */
async function throughBundles(ctx: AppContext, p: Principal, inside: ReadonlySet<string>): Promise<DashboardTab[]> {
  const held = (await bundleTabs(ctx.dbRead, p)).filter((h) => !inside.has(h.ws.id));
  if (!held.length) return [];
  const names = new Map((await dashboardsIn(ctx.dbRead, [...new Set(held.map((h) => h.ws.id))])).map((r) => [`${r.workspace_id}/${r.slug}`, r.name]));
  return held.flatMap(({ ws, slug }) => {
    const name = names.get(`${ws.id}/${slug}`) ?? (slug === OVERVIEW ? OVERVIEW_NAME : undefined);
    return name === undefined ? [] : [{ ref: `${ws.slug}/${slug}`, name, href: dashboardHref({ ...ws, through: 'bundle' }, slug), space: ws.name }];
  });
}

export async function homeTabs(ctx: AppContext, p: Principal, workspaces: readonly AccessibleWorkspace[], hidden: readonly string[]): Promise<HomeTabs> {
  const own = ownWorkspace(p, workspaces);
  const spaces = sharingSpaces(workspaces);
  const rows = (await dashboardsIn(ctx.dbRead, [...(own ? [own.id] : []), ...spaces.map((w) => w.id)])).filter((r) => r.slug !== OVERVIEW);
  const byId = new Map(workspaces.map((w) => [w.id, w]));
  const tab = (ws: AccessibleWorkspace, slug: string, name: string, shared: boolean): DashboardTab => ({ ref: `${ws.slug}/${slug}`, name, href: dashboardHref(ws, slug), ...(shared ? { space: ws.name } : {}) });
  const ownTabs = rows.filter((r) => r.workspace_id === own?.id).map((r) => tab(own!, r.slug, r.name, false));
  const fromSpaces = rows.filter((r) => r.workspace_id !== own?.id).map((r) => tab(byId.get(r.workspace_id)!, r.slug, r.name, true));
  const shared = [...fromSpaces, ...(await throughBundles(ctx, p, new Set([...(own ? [own.id] : []), ...spaces.map((w) => w.id)])))];
  const gone = new Set(hidden);
  return { own: ownTabs, shared: shared.filter((t) => !gone.has(t.ref)), hidden: shared.filter((t) => gone.has(t.ref)) };
}
