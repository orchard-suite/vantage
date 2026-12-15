/**
 * Who reads and changes a dashboard (VAN-5059 point 11): any member of
 * its workspace reads it; only the workspace's owner changes it, so a
 * person's own boards are theirs alone and a space's boards are its
 * owner's. A member who wants a space's board their own way copies it to
 * their own workspace. Every change, from the page, an API, or the text
 * address, goes through `saveDashboard`.
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { isWorkspaceOwner, requireWorkspace, type AccessibleWorkspace } from '../authz.ts';
import { HttpError, badRequest, conflict, forbidden } from '../http.ts';
import { personalWorkspace } from '../text/workspace-at.ts';
import { DASHBOARDS, DASHBOARD_SLUG, sameWidget, slugOf, type DashboardText, type DashboardWidget } from './model.ts';
import { dashboardAt, deleteDashboard, freeSlug, insertDashboard, updateDashboard, type DashboardRow } from './repo.ts';

/** The version a change sends back: the moment it was last saved. */
export const dashboardVersion = (row: Pick<DashboardRow, 'updated_at'>): string => String(row.updated_at.getTime());

/** Its page: a tab beside Today. */
export const dashboardHref = (workspace: string, slug: string): string => `/dashboard/${encodeURIComponent(workspace)}/${encodeURIComponent(slug)}`;

/** Its text address. */
export const dashboardAddress = (workspace: string, slug: string): string => `${workspace}/${DASHBOARDS}/${slug}`;

/** One dashboard as a member of its workspace reads it. */
export async function openDashboard(ctx: AppContext, p: Principal, workspace: string, slug: string): Promise<{ readonly ws: AccessibleWorkspace; readonly row: DashboardRow }> {
  const ws = await requireWorkspace(ctx.db, p, workspace, 'viewer');
  const row = DASHBOARD_SLUG.test(slug) ? await dashboardAt(ctx.db, ws.id, slug) : undefined;
  if (!row) throw new HttpError(404, `no dashboard ${dashboardAddress(workspace, slug)}; ${workspace}/${DASHBOARDS} lists them`);
  return { ws, row };
}

/** Whether the reader changes this workspace's dashboards. */
export const mayChangeDashboards = (p: Principal, ws: AccessibleWorkspace): boolean => ws.role === 'author' && isWorkspaceOwner(p, ws);

async function ownedSpace(ctx: AppContext, p: Principal, workspace: string): Promise<AccessibleWorkspace> {
  const ws = await requireWorkspace(ctx.db, p, workspace, 'author');
  if (!isWorkspaceOwner(p, ws)) throw forbidden(`only the owner of ${ws.name} changes its dashboards; hide one from your home, or copy it to your own`);
  return ws;
}

export interface DashboardWrite {
  readonly status: 'created' | 'saved' | 'unchanged';
  readonly message: string;
  readonly address: string;
  readonly version?: string;
}

/** Saves a dashboard whole, or removes it when `d` is none. A version that is not the one saved now is refused, so two changes never cross. */
export async function saveDashboard(ctx: AppContext, p: Principal, workspace: string, slug: string, d: DashboardText | undefined, base?: string): Promise<DashboardWrite> {
  if (!DASHBOARD_SLUG.test(slug)) throw badRequest(`${slug} is not a dashboard's slug: lower case letters, digits, and dashes, at most 64`);
  const ws = await ownedSpace(ctx, p, workspace);
  const address = dashboardAddress(ws.slug, slug);
  const existing = await dashboardAt(ctx.db, ws.id, slug);
  if (base !== undefined && existing && dashboardVersion(existing) !== base) throw conflict(`${address} changed since you read it; read it again and make your change on that`);
  if (!d) {
    if (!existing) throw new HttpError(404, `no dashboard ${address}`);
    await deleteDashboard(ctx.db, existing.id);
    ctx.log.info('dashboard.removed', { workspace: ws.slug, slug, by: p.userId });
    return { status: 'saved', message: `removed ${address}`, address };
  }
  if (existing) {
    if (existing.name === d.name && JSON.stringify(existing.widgets) === JSON.stringify(d.widgets)) return { status: 'unchanged', message: `unchanged: ${address}`, address, version: dashboardVersion(existing) };
    const row = await updateDashboard(ctx.db, existing.id, d);
    ctx.log.info('dashboard.saved', { workspace: ws.slug, slug, widgets: d.widgets.length, by: p.userId });
    return { status: 'saved', message: `saved ${address}, ${d.widgets.length} widgets`, address, version: dashboardVersion(row) };
  }
  const row = await insertDashboard(ctx.db, { orgId: p.orgId, workspaceId: ws.id, slug, by: p.userId }, d);
  ctx.log.info('dashboard.created', { workspace: ws.slug, slug, widgets: d.widgets.length, by: p.userId });
  return { status: 'created', message: `made ${address}; it shows as a tab beside Today${ws.kind === 'personal' ? '' : ` for every member of ${ws.name}`}`, address, version: dashboardVersion(row) };
}

/** A new dashboard, named, in the reader's own workspace or one they own; its slug comes from its name. */
export async function newDashboard(ctx: AppContext, p: Principal, d: DashboardText, workspace?: string): Promise<DashboardWrite & { readonly workspace: string; readonly slug: string }> {
  const ws = workspace ? await ownedSpace(ctx, p, workspace) : await personalWorkspace(ctx, p, 'author');
  const slug = await freeSlug(ctx.db, ws.id, slugOf(d.name));
  return { ...(await saveDashboard(ctx, p, ws.slug, slug, d)), workspace: ws.slug, slug };
}

/** Adds one widget at the end of a dashboard; one it already holds stays where it is. */
export async function pinWidget(ctx: AppContext, p: Principal, workspace: string, slug: string, w: DashboardWidget): Promise<DashboardWrite> {
  const { row } = await openDashboard(ctx, p, workspace, slug);
  if (row.widgets.some((x) => sameWidget(x, w))) return { status: 'unchanged', message: `${row.name} already shows it`, address: dashboardAddress(workspace, slug), version: dashboardVersion(row) };
  return saveDashboard(ctx, p, workspace, slug, { name: row.name, widgets: [...row.widgets, w] }, dashboardVersion(row));
}

/** A copy of a dashboard the reader may open, in their own workspace, theirs to change. */
export async function copyDashboard(ctx: AppContext, p: Principal, workspace: string, slug: string): Promise<DashboardWrite & { readonly workspace: string; readonly slug: string }> {
  const { row } = await openDashboard(ctx, p, workspace, slug);
  return newDashboard(ctx, p, { name: row.name, widgets: row.widgets });
}

export type { DashboardRow };
