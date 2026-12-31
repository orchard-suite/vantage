/**
 * A copy is a mirror run once (VAN-3078). Its connector says on a run's
 * last push (`complete`) once it has read every ticket and owes no file,
 * so a run that could not send a file holds the copy until a later one
 * sends it. Pushes become ingest jobs that may run out of order or retry,
 * so the copy finishes only once every push the connector sent before that
 * one is written: then the hub cuts the mirror over and, when asked,
 * archives the workspace (VAN-3077).
 * A push that failed for good lost tickets that later runs, reading only
 * what changed, would never send again. So the copy owes a full read: the
 * hub marks it (`read_all`), asks its connector to read every ticket on
 * each run while the mark stands (`servedConfig`), and finishes it only on
 * a run that read them all (`full`) with none of that run's pushes failed.
 */
import { takeOverDesk } from './mirror-desk.ts';
import type { AppContext } from '../context.ts';
import { maybe, type Db } from '../db/db.ts';
import { enqueue, type JobLog } from '../worker/jobs.ts';
import { audit } from '../audit.ts';
import { rebuildNow } from '../standards/publish.ts';
import { liveMirrorBySource, type MirrorRow } from './mirror.ts';
import { foldsInto, plannedFold, startFold } from './mirror-fold.ts';
import { isWorkspaceOwner, type WorkspaceRow } from '../authz.ts';
import { asPerson } from '../files/as-person.ts';
import { forbidden, HttpError } from '../http.ts';
import { workspaceById } from '../workspace-by-id.ts';
import { indexWorkspaceItems } from '../tracking/store.ts';
import type { Batch } from '@vantage/connectors';

/** Seconds between checks while earlier pushes are still being written. */
const WAIT_SECONDS = 20;

/**
 * Settles a mirror's owed full read on a push that read every ticket or page
 * (`full`), and queues the finish of a copy whose connector read them all
 * and owes nothing (`complete`); `after` is when the push arrived, and
 * `batch` that push. A full read is paid by the run that read the last one,
 * whatever it still owes: what it owes, a file or a page the hub could not
 * save, is read again on its own, so it never makes every page read again.
 */
export async function copyRead(ctx: AppContext, orgId: string, sourceId: string, after: Date, batch: Pick<Batch, 'observed' | 'full' | 'complete'>): Promise<void> {
  const m = await liveMirrorBySource(ctx.db, sourceId);
  if (!m) return;
  if (m.read_all && batch.full) await ctx.db.query('update workspace_mirrors set read_all = false where workspace_id = $1', [m.workspace_id]);
  if (!m.once || !batch.complete) return;
  await enqueue(ctx.db, { orgId, kind: 'mirror-once', payload: { sourceId, after: after.toISOString(), observed: batch.observed, full: batch.full === true } });
}

/** Whether the source writes a live mirror that owes a full read (a copy whose push failed, or a mirror armed again), so its connector is asked to read every ticket. */
export async function owesFullRead(db: Db, sourceId: string): Promise<boolean> {
  return (await liveMirrorBySource(db, sourceId))?.read_all === true;
}

export type CopyOutcome = 'finished' | 'waiting' | 'incomplete' | 'not a copy';

/**
 * The mirror-once job: finishes the copy when every earlier push is
 * written, waits when some are still queued, and stops when one failed or
 * a full read is still owed. A run that read every ticket (`full`)
 * supersedes the pushes of every run before it, so only its own failed
 * pushes, known by its read time, still count.
 */
