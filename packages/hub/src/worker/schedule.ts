/**
 * The cron matcher: once per minute, one worker asks which publications,
 * workspace reviews, and pool connectors are due and enqueues them, with the
 * daily due pass that tells people about their items (VAN-6001), the
 * nightly net of the detectors (VAN-3032), and
 * the net under the broker's outbox every few minutes (VAN-6002), the net
 * under the organization's tool switches each minute (ORC-0067), and the
 * nightly pass over the search index (VAN-3084); the
 * shared runner pool, outside the hub, runs the connectors. The worker
 * that takes a minute schedules it (createScheduler), and the job table's
 * schedule key makes a second enqueue a no-op, so one due minute is one
 * job however many pods are running. A minute is queued in one
 * transaction, which wakes the workers once when it commits.
 */
import type { AppContext } from '../context.ts';
import { placeUnplaced } from '../tracking/spend-place.ts';
import { dueDropOrgs } from '../tracking/step-secret.ts';
import { cronMatches, cronProblem, minuteKey, parseCron } from './cron.ts';
import { HELD_ORGS, queueHeld } from '../events/held-store.ts';
import { enqueue } from './jobs.ts';
import { blockedReason, scheduledPublications } from '../publishing/repo.ts';
import { scheduledConnectors } from '../sources/repo.ts';
import { dueAt, queueConnectorRun, runRefusal } from '../sources/runs.ts';
import { restsOnEvents } from '../sources/mirror-heard.ts';
import { dayOf } from '../day.ts';
import { waitingOutboxes } from '../events/outbox.ts';
import { dueRoutines } from '../tracking/routine-fire.ts';
import { timeOrgs, workTimesKey } from '../tracking/work-time.ts';
import { dueRules, pruneRuns, ruleOrgs } from '../tracking/rule-pass.ts';
import { rulesKey } from '../tracking/rules.ts';
import { dueInstalls } from '../jobs/fire.ts';
import { waitingFires } from '../jobs/runner.ts';
import { endsOrgs } from '../jobs/ends.ts';
import { shipOrgs } from '../tracking/ship-waits.ts';
import { waitingOrgs as afterOrgs } from '../jobs/after.ts';
import { queueReconcile } from '../indexing/reconcile.ts';
import { keptOrgs } from '../catalog/waits.ts';
import { waitingOrgs } from '../catalog/runs.ts';
import { hubPolicy } from '../hub-settings.ts';
import { unnamedOrgs } from '../catalog/agent-names.ts';
import { queueQuiet } from '../service-desk/quiet-queue.ts';
import { stepNet } from '../tracking/step-wake.ts';
import { goOrgs } from '../tracking/go-check.ts';
import { askWholePush } from '../catalog/push.ts';
import { gatewayOrgs } from '../money/gateway-spend.ts';
import { moveOrgs } from '../toolshed/moves.ts';
import { uncountedOrgs } from '../sprout/own-words.ts';
import { MORNING_ORGS, morningDay } from '../sprout/plan-morning.ts';
import { orgsToLook } from '../graph/again.ts';
import { monthlyOrgs } from '../service-desk/numbers/monthly.ts';
import { HOMES, noProving, provingHomes } from '../proving/org.ts';

/** When the numbers of a service desk go out: on the first of each month, as the day begins. */
const MONTHLY_CRON = parseCron('0 8 1 * *');
/** How often the net under the broker's outbox runs. */
const NET_CRON = parseCron('*/5 * * * *');
/** When the load census counts what the hub holds (VAN-3107): once a day, at a quiet hour. */
const CENSUS_CRON = parseCron('20 3 * * *');
/** When the web pages that lines quote are read again (VAN-3221): once a day, at a quiet hour. */
const REASONS_CRON = parseCron('40 3 * * *');
/** When the catalog push builds everything again (VAN-3021): each hour, for what changes with the clock alone, such as a day of Sprout's use that is whole (ORC-0071 point 12), a claim that lapsed, or what a space holds. */
const WHOLE_CRON = parseCron('5 * * * *');

export interface ScheduleOutcome {
  readonly minute: string;
  readonly publications: number;
  readonly reviews: number;
  readonly connectors: number;
  /** Organizations whose due pass was enqueued this minute. */
  readonly notices: number;
  /** Due jobs another worker had already enqueued for this minute. */
  readonly duplicates: number;
  readonly invalid: number;
}

