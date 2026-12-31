/**
 * A release with a new drawing (renderer.ts) redraws every document an
 * older drawing drew, before a person's save has to. Each view's digest
 * names the drawing that made it, so the first draw under a new one lays
 * every view out again; done here in the background, the next save reuses
 * them. A release that leaves the drawing as it was redraws nothing.
 *
 * One driver job per organization and release, started by every worker
 * and kept unique by its schedule key. One driver runs at a time in an
 * organization, so a driver another drawing started goes to the drawing
 * whose workers started last: a new worker takes over an older drawing's
 * driver, and an old worker still running in a rollout hands a newer one
 * back. Each run queues the next document
 * still drawn by an older release as a `redraw` draw under the document's
 * own draw key, so it never draws beside a save or a refresh of the same
 * document and folds into one that waits. It is claimed after every other
 * job and its tasks run in the render pool's last lane. A finished redraw
 * wakes the driver; it polls too, in case it was missed. What is left is
 * read from the render states a batch at a time, and each document of a
 * batch is looked at again before it is queued, so a restart goes on where
 * it stopped and a document a save drew meanwhile is passed over.
 */
import type { AppContext } from '../context.ts';
import { RENDERER } from '../render/renderer.ts';
import { documentById, headVersion } from '../documents/repo.ts';
import { renderVersion, type RenderOutcome } from './artifacts.ts';
import { enqueue, enqueueDraw, wakeWorkers, type JobLog, type JobRow } from './jobs.ts';
import { HOMES } from '../proving/org.ts';

/** How long the driver waits for a redraw to wake it before it looks again. */
const POLL_MS = 5_000;
/** How many documents the driver takes from one look at everything that is left; it logs its progress at each look. */
const BATCH = 25;
/** Runs a worker of an older drawing hands a newer driver back before it is dropped: about ten minutes. */
const HANDOFFS = 120;
/** When this process's workers started; the drawing whose workers started last owns the driver. */
const BORN = new Date().toISOString();

interface DriverState {
  readonly release: string;
  /** When the workers of the driver's drawing started. */
  readonly born?: string;
  readonly startedAt?: string;
  readonly documents?: number;
  /** The documents to draw next, from the last look at everything left. */
  readonly next?: readonly string[];
  readonly handoffs?: number;
}

const driverKey = (orgId: string): string => `release-redraw:${orgId}`;

/** Starts this release's redraw in every organization; a no-op where it has started before. */
export async function startReleaseRedraw(ctx: AppContext): Promise<number> {
  let started = 0;
  for (const org of await ctx.db.query<{ id: string }>(HOMES)) {
    const id = await enqueue(ctx.db, { orgId: org.id, kind: 'release-redraw', payload: { release: RENDERER, born: BORN } satisfies DriverState, scheduleKey: `release-redraw:${RENDERER}:${org.id}`, dedupeKey: driverKey(org.id) });
    if (id) started++;
  }
  return started;
}

export interface DriverOutcome {
  readonly release: string;
  readonly left: number;
  readonly queued?: string;
  readonly done?: boolean;
}

export async function runReleaseRedraw(ctx: AppContext, job: JobRow, jlog: JobLog): Promise<DriverOutcome> {
  const state = job.payload as unknown as DriverState;
  const log = ctx.log.child({ task: 'release-redraw', orgId: job.org_id, release: state.release });
  // A driver of an older drawing is taken over, so this drawing's redraw starts now and never waits for one that will not run.
  if (state.release !== RENDERER && (state.born ?? '') < BORN) {
    log.info('release.redraw.taken', { worker: RENDERER });
    await again(ctx, job.org_id, { release: RENDERER, born: BORN }, 0);
    return { release: RENDERER, left: -1 };
  }
  // A worker of an older drawing (one still running during a rollout) leaves a newer driver to its own workers.
  if (state.release !== RENDERER) {
    const handoffs = (state.handoffs ?? 0) + 1;
    if (handoffs > HANDOFFS) log.warn('release.redraw.dropped', { worker: RENDERER, handoffs });
    else await again(ctx, job.org_id, { ...state, handoffs }, POLL_MS);
    return { release: state.release, left: -1 };
  }
  // One at a time, so a release never holds more than one of the worker's slots.
  const running = await redrawsRunning(ctx, job.org_id);
  if (running && state.startedAt !== undefined) {
    await again(ctx, job.org_id, state, POLL_MS);
    return { release: RENDERER, left: -1 };
  }
  const known = state.next?.length ? await staleDocuments(ctx, job.org_id, state.next) : [];
  const all = known.length ? undefined : await staleDocuments(ctx, job.org_id);
  const started = state.startedAt ?? new Date().toISOString();
  const documents = state.documents ?? (all?.length ?? 0) + running;
  if (state.startedAt === undefined) {
    log.info('release.redraw.start', { documents });
    jlog.add('info', 'redraw started', { documents });
  }
  if (all) {
    const counts = await redrawsEnded(ctx, job.org_id);
    const ms = Date.now() - new Date(started).getTime();
    if (!all.length && !running) {
      log.info('release.redraw.end', { documents, drawn: counts.done, failed: counts.failed, ms });
      jlog.add('info', 'redraw finished', { documents, drawn: counts.done, failed: counts.failed, ms });
      ctx.metrics.releaseRedraw.record(ms / 1000, { release: RENDERER });
      return { release: RENDERER, left: 0, done: true };
    }
    if (state.startedAt !== undefined) log.info('release.redraw.progress', { documents, drawn: counts.done, failed: counts.failed, left: all.length, ms });
  }
  const batch = all ? all.slice(0, BATCH) : known;
  const first = running ? undefined : batch[0];
  const queued = first ? await enqueueDraw(ctx.db, { orgId: job.org_id, kind: 'redraw', documentId: first, payload: { release: RENDERER } }) : undefined;
  await again(ctx, job.org_id, { release: RENDERER, born: state.born ?? BORN, startedAt: started, documents, next: first ? batch.slice(1) : batch }, POLL_MS);
  return { release: RENDERER, left: all?.length ?? known.length, ...(queued ? { queued } : {}) };
}

