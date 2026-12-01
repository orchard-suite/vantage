/**
 * A copy is a mirror run once (VAN-3078). Its connector says on a run's
 * last push (`complete`) once it has read every ticket and owes no file,
 * so a run that could not send a file holds the copy until a later one
 * sends it. Pushes become ingest jobs that may run out of order or retry,
 * so the copy finishes only once every push the connector sent before that
 * one is written: then the hub cuts the mirror over and, when asked,
 * archives the workspace (VAN-3077).
 * A push that failed for good leaves the mirror live, so the next run
 * reads again and finishes it.
 */
import type { AppContext } from '../context.ts';
import { maybe } from '../db/db.ts';
import { enqueue, type JobLog } from '../worker/jobs.ts';
import { audit } from '../audit.ts';
import { rebuildNow } from '../standards/publish.ts';
import { liveMirrorBySource } from './mirror.ts';
import { indexWorkspaceItems } from '../tracking/store.ts';

/** Seconds between checks while earlier pushes are still being written. */
const WAIT_SECONDS = 20;

/** Queues the finish of a copy whose connector read every ticket; `after` is when the push that said so arrived. */
export async function copyRead(ctx: AppContext, orgId: string, sourceId: string, after: Date): Promise<void> {
  const m = await liveMirrorBySource(ctx.db, sourceId);
  if (!m?.once) return;
  await enqueue(ctx.db, { orgId, kind: 'mirror-once', payload: { sourceId, after: after.toISOString() } });
}

export type CopyOutcome = 'finished' | 'waiting' | 'incomplete' | 'not a copy';

/** The mirror-once job: finishes the copy when every earlier push is written, waits when some are still queued, and stops when one failed. */
export async function finishCopy(ctx: AppContext, payload: Record<string, unknown>, jlog: JobLog): Promise<CopyOutcome> {
  const sourceId = String(payload['sourceId'] ?? '');
  const after = new Date(String(payload['after'] ?? ''));
  const m = await liveMirrorBySource(ctx.db, sourceId);
  if (!m?.once) return 'not a copy';
  const earlier = await ctx.db.query<{ state: string; n: number }>(
    "select state, count(*)::int as n from jobs where kind = 'ingest' and payload->>'sourceId' = $1 and created_at < $2 and state <> 'done' group by state",
    [sourceId, after],
  );
  if (earlier.some((r) => r.state === 'failed')) {
    jlog.add('warn', 'a push of this copy failed; the mirror stays live so its next run reads again', { sourceId });
    ctx.log.warn('mirror.once.incomplete', { sourceId, workspaceId: m.workspace_id });
    return 'incomplete';
  }
  if (earlier.length) {
    await enqueue(ctx.db, { orgId: m.org_id, kind: 'mirror-once', payload, runAt: new Date(Date.now() + WAIT_SECONDS * 1000) });
    jlog.add('info', 'earlier pushes are still being written; checking again', { pending: earlier.reduce((s, r) => s + r.n, 0) });
    return 'waiting';
  }
  const items = Number((await maybe<{ n: number }>(ctx.db, 'select count(*)::int as n from items where workspace_id = $1', [m.workspace_id]))?.n ?? 0);
  await ctx.db.transaction(async (tx) => {
    await tx.query("update workspace_mirrors set live = false, cut_at = now() where workspace_id = $1", [m.workspace_id]);
    if (m.source_id) await tx.query('update sources set enabled = false, updated_at = now() where id = $1', [m.source_id]);
    if (m.once === 'archive') {
      await tx.query('update workspaces set disabled_at = now(), purge_after = null where id = $1', [m.workspace_id]);
      await indexWorkspaceItems(tx, m.workspace_id, false);
    }
    await audit(tx, ctx.log, { orgId: m.org_id, who: 'worker', what: m.once === 'archive' ? 'workspace.copy.archived' : 'workspace.copy.cut', surface: 'worker', target: `workspace:${m.workspace_id}`, details: { project: m.project, items } });
  });
  if (m.once === 'archive') await rebuildNow(ctx, m.org_id, 'worker');
  jlog.add('info', `copied ${items} items from ${m.project}${m.once === 'archive' ? ' and archived the workspace' : ''}`, { workspaceId: m.workspace_id });
  ctx.log.info('mirror.once.finished', { workspaceId: m.workspace_id, project: m.project, items, then: m.once });
  return 'finished';
}