export async function finishCopy(ctx: AppContext, payload: Record<string, unknown>, jlog: JobLog): Promise<CopyOutcome> {
  const sourceId = String(payload['sourceId'] ?? '');
  const after = new Date(String(payload['after'] ?? ''));
  const full = payload['full'] === true;
  const observed = typeof payload['observed'] === 'string' ? payload['observed'] : null;
  const m = await liveMirrorBySource(ctx.db, sourceId);
  if (!m?.once) return 'not a copy';
  const earlier = await ctx.db.query<{ state: string; n: number }>(
    "select state, count(*)::int as n from all_jobs where org_id = $5 and kind = 'ingest' and payload->>'sourceId' = $1 and created_at < $2 and state <> 'done' and (state <> 'failed' or not $3 or payload->>'observed' = $4) group by state",
    [sourceId, after, full, observed, m.org_id],
  );
  if (earlier.some((r) => r.state === 'failed')) {
    await ctx.db.query('update workspace_mirrors set read_all = true where workspace_id = $1', [m.workspace_id]);
    jlog.add('warn', 'a push of this copy failed; the mirror stays live and its next run reads every ticket again', { sourceId });
    ctx.log.warn('mirror.once.incomplete', { sourceId, workspaceId: m.workspace_id, full });
    return 'incomplete';
  }
  if (earlier.length) {
    await enqueue(ctx.db, { orgId: m.org_id, kind: 'mirror-once', payload, runAt: new Date(Date.now() + WAIT_SECONDS * 1000) });
    jlog.add('info', 'earlier pushes are still being written; checking again', { pending: earlier.reduce((s, r) => s + r.n, 0) });
    return 'waiting';
  }
  if (m.read_all && !full) {
    jlog.add('info', 'this run read only changed tickets, and the copy owes a full read; the next run reads every ticket', { sourceId });
    ctx.log.info('mirror.once.owed', { sourceId, workspaceId: m.workspace_id });
    return 'incomplete';
  }
  const ws = (await workspaceById(ctx.db, m.workspace_id))!;
  if (await foldsInto(ctx.db, ws, m)) return foldedCopy(ctx, ws, m, jlog);
  const items = Number((await maybe<{ n: number }>(ctx.db, 'select count(*)::int as n from items where workspace_id = $1', [m.workspace_id]))?.n ?? 0);
  await ctx.db.transaction(async (tx) => {
    await tx.query('update workspace_mirrors set live = false, cut_at = now(), read_all = false where workspace_id = $1', [m.workspace_id]);
    if (m.source_id) await tx.query('update sources set enabled = false, updated_at = now() where id = $1', [m.source_id]);
    await takeOverDesk(tx, m);
    if (m.once === 'archive') {
      await tx.query('update workspaces set disabled_at = now(), purge_after = null where id = $1', [m.workspace_id]);
      await indexWorkspaceItems(tx, m.workspace_id, false);
    }
    await audit(tx, ctx.log, { orgId: m.org_id, who: 'worker', what: m.once === 'archive' ? 'workspace.copy.archived' : 'workspace.copy.cut', surface: 'worker', target: `workspace:${m.workspace_id}`, details: { project: m.project, items } });
  });
  if (m.once === 'archive') await rebuildNow(ctx, m.org_id, 'worker');
  jlog.add('info', `copied ${items} items from ${m.project}${m.once === 'archive' ? ' and archived the space' : ''}`, { workspaceId: m.workspace_id });
  ctx.log.info('mirror.once.finished', { workspaceId: m.workspace_id, project: m.project, items, then: m.once });
  return 'finished';
}

/** A copy that sits under a team's space ends as a cutover does (VAN-3209): its work moves there, for the person who started the copy, while they may still do both. */
async function foldedCopy(ctx: AppContext, ws: WorkspaceRow, m: MirrorRow, jlog: JobLog): Promise<CopyOutcome> {
  if (m.folding_at) return 'finished';
  try {
    const p = m.started_by ? await asPerson(ctx.db, m.org_id, m.started_by) : undefined;
    if (!p || !isWorkspaceOwner(p, ws)) throw forbidden(`whoever started this copy no longer owns ${ws.slug}; its owner switches it over`);
    await startFold(ctx, p, ws, m, (await plannedFold(ctx, p, ws, m))!);
    jlog.add('info', `copied everything from ${m.project}; it moves into its team's space now`, { workspaceId: ws.id });
    return 'finished';
  } catch (err) {
    if (!(err instanceof HttpError)) throw err;
    await ctx.db.query('update workspace_mirrors set fold_error = $2 where workspace_id = $1', [ws.id, err.message.slice(0, 1000)]);
    jlog.add('warn', `the copy is whole and cannot move yet; its owner settles it and switches over: ${err.message}`, { workspaceId: ws.id });
    ctx.log.warn('mirror.once.held', { workspaceId: ws.id, why: err.message });
    return 'incomplete';
  }
}
