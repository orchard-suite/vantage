/**
 * A workspace's service (VAN-3077): archived, restored, or deleted. Each is
 * one change to the workspace row, and to the rows of its areas in service
 * (VAN-2033), which are parts of it, so a restore brings the workspace back
 * exactly as it was: its content, members, grants, settings, areas,
 * and lock. Every surface (REST, MCP, the admin console) calls these.
 */
import { spaceGone } from './models/kind-counts.ts';
import { openSpaceGone } from './models/open-leaves.ts';
import { placeSpaceGone } from './models/place-work.ts';
import { wantReaders } from './models/desk.ts';
import type { AppContext } from './context.ts';
import type { Principal } from './auth/principal.ts';
import { isWorkspaceOwner, requireWorkspace, workspaceBySlug, type WorkspaceRow } from './authz.ts';
import { audit } from './audit.ts';
import { badRequest, forbidden, notFound } from './http.ts';
import { rebuildNow } from './standards/publish.ts';
import { workspaceStatus } from './in-service.ts';
import { indexWorkspaceItems } from './tracking/store.ts';
import { personalArea } from './areas/area.ts';
import type { Db } from './db/db.ts';
import { hubPolicy } from './hub-settings.ts';
import { can } from './roles.ts';

export interface Lifecycle {
  readonly id: string;
  readonly slug: string;
  readonly status: ReturnType<typeof workspaceStatus>;
}

const lifecycleOf = (ws: WorkspaceRow, row: Pick<WorkspaceRow, 'disabled_at' | 'purge_after'>): Lifecycle => ({ id: ws.id, slug: ws.slug, status: workspaceStatus(row) });

/** Archives a team workspace: its owner or a Platform admin takes it out of service, kept whole with no purge date. */
export async function archiveWorkspace(ctx: AppContext, p: Principal, by: string, slug: string): Promise<Lifecycle> {
  const ws = await requireWorkspace(ctx.db, p, slug, 'viewer');
  if (!isWorkspaceOwner(p, ws)) throw forbidden('only the space owner and Platform admins archive a space');
  if (ws.kind === 'personal') throw badRequest('a personal space is never archived; it stays with its person');
  if (personalArea(ws)) throw badRequest(`${ws.slug} is a restricted area: a Platform admin turns it on and off for its person, in the admin console`);
  if (ws.kind === 'area') throw badRequest(`${ws.slug} is an area of its space: once it is empty, its space's owner removes it with vantage_workspaces action area, remove`);
  if (ws.mirror_live) throw badRequest(`${ws.slug} is a live mirror; cut it over first, then archive it`);
  await ctx.db.transaction(async (tx) => {
    const out = await tx.query<{ id: string }>('update workspaces set disabled_at = now(), purge_after = null where id = $1 or (area_of = $1 and disabled_at is null) returning id', [ws.id]);
    for (const w of out) await indexWorkspaceItems(tx, w.id, false);
  });
  await rebuildNow(ctx, p.orgId, by);
  await audit(ctx.db, ctx.log, { orgId: p.orgId, who: by, what: 'workspace.archive', surface: p.surface, target: `workspace:${ws.id}` });
  ctx.log.info('workspace.archived', { workspaceId: ws.id, slug: ws.slug, by });
  return lifecycleOf(ws, { disabled_at: new Date(), purge_after: null });
}

/** Restores an archived or deleted workspace for whoever acts in the Workspaces room: back in service as it was, its purge cancelled. */
export async function restoreWorkspace(ctx: AppContext, p: Principal, by: string, slug: string): Promise<Lifecycle> {
  if (!can(p, 'workspaces', 'act')) throw forbidden('only a System admin or a Platform admin restores a space');
  const ws = await workspaceBySlug(ctx.db, p.orgId, slug);
  if (!ws) throw notFound('workspace');
  const before = workspaceStatus(ws);
  await ctx.db.transaction(async (tx) => {
    // An area comes back when it went out of service with the space; one taken away on its own before that stays away, and is only kept from the purge.
    const areas = await tx.query<{ id: string; with_it: boolean }>('select a.id, a.disabled_at = s.disabled_at as with_it from workspaces a join workspaces s on s.id = a.area_of where s.id = $1 and s.disabled_at is not null and (a.disabled_at = s.disabled_at or a.purge_after = s.purge_after)', [ws.id]);
    const back = [ws.id, ...areas.filter((a) => a.with_it).map((a) => a.id)];
    await tx.query('update workspaces set purge_after = null where id = any($1::text[])', [[ws.id, ...areas.map((a) => a.id)]]);
    await tx.query('update workspaces set disabled_at = null where id = any($1::text[])', [back]);
    for (const id of back) await indexWorkspaceItems(tx, id, true);
  });
  await rebuildNow(ctx, p.orgId, by);
  await audit(ctx.db, ctx.log, { orgId: p.orgId, who: by, what: 'workspace.restore', surface: p.surface, target: `workspace:${ws.id}`, details: { before } });
  ctx.log.info('workspace.restored', { workspaceId: ws.id, slug: ws.slug, before, by });
  return lifecycleOf(ws, { disabled_at: null, purge_after: null });
}

