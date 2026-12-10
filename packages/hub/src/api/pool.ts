/**
 * What the shared connector pool may do: lease the connector runs the hub
 * queued, keep a lease alive, say how a run ended, and hand runs back when
 * it stops. Only an app with the pool role calls these, and it acts as no
 * connector: each run signs in as its connector's own app and pushes
 * through the connector routes in push.ts. A lease request waits at the
 * hub for a run, woken by the job queue's notices, so the pool hears of a
 * run within moments without asking every second. A queued run whose
 * connector was removed, paused, or stopped since is closed, not handed out.
 * A run that ended in an error the connector did not record itself, such
 * as one whose app could not sign in, is recorded as a failed run here.
 */
import { Hono, type Context } from 'hono';
import { z } from 'zod';
import type { AppContext } from '../context.ts';
import type { HubEnv } from '../web/env.ts';
import type { OpenApiRegistry } from './openapi.ts';
import { body } from './common.ts';
import { forbidden, unauthorized } from '../http.ts';
import { claim, fail, finish, jobById, JOBS_CHANNEL, POOL, releaseJobs, renewLeases, type JobLogLine } from '../worker/jobs.ts';
import { sourceById } from '../sources/repo.ts';
import { recordFailedRun } from '../sources/ingest.ts';
import { maybe } from '../db/db.ts';
import { runRefusal } from '../sources/runs.ts';
import { noteProcess } from '../load/measure.ts';

/** The longest a lease request waits at the hub; under the idle timeout of the ingresses in front of it. */
export const LEASE_WAIT_MAX_SECONDS = 25;

const Worker = z.string().trim().min(1).max(120);
/** How the pool process is, which it sends with each lease and renewal for the Health room (VAN-3107). */
const Sample = z.object({ rss: z.number().nonnegative(), cpuMs: z.number().nonnegative(), limit: z.number().positive().optional() }).strict();
const SAMPLE_DOC = 'how the pool process is: rss bytes, cpuMs since its last sample, and its container memory limit';

const line = (level: JobLogLine['level'], message: string, fields?: Record<string, unknown>): JobLogLine => ({ at: new Date().toISOString(), level, message, ...(fields ? { fields } : {}) });

