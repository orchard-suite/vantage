/**
 * Who reads and changes a dashboard (VAN-5059 point 11): any member of
 * its workspace reads it; only the workspace's owner changes it, so a
 * person's own boards are theirs alone and a space's boards are its
 * owner's. A member who wants a space's board their own way copies it to
 * their own workspace. Every change, from the page, an API, or the text
 * address, goes through `saveDashboard`. A space's dashboards open on its
 * page beside its Overview, and a person's own beside Today (VAN-5059
 * point 12).
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { isWorkspaceOwner, requireWorkspace, type AccessibleWorkspace } from '../authz.ts';
import { spaceOfDashboard } from './shared.ts';
import { HttpError, badRequest, conflict, forbidden } from '../http.ts';
import { personalWorkspace } from '../text/workspace-at.ts';
import { kindsIn, type KindRow } from '../tracking/kinds.ts';
import { isGoal } from '../tracking/goal.ts';
import { WIDGETS } from '../widgets/kinds.ts';
import { DASHBOARDS, DASHBOARD_SLUG, filtersOf, OVERVIEW, OVERVIEW_NAME, overviewLayout, sameWidget, slugOf, type DashboardText, type DashboardWidget } from './model.ts';
import { dashboardAt, deleteDashboard, freeSlug, insertDashboard, updateDashboard, type DashboardRow } from './repo.ts';

/** The version a change sends back: the moment it was last saved. */
export const dashboardVersion = (row: Pick<DashboardRow, 'updated_at'>): string => String(row.updated_at.getTime());

/** Its page: a space's on the space's page, its Overview the space's own address, or a tab of a person's page (VAN-5101); a person's own, and one a bundle shares with a reader outside its space, a tab beside Today. */
export function dashboardHref(ws: Pick<AccessibleWorkspace, 'slug' | 'kind' | 'through'>, slug: string): string {
  const at = encodeURIComponent(ws.slug);
  if (ws.through === 'bundle') return `/dashboard/${at}/${encodeURIComponent(slug)}`;
  if (slug === OVERVIEW) return ws.kind === 'personal' ? `/w/${at}?tab=${OVERVIEW}` : `/w/${at}`;
  return ws.kind === 'personal' ? `/dashboard/${at}/${encodeURIComponent(slug)}` : `/w/${at}/${DASHBOARDS}/${encodeURIComponent(slug)}`;
}

/** Its text address. */
export const dashboardAddress = (workspace: string, slug: string): string => `${workspace}/${DASHBOARDS}/${slug}`;

export interface OpenDashboard {
  readonly ws: AccessibleWorkspace;
  readonly row: DashboardRow;
  /** The hub lays it out: a space's Overview its owner never changed. */
  readonly hub: boolean;
}

/** Whether a space keeps goals and work: what the hub's layout of its Overview holds. A personal space shows its person's goals from every space. */
export const spaceHolds = (ws: Pick<AccessibleWorkspace, 'kind'>, kinds: readonly Pick<KindRow, 'definition'>[]): { readonly goals: boolean; readonly work: boolean } => {
  const work = kinds.filter((k) => !isGoal(k.definition)).length;
  return { goals: work < kinds.length || ws.kind === 'personal', work: work > 0 };
};

/** Whether a space holds work of its own: a work kind with nothing in it, or goals alone, lay it out as a space that keeps no work. */
export const holdsItems = async (ctx: AppContext, ws: Pick<AccessibleWorkspace, 'id'>, kinds: readonly Pick<KindRow, 'id' | 'definition'>[]): Promise<boolean> => {
  const work = kinds.filter((k) => !isGoal(k.definition)).map((k) => k.id);
  return work.length > 0 && (await ctx.dbRead.query('select 1 from items where workspace_id = $1 and kind_id = any($2::text[]) limit 1', [ws.id, work])).length > 0;
};

/** A space's Overview as the hub lays it out, from the kinds it keeps and whether it holds items; it is saved, and so its owner's, at their first change. */
export const hubOverviewRow = (ws: AccessibleWorkspace, kinds: readonly KindRow[], items: boolean): DashboardRow => {
  const h = spaceHolds(ws, kinds);
  return { id: '', workspace_id: ws.id, slug: OVERVIEW, name: OVERVIEW_NAME, widgets: overviewLayout({ goals: h.goals, work: h.work && items }), filters: {}, updated_at: new Date(0) };
};

/** A space's Overview as the hub lays it out, read from the space. */
export const hubOverview = async (ctx: AppContext, p: Principal, ws: AccessibleWorkspace): Promise<DashboardRow> => {
  const kinds = await kindsIn(ctx.db, p.orgId, [ws.id]);
  return hubOverviewRow(ws, kinds, await holdsItems(ctx, ws, kinds));
};