/** The organizations whose service desk holds a ticket the look may move, or a person whose mail comes to a desk by itself (an empty desk rests), those with a routine an item event starts, those with a plan whose day is here, and those with mail that waits on the catalog: one statement, since a hub at rest asks it all day. */
const NET_ORGS = `select org_id, 'desk' as net from (select d.org_id from desk_people d where exists (select 1 from items i where i.workspace_id = d.workspace_id and (i.class <> 'done' or i.updated_at > now() - interval '2 days')) union select org_id from desk_mail_own) desks union all select distinct org_id, 'routines' from routines where ended_at is null and not paused and trigger ->> 'on' <> 'schedule' union all ${MORNING_ORGS} union all ${HELD_ORGS}`;

/** Enqueues everything due in the minute containing `at`. Safe to call more than once per minute. */
export async function scheduleDue(ctx: AppContext, at: Date): Promise<ScheduleOutcome> {
  const minute = minuteKey(at);
  const log = ctx.log.child({ task: 'schedule', minute });
  log.debug('schedule.start', {});
  let publications = 0, reviews = 0, connectors = 0, notices = 0, duplicates = 0, invalid = 0;
  const rule = new Map<string, boolean>();
  const approval = async (orgId: string): Promise<boolean> => rule.get(orgId) ?? rule.set(orgId, (await hubPolicy(ctx, orgId)).PUBLICATION_APPROVAL).get(orgId)!;
  for (const p of await scheduledPublications(ctx.db)) {
    if (blockedReason(p, await approval(p.org_id))) continue;
    const cron = p.trigger.kind === 'schedule' ? p.trigger.cron : '';
    const problem = cronProblem(cron);
    if (problem) {
      invalid++;
      log.warn('schedule.publication.invalid', { publicationId: p.id, problem });
      continue;
    }
    if (!cronMatches(cron, at)) continue;
    const id = await enqueue(ctx.db, { orgId: p.org_id, kind: 'publication-run', payload: { publicationId: p.id, trigger: 'schedule' }, scheduleKey: `publication:${p.id}:${minute}` });
    if (id) publications++;
    else duplicates++;
    log.info('schedule.publication', { publicationId: p.id, jobId: id ?? null, duplicate: !id });
  }
  if (cronMatches(parseCron(ctx.config.REVIEW_CRON), at)) {
    // The nightly net runs the detectors for each organization (VAN-3032) and reports what no event raised.
    for (const o of await ctx.db.query<{ id: string }>(HOMES)) {
      if (await enqueue(ctx.db, { orgId: o.id, kind: 'insights', payload: { by: 'net' }, scheduleKey: `insights-net:${o.id}:${dayOf(at)}` })) notices++;
    }
    const workspaces = await ctx.db.query<{ id: string; org_id: string }>(`select id, org_id from workspaces where disabled_at is null and ${noProving('org_id')}`);
    for (const w of workspaces) {
      const id = await enqueue(ctx.db, { orgId: w.org_id, kind: 'review', payload: { workspaceId: w.id }, scheduleKey: `review:${w.id}:${minute}` });
      if (id) reviews++;
      else duplicates++;
    }
    log.info('schedule.reviews', { workspaces: workspaces.length, enqueued: reviews });
  }
  // The net under the search index (VAN-3084), in every minute its cron names, per organization.
  if (ctx.config.INDEX_TARGET && cronMatches(parseCron(ctx.config.INDEX_RECONCILE_CRON), at)) {
    for (const o of await ctx.db.query<{ id: string }>(HOMES)) {
      if (await queueReconcile(ctx, o.id, { minute })) notices++;
    }
  }
  if (cronMatches(parseCron(ctx.config.DUE_NOTICE_CRON), at)) {
    const day = dayOf(at);
    for (const o of await ctx.db.query<{ id: string }>(HOMES)) {
      // A second worker's enqueue of the same day is a no-op, and is not counted.
      if (await enqueue(ctx.db, { orgId: o.id, kind: 'due-notices', payload: { day }, scheduleKey: `due-notices:${o.id}:${day}` })) notices++;
      // Which spaces have a voice of their own is a line of everybody's cards, and joining a space changes it: a count of everyone each day catches what no save tells.
      await enqueue(ctx.db, { orgId: o.id, kind: 'own-words', payload: {}, scheduleKey: `own-words:${o.id}:${day}` });
    }
  }
  // The numbers of a service desk, for who asked for them each month (VAN-5108).
  if (cronMatches(MONTHLY_CRON, at)) for (const orgId of await monthlyOrgs(ctx.db)) await enqueue(ctx.db, { orgId, kind: 'desk-monthly', payload: { day: dayOf(at) }, scheduleKey: `desk-monthly:${orgId}:${dayOf(at)}` });
  // The net under the broker's outbox (VAN-6002): a delivery for any organization whose events wait, should its queued one be gone.
  if (ctx.config.BROKER && cronMatches(NET_CRON, at)) for (const orgId of await waitingOutboxes(ctx.db, at)) await enqueue(ctx.db, { orgId, kind: 'broker', payload: {}, dedupeKey: `broker:${orgId}` });
  // The net under the catalog's event (VAN-5013): what waits on each kept person, read again where no event or act read it lately.
  if (ctx.config.CATALOG_ASK && cronMatches(NET_CRON, at)) for (const orgId of await keptOrgs(ctx.db)) await enqueue(ctx.db, { orgId, kind: 'catalog-net', payload: {}, dedupeKey: `catalog-net:${orgId}` });
  if (ctx.config.CATALOG_ASK && cronMatches(NET_CRON, at)) for (const orgId of await waitingOrgs(ctx.db)) await enqueue(ctx.db, { orgId, kind: 'catalog-runs', payload: {}, dedupeKey: `catalog-runs:${orgId}` });
  // The net under a wait on a release or a pipeline: a read of each repository one names, and an end for one nothing can read.
  if (cronMatches(NET_CRON, at)) for (const orgId of await shipOrgs(ctx.db)) await enqueue(ctx.db, { orgId, kind: 'ship-waits', payload: {}, dedupeKey: `ship-waits:${orgId}` });
  // What the AI gateway counted that no agent reported, kept beside what they did (VAN-3081).
  if (cronMatches(NET_CRON, at)) for (const orgId of await gatewayOrgs(ctx)) await enqueue(ctx.db, { orgId, kind: 'gateway-read', payload: {}, dedupeKey: `gateway-read:${orgId}` });
  // How long agents worked on what was finished since the last look (VAN-3124).
  if (cronMatches(NET_CRON, at)) for (const orgId of await timeOrgs(ctx)) await enqueue(ctx.db, { orgId, kind: 'work-times', payload: {}, dedupeKey: workTimesKey(orgId) });
  // How long a new person's own words are (VAN-2038), and everybody's on a hub that never counted them.
  if (cronMatches(NET_CRON, at)) for (const orgId of await uncountedOrgs(ctx.db)) await enqueue(ctx.db, { orgId, kind: 'own-words', payload: {}, dedupeKey: `own-words:org:${orgId}` });
  // Whose tools moved with a change of team in the directory (VAN-5048).
  if (cronMatches(NET_CRON, at)) for (const orgId of await moveOrgs(ctx)) await enqueue(ctx.db, { orgId, kind: 'tool-moves', payload: {}, dedupeKey: `tool-moves:${orgId}` });
  // An agent that signed in with no name takes its template's, once the runtime or the catalog says whose identity it is.
  if (cronMatches(NET_CRON, at)) for (const orgId of await unnamedOrgs(ctx.db)) await enqueue(ctx.db, { orgId, kind: 'agent-names', payload: {}, dedupeKey: `agent-names:${orgId}` });
  // A typed secret whose time has ended is taken away within the minute (VAN-2044).
  if (ctx.drop) for (const orgId of await dueDropOrgs(ctx.db, at)) await enqueue(ctx.db, { orgId, kind: 'secret-sweep', payload: {}, dedupeKey: `secret-sweep:${orgId}` });
  // The net under the check: all started work is worked out again, so a start nothing took up is tried again.
  if (cronMatches(NET_CRON, at)) for (const orgId of await goOrgs(ctx.db)) await enqueue(ctx.db, { orgId, kind: 'go-pass', payload: { net: true }, dedupeKey: `go-net:${orgId}` });
  // What a run's spend was for is worked out as it reports; a run nothing placed yet, such as one from before the hub did, is placed here.
  if (cronMatches(NET_CRON, at)) await placeUnplaced(ctx.db);
  // A proving space nobody uses any more, or whose item closed, is wiped.
  if (cronMatches(NET_CRON, at)) for (const home of await provingHomes(ctx.db)) await enqueue(ctx.db, { orgId: home, kind: 'proving-sweep', payload: {}, dedupeKey: `proving-sweep:${home}` });
  // The net under a step's check (VAN-3188): each step that looks at this hub is looked at again, for the change nothing told of.
  if (cronMatches(NET_CRON, at)) await stepNet(ctx.db);
  // A routine on a schedule fires once in its minute (VAN-3054); the net every few minutes reads any item events a pass missed.
  for (const r of await dueRoutines(ctx.db, at)) await enqueue(ctx.db, { orgId: r.orgId, kind: 'routines', payload: { routine: r.id, minute }, scheduleKey: `routine:${r.id}:${minute}` });
  // With it, a ticket whose customer stayed quiet past its desk's last wait is closed, and one who wrote since has it open again (VAN-3223).
  if (cronMatches(NET_CRON, at)) {
    for (const o of await ctx.db.query<{ org_id: string; net: 'desk' | 'routines' | 'morning' | 'held' }>(NET_ORGS, [morningDay(at)])) {
      if (o.net === 'desk') await queueQuiet(ctx.db, o.org_id);
      // A plan that starts by itself takes its next step on its morning, every few minutes until it runs (VAN-3211).
      else if (o.net === 'morning') await enqueue(ctx.db, { orgId: o.org_id, kind: 'plan-morning', payload: {}, dedupeKey: `plan-morning:${o.org_id}` });
      // Mail that waits on the catalog is tried again (VAN-3163 point 2).
      else if (o.net === 'held') await queueHeld(ctx.db, o.org_id);
      else await enqueue(ctx.db, { orgId: o.org_id, kind: 'routines', payload: {}, dedupeKey: `routines:${o.org_id}` });
    }
  }
  // A kind's rule on a time runs once in its minute (VAN-3176); the net reads any item events a pass missed.
  for (const r of await dueRules(ctx.db, at)) await enqueue(ctx.db, { orgId: r.orgId, kind: 'rules', payload: { kind: r.kind, rule: r.rule, minute }, scheduleKey: `rule:${r.kind}:${r.rule}:${minute}` });
  if (cronMatches(NET_CRON, at)) for (const orgId of await ruleOrgs(ctx.db)) await enqueue(ctx.db, { orgId, kind: 'rules', payload: {}, dedupeKey: rulesKey(orgId) });
  if (cronMatches(WHOLE_CRON, at)) await pruneRuns(ctx.db);
  // An install on a schedule checks once in its minute, and fires only when something changed since its last run (ORC-4007); the net every few minutes sends any fire whose delivery is gone.
  for (const i of await dueInstalls(ctx.db, at)) await enqueue(ctx.db, { orgId: i.orgId, kind: 'job-check', payload: { install: i.id, schedule: minute }, scheduleKey: `job:${i.id}:${minute}` });
  if (cronMatches(REASONS_CRON, at)) for (const orgId of await orgsToLook(ctx)) await enqueue(ctx.db, { orgId, kind: 'reasons-again', payload: {}, dedupeKey: `reasons-again:${orgId}` });
  if (cronMatches(CENSUS_CRON, at)) await queueCensus(ctx, `day:${dayOf(at)}`);
  // A change marks what it moves of the push; what changes with the clock alone is built again each hour, and a push sends only what moved.
  if (ctx.config.CATALOG_PUSH && cronMatches(WHOLE_CRON, at)) await askWholePush(ctx.db);
  if (ctx.config.JOB_RUNNER && cronMatches(NET_CRON, at)) for (const orgId of await waitingFires(ctx, at)) await enqueue(ctx.db, { orgId, kind: 'job-send', payload: {}, dedupeKey: `job-send:${orgId}` });
  // A job's run tells its person as it ends (VAN-6006): while a sent run is untold, its conversation is read for its end; and while a triage agent is on, what its ended runs left is seen to.
  if (ctx.config.JOB_RUNNER && cronMatches(NET_CRON, at)) for (const orgId of await endsOrgs(ctx.db)) await enqueue(ctx.db, { orgId, kind: 'job-ends', payload: {}, dedupeKey: `job-ends:${orgId}` });
  // A job waiting on another's run starts once that run ends, or never came (VAN-3217); each install follows its template when the runtime tells of it.
  if (cronMatches(NET_CRON, at)) for (const orgId of await afterOrgs(ctx.db)) await enqueue(ctx.db, { orgId, kind: 'job-after', payload: {}, dedupeKey: `job-after:${orgId}` });
  for (const s of await scheduledConnectors(ctx.db)) {
    if (!dueAt(s, at)) continue;
    const refused = await runRefusal(s, ctx);
    if (refused) {
      log.debug('schedule.connector.skipped', { connectorId: s.id, reason: refused });
      continue;
    }
    // A mirror that reads on its tracker's events is read by its net, every NET_MINUTES, not by its interval.
    if (await restsOnEvents(ctx.db, s.id, at.getTime())) {
      log.debug('schedule.connector.skipped', { connectorId: s.id, reason: 'reads on events; the net is not due' });
      continue;
    }
    const queued = await queueConnectorRun(ctx, s, { trigger: 'schedule', who: 'schedule', scheduleKey: `connector:${s.id}:${minute}` });
    if (queued?.queued) connectors++;
    else duplicates++;
  }
  const outcome = { minute, publications, reviews, connectors, notices, duplicates, invalid };
  if (publications || reviews || connectors || notices || duplicates || invalid) log.info('schedule.end', outcome);
  else log.debug('schedule.end', outcome);
  return outcome;
}

