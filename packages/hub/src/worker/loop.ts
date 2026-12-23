/**
 * The worker loop: claim jobs up to the concurrency limit, run each inside
 * a span, record the outcome. Wakes on NOTIFY and polls on a timer so a
 * missed notification costs one interval, never a stuck queue. Renews the
 * lease on what it runs, takes back jobs whose worker died, and on stop
 * waits a grace period, then hands back what is still running. Schedules
 * the daily gc and purge jobs for every organization, and starts a new
 * drawing's redraw (release-redraw.ts). Every few seconds it ends the
 * claims of runs gone quiet and claims past their end (VAN-3080).
 */
import { endPlans } from '../tracking/plan-run.ts';
import { sweepDrops } from '../tracking/step-secret.ts';
import { switchNet } from '../live/switches.ts';
import { runBundleNotices } from '../bundles/notify.ts';
import { applyRules } from '../jobs/rules.ts';
import { fireRoutines, fireScheduled } from '../tracking/routine-fire.ts';
import { check, jobPass, scheduleDue as installDue } from '../jobs/fire.ts';
import { lookAgain, nudgeRanOut, orderPass } from '../tracking/order-check.ts';
import { liftEnded } from '../steering/lift.ts';
import { stalePass } from '../jobs/stale.ts';
import { releasedPass } from '../jobs/released.ts';
import { intakePass } from '../jobs/intake.ts';
import { showcasePass } from '../jobs/showcase.ts';
import { sendFires } from '../jobs/runner.ts';
import { askGrant } from '../jobs/grant.ts';
import { endsPass } from '../jobs/ends.ts';
import { followTemplates, releaseWaiting } from '../jobs/after.ts';
import { runDetectors } from '../insights/run.ts';
import { keepForecast } from '../forecast/plan.ts';
import type { AppContext } from '../context.ts';
import { SpanStatusCode } from '@opentelemetry/api';
import { within } from '../load/work.ts';
import { runCensus } from '../load/census.ts';
import { DB_OWN_MS, readDbOwn } from '../load/db-own.ts';
import { lanesOf, laneOf, takesOf } from './lanes.ts';
import { claim, enqueue, fail, finish, JobLog, JOBS_CHANNEL, reclaimExpired, releaseJobs, renewLeases, type JobRow } from './jobs.ts';
import { runRender } from './render.ts';
import { dropFiles, runGc, runPurge } from './gc.ts';
import { runIngestJob } from './ingest-run.ts';
import { finishCopy } from '../sources/mirror-once.ts';
import { runOverlay } from './overlay.ts';
import { runPictures } from './pictures.ts';
import { runRedraw, runReleaseRedraw, startReleaseRedraw } from './release-redraw.ts';
import { runPublicationJob } from './publication-run.ts';
import { runReview } from './review.ts';
import { runGenerate } from '../revise/generate.ts';
import { createScheduler, queueCensus } from './schedule.ts';
import { randomId } from '../crypto.ts';
import { RENDERER } from '../render/renderer.ts';
import { endException } from '../standards/exception-write.ts';
import { duePass, lastDuePass } from '../tracking/notify-items.ts';
import { fileAsks } from '../tracking/checkpoint-ask.ts';
import { PASS_SECONDS, runsPass } from '../tracking/liveness.ts';
import { settleAsks, settledText } from '../tracking/ask-settle.ts';
import { wakePass } from '../tracking/wake.ts';
import { deliverOutbox } from '../events/outbox.ts';
import { pushCatalog } from '../catalog/push.ts';
import { readCause, readWaits, waitsNet } from '../catalog/waits.ts';
import { readRun, runCause, runsNet } from '../catalog/runs.ts';
import { runIndex } from '../indexing/feed.ts';
import { reconcileIndex } from '../indexing/reconcile.ts';
import { startingPlans } from '../tracking/space-plans.ts';
import { backfillLists, listsFor } from '../tracking/projects.ts';
import { rekeySpace } from '../tracking/rekey.ts';
import { relayShipped } from '../tracking/register.ts';
import { judgeChecks } from '../tracking/check-judge.ts';
import { reworkKind, reworkUnheld } from '../tracking/worked.ts';
import { settleInFlight } from '../tracking/in-flight.ts';
import { FOLD_MS, foldPass } from '../models/model.ts';
import { MODELS } from '../models/models.ts';
import { COPY_MS, refreshCopies } from '../day/refresh.ts';
import { SCORE_MS, scorePass } from '../friction/days.ts';
import { stepPass } from '../tracking/step-wake.ts';
import { keepRelease } from '../friction/releases.ts';
import { buildDesks, markMoved, MARKS_MS } from '../models/desk.ts';
import { makeMonths } from '../tracking/store.ts';