export function poolRoutes(ctx: AppContext, reg: OpenApiRegistry): Hono<HubEnv> {
  const app = new Hono<HubEnv>();
  const log = ctx.log.child({ surface: 'pool' });

  // One subscription per process; every waiting lease request hears each notice and looks again.
  const waiters = new Set<() => void>();
  let listening: Promise<unknown> | undefined;
  const listen = (): void => {
    listening ??= ctx.db
      .listen(JOBS_CHANNEL, () => {
        for (const w of waiters) w();
      })
      .catch((err: Error) => {
        listening = undefined;
        log.warn('pool.listen.failed', { error: err.message });
      });
  };
  const nap = (ms: number, signal: AbortSignal): Promise<void> =>
    new Promise((resolve) => {
      const done = (): void => {
        clearTimeout(timer);
        waiters.delete(done);
        signal.removeEventListener('abort', done);
        resolve();
      };
      const timer = setTimeout(done, ms);
      waiters.add(done);
      signal.addEventListener('abort', done, { once: true });
    });

  /** The pool's name for this worker in job leases: its app, then the name it gave. */
  const owner = (c: Context<HubEnv>, worker: string): string => {
    const p = c.get('principal');
    if (!p) throw unauthorized();
    if (!p.connector?.pool) throw forbidden('the connector pool role is required');
    return `pool:${p.connector.clientId}:${worker}`;
  };

  reg.add({ method: 'post', path: '/connector-pool/lease', summary: 'Lease the next connector run the hub queued, waiting up to wait seconds for one', tag: 'pool', body: { worker: "the pool runner's name", wait: `seconds to wait for a run, at most ${LEASE_WAIT_MAX_SECONDS}`, process: SAMPLE_DOC }, auth: 'pool', responses: { '200': 'a run: its job id, the connector, and the app it signs in as, with the lease seconds', '204': 'no run came while it waited' } });
  app.post('/connector-pool/lease', async (c) => {
    const input = await body(c, z.object({ worker: Worker, wait: z.number().int().min(0).max(LEASE_WAIT_MAX_SECONDS).default(0), process: Sample.optional() }).strict());
    const by = owner(c, input.worker);
    if (input.process) noteProcess(ctx.load.ledger, 'pool', input.worker, input.process);
    const until = Date.now() + input.wait * 1000;
    const signal = c.req.raw.signal;
    listen();
    for (;;) {
      const began = performance.now();
      const job = await claim(ctx.db, by, POOL);
      ctx.metrics.jobClaim.record((performance.now() - began) / 1000, { found: !!job, lane: 'pool' });
      if (job) {
        const source = await sourceById(ctx.db, String(job.payload['sourceId'] ?? ''));
        const refused = source ? await runRefusal(source, ctx) : 'the connector is gone';
        if (!source || refused) {
          await finish(ctx.db, job, [line('info', 'not run', { reason: refused })]);
          log.info('pool.run.dropped', { jobId: job.id, connectorId: job.payload['sourceId'], reason: refused });
          continue;
        }
        log.info('pool.leased', { jobId: job.id, connectorId: source.id, worker: by, trigger: job.payload['trigger'], waitedMs: Date.now() - job.run_at.getTime() });
        return c.json({ job: { id: job.id, connector: source.id, clientId: source.client_id }, leaseSeconds: ctx.config.JOB_LEASE_SECONDS });
      }
      const left = until - Date.now();
      if (left <= 0 || signal.aborted) return c.body(null, 204);
      await nap(left, signal);
    }
  });

  reg.add({ method: 'post', path: '/connector-pool/jobs/:job/renew', summary: 'Keep the lease on a run this worker holds', tag: 'pool', params: ['job'], body: { worker: "the pool runner's name", process: SAMPLE_DOC }, auth: 'pool', responses: { '200': 'held: false when the hub took the run back' } });
  app.post('/connector-pool/jobs/:job/renew', async (c) => {
    const input = await body(c, z.object({ worker: Worker, process: Sample.optional() }).strict());
    const held = (await renewLeases(ctx.db, owner(c, input.worker), [c.req.param('job')])).size > 0;
    if (input.process) noteProcess(ctx.load.ledger, 'pool', input.worker, input.process);
    if (!held) log.warn('pool.lease.lost', { jobId: c.req.param('job'), worker: input.worker });
    return c.json({ held });
  });

  reg.add({ method: 'post', path: '/connector-pool/jobs/:job/done', summary: 'Say how a run ended; a failure the connector did not record itself is recorded as its failed run', tag: 'pool', params: ['job'], body: { worker: "the pool runner's name", error: 'why it failed, when it did' }, auth: 'pool', responses: { '200': 'state: done, failed, or lost when the hub had taken it back' } });
  app.post('/connector-pool/jobs/:job/done', async (c) => {
    const input = await body(c, z.object({ worker: Worker, error: z.string().min(1).max(4000).optional() }).strict());
    const by = owner(c, input.worker);
    const job = await jobById(ctx.db, c.req.param('job'));
    if (!job || job.kind !== 'connector-run' || job.state !== 'running' || job.locked_by !== by) return c.json({ state: 'lost' });
    if (input.error) {
      // A run that failed before its app could reach the hub left no run of its own; the connector's page still says why.
      const source = await sourceById(ctx.db, String(job.payload['sourceId'] ?? ''));
      const recorded = await maybe(ctx.db, 'select 1 as x from source_runs where job_id = $1 limit 1', [job.id]);
      if (source && !recorded) await recordFailedRun(ctx, { source, trigger: 'push', startedAt: job.run_at, jobId: job.id, who: by }, input.error);
    }
    const state = input.error ? await fail(ctx.db, job, input.error, [line('error', input.error)]) : (await finish(ctx.db, job, [line('info', 'ran')])) ? 'done' : 'running';
    ctx.metrics.jobs.add(1, { task: 'connector-run', outcome: input.error ? 'failed' : 'done' });
    log.info('pool.run.end', { jobId: job.id, connectorId: job.payload['sourceId'], state, error: input.error });
    return c.json({ state: state === 'running' ? 'lost' : state });
  });

  reg.add({ method: 'post', path: '/connector-pool/release', summary: 'Hand runs back to the queue without spending an attempt; for a pool runner that stops', tag: 'pool', body: { worker: "the pool runner's name", jobs: 'job ids' }, auth: 'pool', responses: { '200': 'how many went back' } });
  app.post('/connector-pool/release', async (c) => {
    const input = await body(c, z.object({ worker: Worker, jobs: z.array(z.string().min(1)).max(100) }).strict());
    const released = await releaseJobs(ctx.db, owner(c, input.worker), input.jobs);
    log.info('pool.released', { worker: input.worker, released });
    return c.json({ released });
  });

  return app;
}
