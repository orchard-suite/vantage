/**
 * The worker loop: claim jobs up to the concurrency limit, run each inside
 * a span, record the outcome. It rests until it is told a job is due, or
 * until the next one it knows of is (VAN-3123 point 7): the minute's
 * schedule, a queued job's time, a lease that lapses, and a slow safety
 * pass, so a notice that never came costs a minute, never a stuck queue.
 * Renews the lease on what it runs, takes back jobs whose worker died, and
 * on stop waits a grace period, then hands back what is still running.
 * Schedules the daily gc and purge jobs for every organization, and starts
 * a new drawing's redraw (release-redraw.ts). While any run beats or any
 * claim stands it ends the claims of runs gone quiet and claims past their
 * end every few seconds (VAN-3080). The passes that follow the hub's
 * changes run beside it (follow.ts).
 */
import { lookAgain as lookAgainAtReasons } from '../graph/again.ts';
import { endPlans } from '../tracking/plan-run.ts';
import { returnShelved, SHELF_MS } from '../tracking/shelf.ts';
import { sweepDrops } from '../tracking/step-secret.ts';
import { switchNet } from '../live/switches.ts';
import { nameAgents } from '../catalog/agent-names.ts';
import { runBundleNotices } from '../bundles/notify.ts';
import { applyRules } from '../jobs/rules.ts';
import { fireRoutines, fireScheduled } from '../tracking/routine-fire.ts';
import { rulePass, runScheduled } from '../tracking/rule-pass.ts';
import { check, jobPass, scheduleDue as installDue } from '../jobs/fire.ts';
import { bringOwn } from '../service-desk/mail-bring.ts';
import { fileAnswered } from '../events/held-mail.ts';
import { sendMonthly } from '../service-desk/numbers/monthly.ts';
import { deskQuiet } from '../service-desk/quiet.ts';
import { followUp } from '../tracking/follow-job.ts';
import { targetNotice } from '../tracking/target-notices.ts';
import { queueTargets } from '../tracking/target-queue.ts';
import { runNotice } from '../tracking/run-notices.ts';
import { goNet, goPass, lookAgain, nudgeRanOut, startFailed } from '../tracking/go-check.ts';
import { liftEnded } from '../steering/lift.ts';
import { stalePass } from '../jobs/stale.ts';
import { planLook } from '../jobs/plan-look.ts';
import type { PlanLookJob } from '../jobs/plan-queue.ts';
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
import { claim, enqueue, fail, finish, JobLog, JOBS_CHANNEL, nextDue, reclaimExpired, releaseJobs, renewLeases, type JobRow } from './jobs.ts';
import { runRender } from './render.ts';
import { dropFiles, runGc, runPurge } from './gc.ts';
import { runIngestJob } from './ingest-run.ts';
import { runFold } from '../sources/mirror-fold.ts';
import { finishCopy } from '../sources/mirror-once.ts';
import { runOverlay } from './overlay.ts';
import { runPictures } from './pictures.ts';
import { runRedraw, runReleaseRedraw, startReleaseRedraw } from './release-redraw.ts';
import { runPublicationJob } from './publication-run.ts';
import { runReview } from './review.ts';
import { runGenerate } from '../revise/generate.ts';
import { createScheduler, queueCensus } from './schedule.ts';
import { randomId } from '../crypto.ts';
import { readGatewaySpend } from '../money/gateway-spend.ts';
import { readMoves } from '../toolshed/moves.ts';
import { RENDERER } from '../render/renderer.ts';
import { endException } from '../standards/exception-write.ts';
import { duePass, lastDuePass } from '../tracking/notify-items.ts';
import { fileAsks } from '../tracking/checkpoint-ask.ts';
import { PASS_SECONDS, runsLive, runsPass } from '../tracking/liveness.ts';
import { wakePass } from '../tracking/wake.ts';
import { answerPass, startAnswered } from '../tracking/answer-go.ts';
import { deliverOutbox } from '../events/outbox.ts';
import { pushCatalog } from '../catalog/push.ts';
import { readCause, readWaits, waitsNet } from '../catalog/waits.ts';
import { readRun, runCause, runsNet } from '../catalog/runs.ts';
import { runWorkTimes } from '../tracking/work-time.ts';
import { planMornings } from '../sprout/plan-morning.ts';
import { shipsNet } from '../tracking/ship-waits.ts';
import { keepSites } from '../sites/linked.ts';
import { namesPass } from '../identity/names-pass.ts';
import { readSaved } from '../sites/saved.ts';
import { runIndex } from '../indexing/feed.ts';
import { continueHeld, reconcileIndex } from '../indexing/reconcile.ts';
import { adminDesks } from '../admin-desk/desk.ts';
import { backfillLists, listsFor } from '../tracking/projects.ts';
import { rekeySpace } from '../tracking/rekey.ts';
import { relayShipped } from '../tracking/register.ts';
import { convertWhole } from '../tracking/kind-convert.ts';
import { judgeChecks } from '../tracking/check-judge.ts';
import { reworkKind, reworkUnheld } from '../tracking/rework-passes.ts';
import { settleInFlight } from '../tracking/in-flight.ts';
import { stepPass } from '../tracking/step-wake.ts';
import { keepRelease } from '../friction/releases.ts';
import { makeMonths } from '../tracking/store.ts';
import { WORK_CHANNEL, type Moved } from '../db/tell.ts';
import { followers } from './follow.ts';
import { Pass, realClock, type Clock } from './rest.ts';
import { shippedCovered } from '../guide/coverage.ts';
import { seePages } from '../guide/seen.ts';
import { shippedGuide } from '../guide/shipped.ts';
import { HOMES, isProving } from '../proving/org.ts';
import { sweepSpaces } from '../proving/open.ts';
import { mailNote } from '../tracking/note-mail.ts';
import { sweepFile } from '../events/file-sweep.ts';
import { runPageLinks } from '../documents/page-links.ts';
import { countOwnWords } from '../sprout/own-words.ts';