/** The most minutes a worker that starts schedules for the time every worker was down, such as a release that replaced them all. */
export const RESTART_CATCH_UP = 30;

/**
 * Tracks which minutes this worker has handled and runs the matcher for
 * every minute since the last tick, up to a small cap, so a worker busy
 * with a long job catches up instead of skipping a schedule. A worker
 * that starts reads the last minute any worker scheduled, so a minute no
 * worker was up for (a briefing's time during a release) still runs, a
 * few minutes late. One worker takes each minute, so a minute costs the
 * others one statement.
 */
export function createScheduler(ctx: AppContext, maxCatchUp = 5, restartCatchUp = RESTART_CATCH_UP): { tick(now?: Date): Promise<ScheduleOutcome[]> } {
  let last: string | undefined;
  let cap = maxCatchUp;
  return {
    async tick(now = new Date()) {
      const out: ScheduleOutcome[] = [];
      const current = minuteKey(now);
      if (last === current) return out;
      if (!last) {
        const kept = (await ctx.db.query<{ minute: string }>('select minute from schedule_clock where id = 1'))[0]?.minute;
        if (kept && kept < current) [last, cap] = [kept, restartCatchUp];
      }
      const minutes: Date[] = [];
      if (last) {
        const from = new Date(`${last}:00.000Z`).getTime() + 60_000;
        for (let t = from; t <= now.getTime() && minutes.length < cap; t += 60_000) minutes.push(new Date(t));
        if (minutes.length === cap && minutes[minutes.length - 1]!.getTime() < now.getTime() - 60_000) ctx.log.warn('schedule.catchup.capped', { from: last, to: current, cap });
      } else minutes.push(now);
      if (minutes.length === 0 || minuteKey(minutes[minutes.length - 1]!) !== current) minutes.push(now);
      for (const m of minutes) {
        const done = await ctx.db.transaction(async (tx) => {
          // One worker takes each minute: the clock moves to it only from before it, and a worker that waited on the row finds it taken.
          const mine = await tx.query('insert into schedule_clock (id, minute) values (1, $1) on conflict (id) do update set minute = excluded.minute where schedule_clock.minute < excluded.minute returning minute', [minuteKey(m)]);
          return mine.length ? scheduleDue({ ...ctx, db: tx }, m) : undefined;
        });
        if (done) out.push(done);
      }
      last = current;
      cap = maxCatchUp;
      return out;
    },
  };
}

/** Queues the load census once per key (a day, or a minute an admin asked in); it counts the whole hub, so it is the first organization's job. */
export async function queueCensus(ctx: AppContext, key: string): Promise<string | undefined> {
  const org = (await ctx.db.query<{ id: string }>(`${HOMES} order by id limit 1`))[0];
  if (!org) return undefined;
  return enqueue(ctx.db, { orgId: org.id, kind: 'load-census', payload: {}, scheduleKey: `load-census:${key}` });
}