/** How often a worker makes the log's coming month pieces, and how far ahead (VAN-3122). */
const MONTHS_EVERY_MS = 3_600_000;
/** How often a worker brings every Inbox in line with what may wait on a person (ask-settle.ts). */
const ASKS_EVERY_MS = 600_000;
const MONTHS_AHEAD_DAYS = 62;

export interface Worker {
  readonly id: string;
  /** Runs one job if there is one; returns whether it did. */
  tick(): Promise<boolean>;
  /** Drains the queue one job at a time; for tests and benchmarks. */
  drain(): Promise<number>;
  start(): Promise<void>;
  stop(): Promise<void>;
}

const MAINTENANCE_HOURS = 24;

export function createWorker(ctx: AppContext): Worker {
  const id = `worker-${randomId(6)}`;
  // The lane this worker serves, its kinds and its slots (VAN-4002).
  const lanes = lanesOf(ctx.config);
  const lane = laneOf(lanes, ctx.config.WORKER_LANE);
  const takes = takesOf(lanes, lane);
  const log = ctx.log.child({ worker: id, lane: lane.name });
  let running = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let unlisten: (() => Promise<void>) | undefined;
  let wake: (() => void) | undefined;
  let woken = false;
  let busy: Promise<void> = Promise.resolve();
  // The read models, the feed's teller first, apart from the job loop, so a page hears of a change within a second however long a job runs (VAN-3120, VAN-3123).
  let folding: ReturnType<typeof setInterval> | undefined;
  let folded: Promise<unknown> = Promise.resolve();
  let foldFree = true;
  // Each pass of the worker's own is a named piece of work in the load ledger, so none of its time is counted under no name (VAN-3107).
  const named = <T>(name: string, fn: () => Promise<T>): Promise<T> => ctx.load.loop(name, fn);
  const foldOnce = foldPass(ctx.db, MODELS, log, named);
  const fold = (): void => {
    if (!foldFree) return;
    foldFree = false;
    folded = foldOnce()
      .catch((err: unknown) => log.warn('model.fold.pass_failed', { error: err as Error }))
      .finally(() => (foldFree = true));
  };
  // The copy of each person's day is read again apart too, as each person through the gate (VAN-3192).
  let copying: ReturnType<typeof setInterval> | undefined;
  let copied: Promise<unknown> = Promise.resolve();
  let copyFree = true;
  const copy = (): void => {
    if (!copyFree) return;
    copyFree = false;
    copied = named('day copies', () => refreshCopies(ctx))
      .catch((err: unknown) => log.warn('day.copy.pass.failed', { error: err as Error }))
      .finally(() => (copyFree = true));
  };
  // Each person's friction score from history is kept apart too (VAN-3196).
  let scoring: ReturnType<typeof setInterval> | undefined;
  let scored: Promise<unknown> = Promise.resolve();
  let scoreFree = true;
  const score = (): void => {
    if (!scoreFree) return;
    scoreFree = false;
    scored = named('friction scores', () => scorePass(ctx.db, log))
      .catch((err: unknown) => log.warn('friction.pass.failed', { error: err as Error }))
      .finally(() => (scoreFree = true));
  };
  // The Desk's rows are built apart again, so a slow build never holds up the teller.
  let building: ReturnType<typeof setInterval> | undefined;
  let built: Promise<unknown> = Promise.resolve();
  let buildFree = true;
  let lastMarks = 0;
  const build = (): void => {
    if (!buildFree) return;
    buildFree = false;
    built = (async () => {
      if (Date.now() - lastMarks >= MARKS_MS) {
        lastMarks = Date.now();
        await named('desk marks', () => markMoved(ctx.db));
      }
      await named('desk build', () => buildDesks(ctx, log));
    })()
      .catch((err: unknown) => log.warn('desk.build.pass_failed', { error: err as Error }))
      .finally(() => (buildFree = true));
  };
  const scheduler = createScheduler(ctx);
  // When this worker last ended lost runs and lapsed claims; every worker runs the pass, and each claim is read again under its lock.
  let lastPass = 0;
  let lastMonths = 0;
  let lastAsks = 0;
  let lastOwn = 0;
  const passRuns = async (): Promise<void> => {
    if (Date.now() - lastPass < PASS_SECONDS * 1000) return;
    lastPass = Date.now();
    await named('runs', () => runsPass(ctx));
    // A session that waited is named when its wait ends, and the item is held for it (ORC-1021).
    await named('wakes', () => wakePass(ctx));
    // Work an agent let go and a proposal it filed settle by the rules of what may wait on a person, within minutes.
    if (Date.now() - lastAsks >= ASKS_EVERY_MS) {
      lastAsks = Date.now();
      const asks = await named('asks', () => settleAsks(ctx));
      if (Object.values(asks).some((v) => v.acted || v.told)) log.info('asks.settled', { asks: settledText(asks) });
    }
    // What the database itself spent on each statement, read from its own counters (VAN-3107).
    if (Date.now() - lastOwn >= DB_OWN_MS) {
      lastOwn = Date.now();
      await named('db own', () => readDbOwn(ctx.db, ctx.load.ledger)).catch((err: unknown) => log.warn('load.db_own.failed', { error: err as Error }));
    }
    // The log's month pieces are made before they are needed, an hour at a time (VAN-3122).
    if (Date.now() - lastMonths < MONTHS_EVERY_MS) return;
    lastMonths = Date.now();
    const made = await named('months', () => makeMonths(ctx.db, [new Date().toISOString(), new Date(Date.now() + MONTHS_AHEAD_DAYS * 86_400_000).toISOString()]));
    if (made) log.info('events.months', { made });
  };

  /** Jobs whose lease this worker still keeps: claimed and not yet recorded. */
  const leased = new Set<string>();
  /** The kind of each job this worker runs, by id, so a lost lease is counted by kind. */
  const kinds = new Map<string, string>();

  const dayPass = async (ctx: AppContext, orgId: string, day: string): Promise<number> => {
    const found = await duePass(ctx, orgId, await lastDuePass(ctx.db, orgId, day), day);
    await fileAsks(ctx, orgId, day);
    // A running plan whose end day passed closes (VAN-3211).
    await endPlans(ctx, orgId, day);
    return found;
  };

  const runKind = (job: JobRow, jlog: JobLog): Promise<unknown> => {
    if (job.kind === 'render') return runRender(ctx, job, jlog);
    if (job.kind === 'gc') return runGc(ctx, job.org_id, jlog);
    if (job.kind === 'purge') return runPurge(ctx, job.org_id, jlog);
    if (job.kind === 'ingest') return runIngestJob(ctx, job, jlog);
    if (job.kind === 'mirror-once') return finishCopy(ctx, job.payload, jlog);
    if (job.kind === 'overlay') return runOverlay(ctx, job, jlog);
    if (job.kind === 'redraw') return runRedraw(ctx, job, jlog);
    if (job.kind === 'pictures') return runPictures(ctx, job, jlog);
    if (job.kind === 'release-redraw') return runReleaseRedraw(ctx, job, jlog);
    if (job.kind === 'publication-run') return runPublicationJob(ctx, job, jlog);
    if (job.kind === 'review') return runReview(ctx, job, jlog);
    if (job.kind === 'kind-rework') return reworkKind(ctx, job.org_id, String(job.payload['kind']));
    if (job.kind === 'drop-files') return dropFiles(ctx, job, jlog);
    // Revising from comments is gone (VAN-5068): a revise job still queued ends with nothing done.
    if (job.kind === 'revise') return Promise.resolve(jlog.add('info', 'revise is retired; dropped'));
    if (job.kind === 'generate') return runGenerate(ctx, job, jlog);
    // The day's pass: what came due is told, and each checkpoint round that is open asks its people (VAN-3161).
    if (job.kind === 'due-notices') return dayPass(ctx, job.org_id, String(job.payload['day']));
    if (job.kind === 'insights') return runDetectors(ctx, job.org_id, job.payload['by'] === 'net' ? 'net' : 'event');
    if (job.kind === 'broker') return deliverOutbox(ctx, job.org_id);
    if (job.kind === 'catalog') return pushCatalog(ctx, job.org_id);
    // What waits on a person in other systems, kept (VAN-5013): one person's read, or the net over every kept person.
    if (job.kind === 'catalog-read') return readWaits(ctx, job.org_id, String(job.payload['user']), readCause(job.payload['cause']));
    if (job.kind === 'catalog-net') return waitsNet(ctx, job.org_id);
    // A run in the catalog that items wait on (ORC-1019): one run's read, or the net over every run not yet ended.
    if (job.kind === 'catalog-run') return readRun(ctx, job.org_id, String(job.payload['run']), runCause(job.payload['cause']));
    if (job.kind === 'catalog-runs') return runsNet(ctx, job.org_id);
    // The organization's forecast, kept so no request computes it (VAN-3030).
    if (job.kind === 'forecast') return keepForecast(ctx.db, job.org_id);
    // The version the catalog offers of each switch that is on; an admin hears once of one that serves nobody (ORC-0067).
    if (job.kind === 'tool-switches') return switchNet(ctx, job.org_id).then(() => undefined);
    if (job.kind === 'secret-sweep') return sweepDrops(ctx, job.org_id).then(() => undefined);
    // The steps that look at this hub, looked at again (VAN-3188): after a save, or as the clock's net.
    if (job.kind === 'step-look') return stepPass(ctx, job.org_id, job.payload['when'] === 'net' ? 'net' : 'saved');
    if (job.kind === 'index') return runIndex(ctx, job.org_id);
    // The scheduled pass checks the day's round; one a person asked for checks everything.
    if (job.kind === 'index-reconcile') return reconcileIndex(ctx, job.org_id, typeof job.payload['who'] === 'string' ? 'whole' : 'round');
    // A routine's schedule fires its one routine for its minute; any other pass reads the item events since the bookmark (VAN-3054).
    if (job.kind === 'routines') return typeof job.payload['routine'] === 'string' ? fireScheduled(ctx, job.payload['routine'], String(job.payload['minute'])) : fireRoutines(ctx, job.org_id);
    // Installed jobs (ORC-0062): a pass over the item events, one install's check (a burst, a quiet journal day, or a schedule's minute), and sending what fired.
    if (job.kind === 'job-pass') return jobPass(ctx, job.org_id);
    // Orders (VAN-5049): a pass over the item events carries each open order they touch, one nudge of a quiet run ran out, or one look at an item a run let go of.
    if (job.kind === 'order-pass') {
      const order = job.payload['order'];
      if (typeof order !== 'string') return orderPass(ctx, job.org_id);
      return typeof job.payload['look'] === 'string' ? lookAgain(ctx, job.org_id, order) : nudgeRanOut(ctx, job.org_id, order, String(job.payload['goal']));
    }
    // A cap that names what ends it lifts once that ends (VAN-3173).
    if (job.kind === 'steering-lift') return liftEnded(ctx, job.org_id);
    if (job.kind === 'job-stale') return stalePass(ctx, job.org_id);
    if (job.kind === 'job-released') return releasedPass(ctx, job.org_id);
    if (job.kind === 'job-intake') return intakePass(ctx, job.org_id);
    if (job.kind === 'job-showcase') return showcasePass(ctx, job.org_id);
    if (job.kind === 'job-check') return typeof job.payload['schedule'] === 'string' ? installDue(ctx, job.org_id, String(job.payload['install']), job.payload['schedule']) : check(ctx, job.payload, job.org_id);
    if (job.kind === 'job-send') return sendFires(ctx, job.org_id);
    // A workspace made, or changed to a kind of space, takes the jobs installed into every workspace of its kind (VAN-3112).
    if (job.kind === 'job-rules') return applyRules(ctx, job.org_id, String(job.payload['workspace']));
    // What the runtime says of one person's grant, kept on the person (VAN-3114).
    if (job.kind === 'job-ends') return endsPass(ctx, job.org_id);
    if (job.kind === 'job-after') return releaseWaiting(ctx, job.org_id);
    if (job.kind === 'job-templates') return followTemplates(ctx, job.org_id);
    if (job.kind === 'job-grant') return askGrant(ctx, job.org_id, String(job.payload['user']));
    if (job.kind === 'load-census') return runCensus(ctx);
    if (job.kind === 'bundle-notices') return runBundleNotices(ctx, job);
    // A new space keeps its lists, and starts with its Now and Next plans (VAN-3211).
    if (job.kind === 'space-lists') return listsFor(ctx, String(job.payload['workspace'])).then(async (made) => [...made, ...(await startingPlans(ctx, String(job.payload['workspace'])))]);
    if (job.kind === 'rekey') return rekeySpace(ctx, String(job.payload['workspace']));
    if (job.kind === 'exception-end') return endException(ctx, job.org_id, Number(job.payload['number']), String(job.payload['ends']));
    return Promise.reject(new Error(`unknown job kind ${String(job.kind)}`));
  };

  /** One job as a root span of its own, so every line it logs, start to end, carries its trace; and one piece of work in the load ledger (VAN-3107). */
  const runJob = async (job: JobRow): Promise<void> => {
    const jlog = new JobLog();
    // When it was taken, for its wait; how long it ran, on the monotonic clock to the fraction of a millisecond.
    const started = Date.now();
    const began = performance.now();
    const took = (): number => performance.now() - began;
    leased.add(job.id);
    kinds.set(job.id, job.kind);
    const sourceId = job.payload['sourceId'];
    const work = ctx.load.job(job.kind, job.org_id, (job.kind === 'ingest' || job.kind === 'mirror-once') && typeof sourceId === 'string' ? `connector:${sourceId}` : 'hub');
    let failed = false;
    await within(work, () => ctx.tracer.startActiveSpan(`job.${job.kind}`, { root: true, attributes: { task: job.kind, 'job.id': job.id, 'job.attempt': job.attempts } }, async (span) => {
      log.info('job.start', { jobId: job.id, kind: job.kind, attempt: job.attempts, max: job.max_attempts });
      try {
        const outcome = await runKind(job, jlog);
        // From here the job is being recorded, not run: a renewal that finds it gone is this finish, never a lost lease.
        leased.delete(job.id);
        if (!(await finish(ctx.db, job, jlog.lines))) {
          log.warn('job.lease.lost', { jobId: job.id, kind: job.kind, note: 'finished after another worker took it back' });
          ctx.load.lease('lost', job.kind);
        }
        ctx.metrics.jobs.add(1, { task: job.kind, outcome: 'done' });
        span.setStatus({ code: SpanStatusCode.OK });
        log.info('job.end', { jobId: job.id, kind: job.kind, state: 'done', ms: Math.round(took()), outcome });
      } catch (err) {
        const message = (err as Error).message;
        span.recordException(err as Error);
        span.setStatus({ code: SpanStatusCode.ERROR, message });
        jlog.add('error', message);
        failed = true;
        ctx.metrics.jobs.add(1, { task: job.kind, outcome: 'failed' });
        leased.delete(job.id);
        try {
          const state = await fail(ctx.db, job, message, jlog.lines);
          if (state === 'running') {
            log.warn('job.lease.lost', { jobId: job.id, kind: job.kind, note: 'failed after another worker took it back' });
            ctx.load.lease('lost', job.kind);
          }
          log.error('job.end', { jobId: job.id, kind: job.kind, state, ms: Math.round(took()), error: err as Error });
        } catch (recordErr) {
          // The database is gone too; the lease lapses and a worker takes the job back.
          log.error('job.end', { jobId: job.id, kind: job.kind, state: 'unrecorded', ms: Math.round(took()), error: err as Error, recordError: recordErr as Error });
        }
      } finally {
        span.end();
        leased.delete(job.id);
        kinds.delete(job.id);
        ctx.load.endJob(work, { kind: job.kind, ms: took(), waitMs: Math.max(0, started - Math.max(job.run_at.getTime(), job.created_at.getTime())), failed, retry: job.attempts > 1 });
      }
    }));
  };

  /** Claims one job, and notes how long the claim took (VAN-4002). */
  const take = async (): Promise<JobRow | undefined> => {
    const began = performance.now();
    const job = await named('claim', () => claim(ctx.db, id, takes));
    ctx.metrics.jobClaim.record((performance.now() - began) / 1000, { found: !!job, lane: lane.name });
    return job;
  };

  const tick = async (): Promise<boolean> => {
    const job = await take();
    if (!job) return false;
    await runJob(job);
    return true;
  };

  const drain = async (): Promise<number> => {
    let n = 0;
    while (await tick()) n++;
    log.debug('worker.drain', { ran: n });
    return n;
  };

  const scheduleMaintenance = async (): Promise<void> => {
    const orgs = await ctx.db.query<{ id: string }>('select id from orgs');
    for (const org of orgs) {
      const pending = await ctx.db.query<{ n: string }>("select count(*)::text as n from jobs where org_id = $1 and kind in ('gc', 'purge') and state in ('queued', 'running')", [org.id]);
      if (Number(pending[0]?.n ?? '0') > 0) {
        log.debug('worker.maintenance.pending', { orgId: org.id });
        continue;
      }
      const runAt = new Date(Date.now() + MAINTENANCE_HOURS * 3_600_000);
      await enqueue(ctx.db, { orgId: org.id, kind: 'gc', payload: {}, runAt });
      await enqueue(ctx.db, { orgId: org.id, kind: 'purge', payload: {}, runAt });
      log.info('worker.maintenance.scheduled', { orgId: org.id, runAt: runAt.toISOString() });
    }
  };

  /** Jobs this worker is running now, by id. */
  const inFlight = new Map<string, Promise<void>>();
  const leaseMs = ctx.config.JOB_LEASE_SECONDS * 1000;
  let lastReclaim = 0;

  const housekeep = async (): Promise<void> => {
    const ids = [...leased];
    if (ids.length) {
      const renewed = await renewLeases(ctx.db, id, ids);
      // A job being recorded left the lease set before its finish ran, so only a job still running counts as lost.
      const lost = ids.filter((j) => !renewed.has(j) && leased.has(j));
      if (lost.length) log.warn('worker.lease.lost', { running: ids.length, lost });
      for (const j of lost) ctx.load.lease('lost', kinds.get(j) ?? 'unknown');
    }
    if (Date.now() - lastReclaim < leaseMs / 4) return;
    lastReclaim = Date.now();
    for (const r of await reclaimExpired(ctx.db, ctx.config.JOB_LEASE_SECONDS)) {
      log.warn('worker.reclaimed', { jobId: r.id, kind: r.kind, state: r.state, from: r.locked_by });
      ctx.metrics.jobs.add(1, { task: r.kind, outcome: 'reclaimed' });
      ctx.load.lease('reclaimed', r.kind);
    }
  };

  const wakeUp = (): void => {
    // A wake that comes while the loop is busy is kept, so the loop goes round again instead of sleeping.
    woken = true;
    if (timer) clearTimeout(timer);
    wake?.();
  };

  /** Claims jobs until the slots are full or the queue is empty. */
  const fill = async (): Promise<void> => {
    while (running && inFlight.size < lane.slots) {
      const job = await take();
      if (!job) return;
      const p = runJob(job).finally(() => {
        inFlight.delete(job.id);
        wakeUp();
      });
      inFlight.set(job.id, p);
      log.debug('worker.slot', { jobId: job.id, kind: job.kind, running: inFlight.size, slots: lane.slots });
    }
  };

  const loop = async (): Promise<void> => {
    while (running) {
      try {
        await named('schedule', () => scheduler.tick());
        await passRuns();
        await named('leases', housekeep);
        await fill();
      } catch (err) {
        log.error('worker.loop.error', { error: err as Error });
      }
      if (!running) break;
      // Sleep until a job is queued, a slot frees, or the poll interval passes; renew leases at least every quarter lease.
      if (!woken) {
        await new Promise<void>((resolve) => {
          wake = resolve;
          timer = setTimeout(resolve, Math.min(ctx.config.WORKER_POLL_SECONDS * 1000, leaseMs / 4));
        });
        wake = undefined;
      }
      woken = false;
    }
  };

  return {
    id,
    tick,
    drain,
    async start() {
      running = true;
      log.info('worker.start', { lane: lane.name, kinds: lane.kinds, slots: lane.slots, poll: ctx.config.WORKER_POLL_SECONDS, leaseSeconds: ctx.config.JOB_LEASE_SECONDS });
      unlisten = await ctx.db.listen(JOBS_CHANNEL, wakeUp);
      await named('start', async () => {
      await scheduleMaintenance();
      // A hub with no census from the last day counts itself now, so the Health room never waits for the night (VAN-3107).
      if (!(await ctx.db.query('select 1 from load_census where day >= current_date - 1 limit 1')).length) await queueCensus(ctx, `start:${new Date().toISOString().slice(0, 10)}`);
      // A new drawing redraws in the background what an older one drew, so no save pays for its new cache keys.
      await keepRelease(ctx.db);
      log.info('worker.release.redraw', { release: RENDERER, started: await startReleaseRedraw(ctx) });
      });
      // This release's shipped kinds reach every kind built on them; then spaces lacking a list get it, and items at a check proof now makes are judged, and items under way with nobody on them go back (VAN-3133, VAN-3135, VAN-3136). A worker of the release before would skip some.
      void named('release pass', async () => {
        // What is in flight takes this release's rule first, so the kinds it empties relay nothing (VAN-3201).
        await settleInFlight(ctx);
        log.info('worker.shipped-kinds', { changed: await relayShipped(ctx.db, log) });
        log.info('worker.space-lists', { made: await backfillLists(ctx) });
        await judgeChecks(ctx);
        // An item an older release left under way, or not started with work landed, with nobody on it, moves now (VAN-3136, VAN-3164).
        await reworkUnheld(ctx);
      }).catch((err: unknown) => log.warn('worker.release-pass.failed', { error: err as Error }));
      busy = loop();
      folding = setInterval(fold, FOLD_MS);
      building = setInterval(build, FOLD_MS);
      copying = setInterval(copy, COPY_MS);
      scoring = setInterval(score, SCORE_MS);
      score();
    },
    async stop() {
      running = false;
      clearInterval(folding);
      clearInterval(building);
      clearInterval(copying);
      clearInterval(scoring);
      await Promise.all([folded, built, copied, scored]);
      wakeUp();
      await busy;
      const pending = [...inFlight.values()];
      if (pending.length) {
        log.info('worker.stop.waiting', { running: pending.length, graceSeconds: ctx.config.SHUTDOWN_GRACE_SECONDS });
        let graceTimer: ReturnType<typeof setTimeout> | undefined;
        const grace = new Promise<void>((resolve) => {
          graceTimer = setTimeout(resolve, ctx.config.SHUTDOWN_GRACE_SECONDS * 1000);
        });
        await Promise.race([Promise.allSettled(pending), grace]);
        clearTimeout(graceTimer);
        const left = [...inFlight.keys()];
        if (left.length) log.warn('worker.stop.released', { jobs: left, released: await named('stop', () => releaseJobs(ctx.db, id, left)) });
      }
      await unlisten?.();
      log.info('worker.stop', {});
    },
  };
}