/** How often a worker makes the log's coming month pieces, and how far ahead (VAN-3122). */
const MONTHS_EVERY_MS = 3_600_000;
const MONTHS_AHEAD_DAYS = 62;
/** The most the job loop rests: a job a write queued that no notice named waits no longer. */
const JOBS_SAFETY_MS = 60_000;
/** The least wait for a job the claim just missed: another worker's claim holds it. */
const MISSED_MS = 100;
/** The kinds that send the hub's own work out of it, which a proving space never does. */
const LEAVES_HUB: ReadonlySet<string> = new Set(['broker', 'catalog', 'index', 'index-reconcile', 'publication-run']);

/** The least time from a claim that found nothing to the next a write wakes: a trigger's job is due a few seconds after its write. */
const WROTE_GAP_MS = 1_000;

export interface Worker {
  readonly id: string;
  /** Runs one job if there is one; returns whether it did. */
  tick(): Promise<boolean>;
  /** Drains the queue one job at a time; for tests and benchmarks. */
  drain(): Promise<number>;
  start(): Promise<void>;
  stop(): Promise<void>;
  /** Waits for what runs now: a test that moves the worker's clock by hand waits on it. */
  idle(): Promise<void>;
}

export interface WorkerOptions {
  /** The worker's clock; a test moves it by hand. */
  readonly clock?: Clock;
}

const MAINTENANCE_HOURS = 24;