/** One dashboard as a member of its workspace reads it, or a reader of a bundle that holds it (VAN-5079). */
export async function openDashboard(ctx: AppContext, p: Principal, workspace: string, slug: string): Promise<OpenDashboard> {
  const ws = await spaceOfDashboard(ctx.db, p, workspace, slug);
  const row = DASHBOARD_SLUG.test(slug) ? await dashboardAt(ctx.db, ws.id, slug) : undefined;
  if (row) return { ws, row, hub: false };
  if (slug === OVERVIEW) return { ws, row: await hubOverview(ctx, p, ws), hub: true };
  throw new HttpError(404, `no dashboard ${dashboardAddress(workspace, slug)}; ${workspace}/${DASHBOARDS} lists them`);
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
export async function saveDashboard(ctx: AppContext, p: Principal, workspace: string, slug: string, given: DashboardText | undefined, base?: string): Promise<DashboardWrite> {
  if (!DASHBOARD_SLUG.test(slug)) throw badRequest(`${slug} is not a dashboard's slug: lower case letters, digits, and dashes, at most 64`);
  const ws = await ownedSpace(ctx, p, workspace);
  const address = dashboardAddress(ws.slug, slug);
  const existing = await dashboardAt(ctx.db, ws.id, slug);
  if (base !== undefined && existing && dashboardVersion(existing) !== base) throw conflict(`${address} changed since you read it; read it again and make your change on that`);
  // The Overview keeps its name; removing it gives the space the hub's layout back.
  const d = given && slug === OVERVIEW ? { ...given, name: OVERVIEW_NAME } : given;
  if (!d) {
    if (!existing) throw new HttpError(404, slug === OVERVIEW ? `${address} has the hub's layout already` : `no dashboard ${address}`);
    await deleteDashboard(ctx.db, existing.id);
    // A bundle that shared it shares nothing in its place; an Overview is still there, with the hub's layout (VAN-5079).
    if (slug !== OVERVIEW) await ctx.db.query("delete from bundle_members where kind = 'dashboard' and workspace_id = $1 and target = $2", [ws.id, slug]);
    ctx.log.info('dashboard.removed', { workspace: ws.slug, slug, by: p.userId });
    return { status: 'saved', message: slug === OVERVIEW ? `${address} has the hub's layout again` : `removed ${address}`, address };
  }
  if (existing) {
    if (existing.name === d.name && JSON.stringify(existing.widgets) === JSON.stringify(d.widgets) && JSON.stringify(existing.filters) === JSON.stringify(filtersOf(d))) return { status: 'unchanged', message: `unchanged: ${address}`, address, version: dashboardVersion(existing) };
    const row = await updateDashboard(ctx.db, existing.id, d);
    ctx.log.info('dashboard.saved', { workspace: ws.slug, slug, widgets: d.widgets.length, by: p.userId });
    return { status: 'saved', message: `saved ${address}, ${d.widgets.length} widgets`, address, version: dashboardVersion(row) };
  }
  const row = await insertDashboard(ctx.db, { orgId: p.orgId, workspaceId: ws.id, slug, by: p.userId }, d);
  ctx.log.info('dashboard.created', { workspace: ws.slug, slug, widgets: d.widgets.length, by: p.userId });
  const where = slug === OVERVIEW ? `it is ${ws.name}'s Overview now, as you laid it out` : ws.kind === 'personal' ? 'it shows as a tab beside Today' : `it shows as a tab on ${ws.name}'s page and beside Today for every member`;
  return { status: 'created', message: `made ${address}; ${where}`, address, version: dashboardVersion(row) };
}

/** A new dashboard, named, in the reader's own workspace or one they own; its slug comes from its name. */
export async function newDashboard(ctx: AppContext, p: Principal, d: DashboardText, workspace?: string): Promise<DashboardWrite & { readonly workspace: string; readonly slug: string; readonly href: string }> {
  const ws = workspace ? await ownedSpace(ctx, p, workspace) : await personalWorkspace(ctx, p, 'author');
  const slug = await freeSlug(ctx.db, ws.id, slugOf(d.name));
  return { ...(await saveDashboard(ctx, p, ws.slug, slug, d)), workspace: ws.slug, slug, href: dashboardHref(ws, slug) };
}

/** Adds one widget at the end of a dashboard; one it already holds stays where it is. */
export async function pinWidget(ctx: AppContext, p: Principal, workspace: string, slug: string, w: DashboardWidget): Promise<DashboardWrite> {
  const { row } = await openDashboard(ctx, p, workspace, slug);
  if (row.widgets.some((x) => sameWidget(x, w))) return { status: 'unchanged', message: `${row.name} already shows it`, address: dashboardAddress(workspace, slug), version: dashboardVersion(row) };
  return saveDashboard(ctx, p, workspace, slug, { name: row.name, ...row.filters, widgets: [...row.widgets, w] }, dashboardVersion(row));
}

/** A copy of a dashboard the reader may open, in their own workspace, theirs to change; a space's widget that showed its own space names it, so the copy shows the same. */
export async function copyDashboard(ctx: AppContext, p: Principal, workspace: string, slug: string): Promise<DashboardWrite & { readonly workspace: string; readonly slug: string; readonly href: string }> {
  const { ws, row } = await openDashboard(ctx, p, workspace, slug);
  const widgets = row.widgets.map((w) => (WIDGETS[w.kind].here && !w.ref ? { ...w, ref: ws.slug } : w));
  return newDashboard(ctx, p, { name: row.slug === OVERVIEW ? ws.name : row.name, ...row.filters, widgets });
}

export type { DashboardRow };