/** One document's redraw: its head drawn by this release, in the last lane. */
export async function runRedraw(ctx: AppContext, job: JobRow, jlog: JobLog): Promise<RenderOutcome | { skipped: string }> {
  try {
    const doc = await documentById(ctx.db, String(job.payload['documentId'] ?? ''));
    const head = doc ? await headVersion(ctx.db, doc) : undefined;
    if (!head) return { skipped: 'no document or head' };
    if (job.payload['release'] !== RENDERER) return { skipped: `queued by release ${String(job.payload['release'])}` };
    return await renderVersion(ctx, head, { replace: true, jlog, trigger: 'release' });
  } finally {
    await wake(ctx, job.org_id);
  }
}

/** Documents whose head an older release drew, newest first, of all or `among` these; none another draw waits on, and none whose redraw failed this release. */
async function staleDocuments(ctx: AppContext, orgId: string, among?: readonly string[]): Promise<string[]> {
  const rows = await ctx.db.query<{ id: string }>(
    `select d.id from documents d
       join versions v on v.id = d.head_version_id
       join render_states rs on rs.version_hash = v.hash
      where d.org_id = $1 and rs.renderer is distinct from $2 ${among ? 'and d.id = any($3::text[])' : ''}
        and not exists (select 1 from jobs j where j.dedupe_key = 'doc:' || d.id and j.state in ('queued', 'running'))
        and not exists (select 1 from job_history f where f.org_id = $1 and f.kind = 'redraw' and f.payload->>'release' = $2 and f.state = 'failed' and f.payload->>'documentId' = d.id)
      order by d.updated_at desc`,
    [orgId, RENDERER, ...(among ? [among] : [])],
  );
  return rows.map((r) => r.id);
}

/** This release's redraws in an organization that wait or run. */
async function redrawsRunning(ctx: AppContext, orgId: string): Promise<number> {
  const rows = await ctx.db.query<{ n: number }>("select count(*)::int as n from jobs where org_id = $1 and kind = 'redraw' and state in ('queued', 'running') and payload->>'release' = $2", [orgId, RENDERER]);
  return rows[0]?.n ?? 0;
}

/** This release's redraws in an organization that ended, by how. */
async function redrawsEnded(ctx: AppContext, orgId: string): Promise<{ done: number; failed: number }> {
  const rows = await ctx.db.query<{ done: number; failed: number }>(
    `select count(*) filter (where state = 'done')::int as done, count(*) filter (where state = 'failed')::int as failed
       from job_history where org_id = $1 and kind = 'redraw' and payload->>'release' = $2`,
    [orgId, RENDERER],
  );
  return rows[0] ?? { done: 0, failed: 0 };
}

async function again(ctx: AppContext, orgId: string, state: DriverState, delayMs: number): Promise<void> {
  await enqueue(ctx.db, { orgId, kind: 'release-redraw', payload: { ...state }, dedupeKey: driverKey(orgId), runAt: new Date(Date.now() + delayMs) });
}

/** Brings the waiting driver forward, now that a redraw is done. */
async function wake(ctx: AppContext, orgId: string): Promise<void> {
  const rows = await ctx.db.query<{ id: string }>("update jobs set run_at = now() where dedupe_key = $1 and state = 'queued' returning id", [driverKey(orgId)]);
  if (rows[0]) await wakeWorkers(ctx.db);
}