/** Deletes a workspace for whoever acts in the Workspaces room: out of service now, purged once the grace period ends unless it is restored. */
export async function deleteWorkspace(ctx: AppContext, p: Principal, by: string, slug: string): Promise<Lifecycle & { purgeAfter: Date }> {
  if (!can(p, 'workspaces', 'act')) throw forbidden('only a System admin or a Platform admin deletes a space');
  const ws = await workspaceBySlug(ctx.db, p.orgId, slug);
  if (!ws) throw notFound('workspace');
  const purgeAfter = new Date(Date.now() + (await hubPolicy(ctx, p.orgId)).PURGE_GRACE_DAYS * 86_400_000);
  await ctx.db.transaction(async (tx) => {
    // Its areas go with it, each at the same moment, so the purge can take the space's row; one already on its way out keeps its own date.
    const out = await tx.query<{ id: string }>('update workspaces set disabled_at = coalesce(disabled_at, now()), purge_after = $2 where id = $1 or (area_of = $1 and purge_after is null) returning id', [ws.id, purgeAfter]);
    for (const w of out) await indexWorkspaceItems(tx, w.id, false);
  });
  await rebuildNow(ctx, p.orgId, by);
  await audit(ctx.db, ctx.log, { orgId: p.orgId, who: by, what: 'workspace.disable', surface: p.surface, target: `workspace:${ws.id}`, details: { purgeAfter: purgeAfter.toISOString() } });
  ctx.log.info('admin.workspace.disabled', { workspaceId: ws.id, purgeAfter: purgeAfter.toISOString() });
  return { ...lifecycleOf(ws, { disabled_at: new Date(), purge_after: purgeAfter }), purgeAfter };
}

/**
 * Deletes a workspace's tracked work inside a purge's transaction, children
 * first, so the workspace row can go (VAN-3077): its items with their
 * events, bodies, and files, its kinds and their apps, and the style
 * editions drawn from its versions. An item elsewhere that named one of its
 * items as parent keeps itself and loses the parent. Answers the blob keys
 * its files used; the caller releases those no other row names once the
 * transaction commits.
 */
export async function dropTrackedWork(tx: Db, workspaceId: string): Promise<string[]> {
  const files = await tx.query<{ blob_key: string }>('select f.blob_key from item_files f join items i on i.id = f.item_id where i.workspace_id = $1', [workspaceId]);
  const mine = 'select id from items where workspace_id = $1';
  const above = await tx.query<{ id: string }>('select distinct p.id from items c join items p on p.id = c.parent_id where c.workspace_id = $1 and p.workspace_id <> $1', [workspaceId]);
  await tx.query(`update item_rows set parent_id = null where parent_id in (${mine}) and workspace_id <> $1`, [workspaceId]);
  for (const table of ['item_events', 'item_bodies', 'item_files']) await tx.query(`delete from ${table} where item_id in (${mine})`, [workspaceId]);
  await tx.query('update item_rows set parent_id = null where workspace_id = $1', [workspaceId]);
  // Its items leave with no event, so the read models that hold them are told here (VAN-3123).
  await wantReaders(tx, (await tx.query<{ key: string }>('select key from item_rows where workspace_id = $1', [workspaceId])).map((r) => r.key));
  await spaceGone(tx, workspaceId);
  await tx.query('delete from item_rows where workspace_id = $1', [workspaceId]);
  await openSpaceGone(tx, workspaceId);
  await placeSpaceGone(tx, workspaceId, above.map((r) => r.id));
  await tx.query('delete from item_apps where workspace_id = $1', [workspaceId]);
  await tx.query('delete from item_kinds where workspace_id = $1', [workspaceId]);
  await tx.query('delete from document_editions where version_id in (select v.id from versions v join documents d on d.id = v.document_id where d.workspace_id = $1)', [workspaceId]);
  return [...new Set(files.map((f) => f.blob_key))];
}

/** Deletes the blobs of files no item names any more: a file a connector dropped may be named by items in several workspaces. */
export async function releaseItemFiles(ctx: AppContext, keys: readonly string[]): Promise<number> {
  if (!keys.length) return 0;
  const held = new Set((await ctx.db.query<{ blob_key: string }>('select distinct blob_key from item_files where blob_key = any($1::text[])', [[...keys]])).map((r) => r.blob_key));
  const gone = keys.filter((k) => !held.has(k));
  for (const k of gone) await ctx.blob.delete(k);
  return gone.length;
}
