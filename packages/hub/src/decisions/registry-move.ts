/**
 * Moving a registry to another workspace: a program that gets its own
 * workspace takes its decisions with it. The registry keeps its prefix, so
 * every citation, alias, and link to its records still resolves; a
 * record's page is read from the workspace that holds its registry, and an
 * old link to it is sent there. Both workspaces' activity records the move.
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { requireWorkspace, type WorkspaceRow } from '../authz.ts';
import { auditCrossing, inSession, mayGo } from '../areas/area.ts';
import { maybe } from '../db/db.ts';
import { audit } from '../audit.ts';
import { requireRegistry } from './read.ts';
import { rebuildStandards } from '../standards/publish.ts';

export async function moveRegistry(ctx: AppContext, p: Principal, who: string, prefix: string, toSlug: string, why?: string, as?: string): Promise<{ prefix: string; from: string; to: string; records: number }> {
  const { row, workspace } = await requireRegistry(ctx, p, prefix, 'author');
  const to = await requireWorkspace(ctx.db, p, toSlug, 'author');
  const records = Number((await ctx.db.query<{ n: number }>('select count(*)::int as n from decisions where registry_id = $1', [row.id]))[0]!.n);
  if (to.id === row.workspace_id) return { prefix: row.prefix, from: workspace, to: to.slug, records };
  const leaving = await maybe<WorkspaceRow>(ctx.db, 'select * from workspaces where id = $1', [row.workspace_id]);
  const mover = { userId: p.userId, inSession: inSession(p), why, as };
  const exit = leaving ? await mayGo(ctx.db, p.orgId, mover, { label: `registry ${row.prefix}` }, leaving, to) : undefined;
  await ctx.db.transaction(async (tx) => {
    await tx.query('update decision_registries set workspace_id = $2 where id = $1', [row.id, to.id]);
    const details = { registryId: row.id, prefix: row.prefix, from: row.workspace_id, to: to.id, records };
    await audit(tx, ctx.log, { orgId: p.orgId, who, what: 'registry.move', surface: p.surface, target: `workspace:${row.workspace_id}`, details });
    await audit(tx, ctx.log, { orgId: p.orgId, who, what: 'registry.move', surface: p.surface, target: `workspace:${to.id}`, details });
    await auditCrossing(tx, ctx.log, { orgId: p.orgId, who, surface: p.surface }, exit, to.slug);
    // Its records' lines now belong to the scope of the workspace they moved to.
    await rebuildStandards(ctx, tx, p.orgId, who);
  });
  ctx.log.info('registry.moved', { registryId: row.id, prefix: row.prefix, from: row.workspace_id, to: to.id, by: p.userId });
  return { prefix: row.prefix, from: workspace, to: to.slug, records };
}