export function createWorker(ctx: AppContext, opts: WorkerOptions = {}): Worker {
  const clock = opts.clock ?? realClock;
  const id = `worker-${randomId(6)}`;
  // The lane this worker serves, its kinds and its slots (VAN-4002).
  const lanes = lanesOf(ctx.config);
  const lane = laneOf(lanes, ctx.config.WORKER_LANE);
  const takes = takesOf(lanes, lane);
  const log = ctx.log.child({ worker: id, lane: lane.name });
  let running = false;
  const unlisten: (() => Promise<void>)[] = [];
  // Each pass of the worker's own is a named piece of work in the load ledger, so none of its time is counted under no name (VAN-3107).
  const named = <T>(name: string, fn: () => Promise<T>): Promise<T> => ctx.load.loop(name, fn);
  const scheduler = createScheduler(ctx);
  // Lost runs and lapsed claims: every worker runs the pass while any can come, and each claim is read again under its lock.
  let runsAt: number | undefined = -Infinity;
  let lastPass = -Infinity;
  let lastMonths = -Infinity;
  let lastOwn = -Infinity;
  let lastShelf = -Infinity;
  const PASS_MS = PASS_SECONDS * 1000;
  /** What the feed or a run moved can start what the runs pass ends: it runs within its interval. */
  const runsMoved = (): void => {
    runsAt = Math.min(runsAt ?? Infinity, lastPass + PASS_MS);
    jobs.soon(runsAt);
  };
  const follow = followers(ctx, clock, log, named, runsMoved);
  /** The clock's own work of the job loop; answers when it is next due. */
  const passRuns = async (): Promise<number> => {
    if (runsAt !== undefined && clock.now() >= runsAt) {
      lastPass = clock.now();
      await named('runs', () => runsPass(ctx));
      // A session that waited is named when its wait ends, and the item is held for it (ORC-1021).
      await named('wakes', () => wakePass(ctx));
      // An answer whose session is gone starts a new one (tracking/answer-go.ts).
      const left = await named('runs', () => runsLive(ctx.db));
      if (left.answers) await named('answers', () => answerPass(ctx));
      runsAt = left.live ? lastPass + PASS_MS : undefined;
    }
    // What the database itself spent on each statement, read from its own counters (VAN-3107).
    if (clock.now() - lastOwn >= DB_OWN_MS) {
      lastOwn = clock.now();
      await named('db own', () => readDbOwn(ctx.db, ctx.load.ledger)).catch((err: unknown) => log.warn('load.db_own.failed', { error: err as Error }));
    }
    // The log's month pieces are made before they are needed, an hour at a time (VAN-3122).
    if (clock.now() - lastMonths >= MONTHS_EVERY_MS) {
      lastMonths = clock.now();
      const at = clock.now();
      const made = await named('months', () => makeMonths(ctx.db, [new Date(at).toISOString(), new Date(at + MONTHS_AHEAD_DAYS * 86_400_000).toISOString()]));
      if (made) log.info('events.months', { made });
    }
    // Work set aside comes back when its day comes or its item ends (VAN-3180).
    if (clock.now() - lastShelf >= SHELF_MS) {
      lastShelf = clock.now();
      await named('shelf', () => returnShelved(ctx)).catch((err: unknown) => log.warn('shelf.failed', { error: err as Error }));
    }
    return Math.min(runsAt ?? Infinity, lastOwn + DB_OWN_MS, lastMonths + MONTHS_EVERY_MS, lastShelf + SHELF_MS);
  };

  /** Jobs whose lease this worker still keeps: claimed and not yet recorded. */
  const leased = new Set<string>();
  /** The kind of each job this worker runs, by id, so a lost lease is counted by kind. */
  const kinds = new Map<string, string>();

  const dayPass = async (ctx: AppContext, orgId: string, day: string): Promise<number> => {
    const found = await duePass(ctx, orgId, await lastDuePass(ctx.db, orgId, day), day);
    await fileAsks(ctx, orgId, day);
    // A running plan with a cadence ends on its end day (VAN-3211).
    await endPlans(ctx, orgId, day);
    // Every open request's next target moment has its job, whatever a missed write or a lost job left out (VAN-3155).
    await queueTargets(ctx.db, orgId);
    return found;
  };

  const runKind = (job: JobRow, jlog: JobLog): Promise<unknown> => {
    if (isProving(job.org_id) && LEAVES_HUB.has(job.kind)) return Promise.resolve(jlog.add('info', 'a proving space reaches no outside system; dropped'));
    if (job.kind === 'proving-sweep') return sweepSpaces(ctx, job.org_id);
    if (job.kind === 'render') return runRender(ctx, job, jlog);
    if (job.kind === 'gc') return runGc(ctx, job.org_id, jlog);
    if (job.kind === 'purge') return runPurge(ctx, job.org_id, jlog);
    if (job.kind === 'ingest') return runIngestJob(ctx, job, jlog);
    if (job.kind === 'mirror-once') return finishCopy(ctx, job.payload, jlog);
    if (job.kind === 'mirror-fold') return runFold(ctx, job.payload, jlog);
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
    if (job.kind === 'work-times') return runWorkTimes(ctx, job.org_id);
    if (job.kind === 'ship-waits') return shipsNet(ctx, job.org_id);
    // The organization's forecast, kept so no request computes it (VAN-3030).
    if (job.kind === 'forecast') return keepForecast(ctx.db, job.org_id);
    // The version the runtime runs of each switch that is on; an admin hears once of one that serves nobody (ORC-0067).
    if (job.kind === 'tool-switches') return switchNet(ctx, job.org_id).then(() => undefined);
    if (job.kind === 'gateway-read') return readGatewaySpend(ctx, job.org_id);
    if (job.kind === 'tool-moves') return readMoves(ctx, job.org_id);
    // An agent that signed in with no name takes its template's.
    if (job.kind === 'agent-names') return nameAgents(ctx, job.org_id).then(() => undefined);
    // A file an app sent with a request, read for secrets before the item has it (VANW-1435).
    if (job.kind === 'file-sweep') return sweepFile(ctx, job, jlog);
    // A note for the team on its way by mail to someone outside its request (VAN-3155 point 10).
    if (job.kind === 'note-mail') return mailNote(ctx, job, jlog);
    if (job.kind === 'secret-sweep') return sweepDrops(ctx, job.org_id).then(() => undefined);
    // The steps that look at this hub, looked at again (VAN-3188): after a save, or as the clock's net.
    if (job.kind === 'step-look') return stepPass(ctx, job.org_id, job.payload['when'] === 'net' ? 'net' : 'saved');
    // The icons of sites a save linked to, or one batch of the links saved before the hub kept them (VANW-7790).
    if (job.kind === 'site-icons') return job.payload['saved'] ? readSaved(ctx, job.org_id, job.payload['saved']) : keepSites(ctx, job.payload['sites'] as string[]);
    // How long each person's own words to their agents are, after they changed them (VAN-2038).
    if (job.kind === 'own-words') return countOwnWords(ctx, job.org_id, job.payload);
    // Where a space's links to page files lead, after one of its pages moved.
    if (job.kind === 'page-links') return runPageLinks(ctx, job.org_id, job.payload);
    // The saved text, read again for a glossary's new terms and a new person's name (VANW-267).
    if (job.kind === 'link-names') return namesPass(ctx, job.org_id, job.payload);
    // What lines rest on outside the hub, and what they named before the hub had it (VAN-3221).
    if (job.kind === 'reasons-again') return lookAgainAtReasons(ctx, job.org_id);
    if (job.kind === 'index') return runIndex(ctx, job.org_id);
    // The scheduled pass checks the day's round; one a person asked for checks everything. A job that carries where a pass's check stands goes on with it.
    if (job.kind === 'index-reconcile') return job.payload['held'] ? continueHeld(ctx, job.org_id, job.payload['held']) : reconcileIndex(ctx, job.org_id, typeof job.payload['who'] === 'string' ? 'whole' : 'round');
    // A routine's schedule fires its one routine for its minute; any other pass reads the item events since the bookmark (VAN-3054).
    if (job.kind === 'routines') return typeof job.payload['routine'] === 'string' ? fireScheduled(ctx, job.payload['routine'], String(job.payload['minute'])) : fireRoutines(ctx, job.org_id);
    // A kind's rules (VAN-3176): one on a time runs for its minute; any other pass reads the item events since the bookmark.
    if (job.kind === 'rules') return typeof job.payload['rule'] === 'string' ? runScheduled(ctx, job.org_id, String(job.payload['kind']), job.payload['rule'], String(job.payload['minute'])) : rulePass(ctx, job.org_id);
    // Installed jobs (ORC-0062): a pass over the item events, one install's check (a burst, a quiet journal day, or a schedule's minute), and sending what fired.
    if (job.kind === 'job-pass') return jobPass(ctx, job.org_id);
    // Started work (VAN-5041): a pass over the item events carries each group of started work they touch, one nudge of a quiet run ran out, one look at an item a run let go of, a start whose conversation failed, an item an answer starts, or the net that works out all started work.
    if (job.kind === 'go-pass') {
      if (typeof job.payload['failed'] === 'string') return startFailed(ctx, job.org_id, job.payload['failed']);
      if (job.payload['net'] === true) return goNet(ctx, job.org_id);
      if (typeof job.payload['answered'] === 'string') return startAnswered(ctx, job.org_id, job.payload['answered']);
      if (typeof job.payload['look'] === 'string') return lookAgain(ctx, job.org_id, job.payload['look']);
      if (typeof job.payload['goal'] === 'string') return nudgeRanOut(ctx, job.org_id, job.payload['goal']);
      return goPass(ctx, job.org_id).then(() => undefined);
    }
    // What a started run asks its person, told where they are (ORC-0069 point 9).
    // A request's target runs low or has passed, or every open request's next moment is set again (VAN-3155 point 16).
    if (job.kind === 'target-notice') return targetNotice(ctx, job.org_id, job.payload);
    // Whoever asked has had their days to answer, or every open request's next follow-up is set again (VAN-3163 point 5).
    if (job.kind === 'follow-up') return followUp(ctx, job.org_id, job.payload);
    if (job.kind === 'desk-quiet') return Promise.all([deskQuiet(ctx, job.org_id), bringOwn(ctx, job.org_id)]);
    // Mail held for its space: what the catalog did not answer for, and what a team member tied (VAN-3163 point 2).
    if (job.kind === 'held-mail') return fileAnswered(ctx, job.org_id);
    if (job.kind === 'desk-monthly') return sendMonthly(ctx, job.org_id, String(job.payload['day']));
    if (job.kind === 'run-notice') return runNotice(ctx, job.org_id, job.payload);
    // A cap that names what ends it lifts once that ends (VAN-3173).
    if (job.kind === 'steering-lift') return liftEnded(ctx, job.org_id);
    if (job.kind === 'job-stale') return stalePass(ctx, job.org_id);
    // The planner's look at one plan (VAN-3211): a draft that gained work, or a running plan that stopped moving.
    if (job.kind === 'job-plan') return planLook(ctx, job.org_id, job.payload as unknown as PlanLookJob);
    // A plan that starts by itself, on its morning (VAN-3211).
    if (job.kind === 'plan-morning') return planMornings(ctx, job.org_id).then(() => undefined);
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
    if (job.kind === 'space-lists') return listsFor(ctx, String(job.payload['workspace']));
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
    const orgs = await ctx.db.query<{ id: string }>(HOMES);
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
  /** When a running job's lease next lapses, as the last look at the queue read it. */
  let lapsesAt = -Infinity;
  /** When the leases this worker keeps are next renewed. */
  let renewAt = -Infinity;
  /** When a claim last found nothing. */
  let emptyAt = -Infinity;

  const housekeep = async (): Promise<number> => {
    const ids = [...leased];
    const renew = ids.length > 0 && clock.now() >= renewAt;
    if (renew) {
      renewAt = clock.now() + leaseMs / 4;
      const renewed = await renewLeases(ctx.db, id, ids);
      // A job being recorded left the lease set before its finish ran, so only a job still running counts as lost.
      const lost = ids.filter((j) => !renewed.has(j) && leased.has(j));
      if (lost.length) log.warn('worker.lease.lost', { running: ids.length, lost });
      for (const j of lost) ctx.load.lease('lost', kinds.get(j) ?? 'unknown');
    }
    // A worker that runs jobs takes back lapsed ones as it renews its own; one at rest, when the first lapses.
    if (renew || clock.now() >= lapsesAt) {
      lapsesAt = Infinity;
      for (const r of await reclaimExpired(ctx.db, ctx.config.JOB_LEASE_SECONDS)) {
        log.warn('worker.reclaimed', { jobId: r.id, kind: r.kind, state: r.state, from: r.locked_by });
        ctx.metrics.jobs.add(1, { task: r.kind, outcome: 'reclaimed' });
        ctx.load.lease('reclaimed', r.kind);
      }
    }
    return leased.size ? renewAt : Infinity;
  };

  /** Claims jobs until the slots are full or the queue is empty; answers when the next job is due, when the queue was empty. */
  const fill = async (): Promise<number> => {
    while (running && inFlight.size < lane.slots) {
      const job = await take();
      if (!job) {
        emptyAt = clock.now();
        const due = await named('claim', () => nextDue(ctx.db, takes, ctx.config.JOB_LEASE_SECONDS));
        const at = clock.now();
        lapsesAt = due.lapsesIn === undefined ? Infinity : at + Math.max(0, due.lapsesIn);
        return Math.min(due.queuedIn === undefined ? Infinity : at + Math.max(MISSED_MS, due.queuedIn), lapsesAt);
      }
      const p = runJob(job).finally(() => {
        inFlight.delete(job.id);
        jobs.wake();
      });
      inFlight.set(job.id, p);
      log.debug('worker.slot', { jobId: job.id, kind: job.kind, running: inFlight.size, slots: lane.slots });
    }
    return Infinity;
  };

  // The job loop: the minute's schedule, the runs pass, the leases, then claims; it rests until the first of them is due again.
  const jobs: Pass = new Pass({
    clock,
    gapMs: 0,
    safetyMs: JOBS_SAFETY_MS,
    failed: (err) => log.error('worker.loop.error', { error: err as Error }),
    run: async () => {
      await named('schedule', () => scheduler.tick(new Date(clock.now())));
      const runs = await passRuns();
      const leases = await named('leases', housekeep);
      const queued = await fill();
      const minute = (Math.floor(clock.now() / 60_000) + 1) * 60_000;
      return Math.min(minute, runs, leases, queued);
    },
  });

  /** A notice on the work channel: a write may have queued a job, a run moved, or a pass's sources did. */
  const heard = (payload: string): void => {
    const moved = payload as Moved;
    if (moved === 'jobs') jobs.soon(Math.max(clock.now(), emptyAt + WROTE_GAP_MS));
    else if (moved === 'runs') runsMoved();
    else follow.heard(moved);
  };
  /** A subscription came back after a drop: every pass reads what it missed. */
  const again = (): void => {
    jobs.wake();
    runsMoved();
    follow.all();
  };

  return {
    id,
    tick,
    drain,
    async start() {
      running = true;
      log.info('worker.start', { lane: lane.name, kinds: lane.kinds, slots: lane.slots, leaseSeconds: ctx.config.JOB_LEASE_SECONDS });
      unlisten.push(await ctx.db.listen(JOBS_CHANNEL, () => jobs.wake(), again), await ctx.db.listen(WORK_CHANNEL, heard, again));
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
        // A kind an older release let draw its whole lifecycle names only what it changes, so the bases below reach it (VAN-3179 point 3).
        log.info('worker.kind-changes', { written: await convertWhole(ctx) });
        log.info('worker.shipped-kinds', { changed: await relayShipped(ctx.db, log) });
        log.info('worker.space-lists', { made: await backfillLists(ctx) });
        // Vantage's own desk is there before the first person reports anything to it (VAN-3225).
        await adminDesks(ctx);
        await judgeChecks(ctx);
        // The guide this release ships: which of its features changed since each page was last right (VAN-5098).
        for (const org of await ctx.db.query<{ id: string }>(HOMES)) await seePages(ctx.db, org.id, shippedGuide(), new Map(shippedCovered().map((f) => [f.id, f])));
        // An item an older release left under way, or not started with work landed, with nobody on it, moves now (VAN-3136, VAN-3164).
        await reworkUnheld(ctx);
      }).catch((err: unknown) => log.warn('worker.release-pass.failed', { error: err as Error }));
      jobs.start();
      follow.start();
    },
    idle: async () => void (await Promise.all([jobs.idle(), follow.idle(), ...inFlight.values()])),
    async stop() {
      running = false;
      await Promise.all([jobs.stop(), follow.stop()]);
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
      await Promise.all(unlisten.map((un) => un()));
      log.info('worker.stop', {});
    },
  };
}
