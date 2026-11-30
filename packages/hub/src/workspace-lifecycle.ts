/**
 * A workspace's service (VAN-3077): archived, restored, or deleted. Each is
 * one change to the workspace row and nothing else, so a restore brings the
 * workspace back exactly as it was: its content, members, grants, settings,
 * and lock. Every surface (REST, MCP, the admin console) calls these.
 */
import type { AppContext } from './context.ts';
import type { Principal } from './auth/principal.ts';
import { isWorkspaceOwner, requireWorkspace, workspaceBySlug, type WorkspaceRow } from './authz.ts';
import { audit } from './audit.ts';
import { badRequest, forbidden, notFound } from './http.ts';
import { rebuildNow } from './standards/publish.ts';
import { workspaceStatus } from './in-service.ts';

export interface Lifecycle {
  readonly id: string;
  readonly slug: string;
  readonly status: ReturnType<typeof workspaceStatus>;
}

const lifecycleOf = (ws: WorkspaceRow, row: Pick<WorkspaceRow, 'disabled_at' | 'purge_after'>): Lifecycle => ({ id: ws.id, slug: ws.slug, status: workspaceStatus(row) });

/** Archives a team workspace: its owner or an org admin takes it out of service, kept whole with no purge date. */
export async function archiveWorkspace(ctx: AppContext, p: Principal, by: string, slug: string): Promise<Lifecycle> {
  const ws = await requireWorkspace(ctx.db, p, slug, 'viewer');
  if (!isWorkspaceOwner(p, ws)) throw forbidden('only the workspace owner and org admins archive a workspace');
  if (ws.kind === 'personal') throw badRequest('a personal space is never archived; it stays with its person');
  await ctx.db.query('update workspaces set disabled_at = now(), purge_after = null where id = $1', [ws.id]);
  await rebuildNow(ctx, p.orgId, by);
  await audit(ctx.db, ctx.log, { orgId: p.orgId, who: by, what: 'workspace.archive', surface: p.surface, target: `workspace:${ws.id}` });
  ctx.log.info('workspace.archived', { workspaceId: ws.id, slug: ws.slug, by });
  return lifecycleOf(ws, { disabled_at: new Date(), purge_after: null });
}

/** Restores an archived or deleted workspace for an org admin: back in service as it was, its purge cancelled. */
export async function restoreWorkspace(ctx: AppContext, p: Principal, by: string, slug: string): Promise<Lifecycle> {
  if (!p.admin) throw forbidden('only an org admin restores a workspace');
  const ws = await workspaceBySlug(ctx.db, p.orgId, slug);
  if (!ws) throw notFound('workspace');
  const before = workspaceStatus(ws);
  await ctx.db.query('update workspaces set disabled_at = null, purge_after = null where id = $1', [ws.id]);
  await rebuildNow(ctx, p.orgId, by);
  await audit(ctx.db, ctx.log, { orgId: p.orgId, who: by, what: 'workspace.restore', surface: p.surface, target: `workspace:${ws.id}`, details: { before } });
  ctx.log.info('workspace.restored', { workspaceId: ws.id, slug: ws.slug, before, by });
  return lifecycleOf(ws, { disabled_at: null, purge_after: null });
}

/** Deletes a workspace for an org admin: out of service now, purged once the grace period ends unless it is restored. */
export async function deleteWorkspace(ctx: AppContext, p: Principal, by: string, slug: string): Promise<Lifecycle & { purgeAfter: Date }> {
  if (!p.admin) throw forbidden('only an org admin deletes a workspace');
  const ws = await workspaceBySlug(ctx.db, p.orgId, slug);
  if (!ws) throw notFound('workspace');
  const purgeAfter = new Date(Date.now() + ctx.config.PURGE_GRACE_DAYS * 86_400_000);
  await ctx.db.query('update workspaces set disabled_at = coalesce(disabled_at, now()), purge_after = $2 where id = $1', [ws.id, purgeAfter]);
  await rebuildNow(ctx, p.orgId, by);
  await audit(ctx.db, ctx.log, { orgId: p.orgId, who: by, what: 'workspace.disable', surface: p.surface, target: `workspace:${ws.id}`, details: { purgeAfter: purgeAfter.toISOString() } });
  ctx.log.info('admin.workspace.disabled', { workspaceId: ws.id, purgeAfter: purgeAfter.toISOString() });
  return { ...lifecycleOf(ws, { disabled_at: new Date(), purge_after: purgeAfter }), purgeAfter };
}
