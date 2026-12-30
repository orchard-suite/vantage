/**
 * A job's run tells its person when it ends (VAN-6006). The hub counts
 * every run from the conversation it runs as (meter.ts). Every few
 * minutes, while an organization has a sent run not yet told, this pass
 * reads those runs' states, and for each that ended
 * stores at most one `job` notice each, as `tell` says: to the person a
 * personal job serves, or to every admin of the workspace for a workspace
 * job (VAN-5040 point 8). A personal job's run also hands its summary to
 * its person's journal job (JNL-5003), and a run of a job Vantage ships
 * may be sampled for review (VAN-3216). What a run on shipped work left
 * open goes to a builder (hand-back.ts), and a request a triage run left
 * unsorted goes to a new run or back to people (triage.ts). A run never
 * seen ended is let go untold after a day.
 */
import { releaseWaiting } from './after.ts';
import { recheckInstall } from './fire.ts';
import { afterRuns } from './triage.ts';
import type { AppContext } from '../context.ts';
import type { Db } from '../db/db.ts';
import { notifyPerson } from '../notify/notify.ts';
import { channelName } from '../db/db.ts';
import { PERSON_CHANNEL_PREFIX } from '../tracking/store.ts';
import { deliveredWords, deliveryHref } from '../desk/delivery.ts';
import { clockOf } from '../day.ts';
import { handBack } from './hand-back.ts';
import { jobRuns, runEnd, runSummary } from './meter.ts';
import { sampleForReview } from './review.ts';
import { runHref } from '../floor/words.ts';
import { queueShowcasePass } from './showcase-queue.ts';
import type { JobTrigger } from './install.ts';
import { journalRun } from './journal-run.ts';

/** How long a sent run waits to be seen ended before it is let go untold. */
export const TELL_WITHIN_HOURS = 24;
/** How many open runs one pass reads. */
const PASS_RUNS = 200;

interface OpenRun {
  readonly run: string;
  readonly template: string;
  readonly mode: 'workspace' | 'personal';
  readonly person: string | null;
  /** The fire's key, which names what fired it; a fire with no key of its own has none. */
  readonly key: string | null;
  readonly trigger: JobTrigger;
  readonly fence: string | null;
  readonly at: Date;
  readonly report: string | null;
  readonly workspace_id: string;
  readonly slug: string;
  readonly space: string;
  readonly owner: string | null;
}

/** The organizations with a sent run not yet told, or a triage agent on, whose requests are never left behind: what the scheduler's net looks at. */
export async function endsOrgs(db: Db): Promise<string[]> {
  return (await db.query<{ org_id: string }>("select org_id from job_fires where sent_at is not null and told_at is null union select org_id from job_installs where removed_at is null and on_by is not null and trigger ->> 'on' = 'triage'")).map((r) => r.org_id);
}

export interface Told {
  readonly told: number;
  readonly dropped: number;
  readonly open: number;
}

/** One pass: tells of the runs that ended, then sees to what ended runs left with a triage agent. */
export async function endsPass(ctx: AppContext, orgId: string, now = new Date()): Promise<Told> {
  const told = await tellEnded(ctx, orgId, now);
  const agents = await ctx.db.query<{ id: string; workspace_id: string }>("select distinct on (workspace_id) id, workspace_id from job_installs where org_id = $1 and removed_at is null and on_by is not null and trigger ->> 'on' = 'triage' order by workspace_id, id", [orgId]);
  for (const a of agents) if (await afterRuns(ctx.db, orgId, a.workspace_id, 'triage')) await recheckInstall(ctx.db, orgId, a.id);
  return told;
}

/** Tells each of an organization's sent runs that ended, once, and lets go of those past a day. */
async function tellEnded(ctx: AppContext, orgId: string, now: Date): Promise<Told> {
  const log = ctx.log.child({ task: 'jobs.ends', orgId });
  const open = await ctx.db.query<OpenRun>(
    `select f.run, f.key, i.template, i.mode, i.trigger, i.fence, f.person, f.at, f.report, w.id as workspace_id, w.slug, w.name as space, w.owner_user_id as owner
       from job_fires f join job_installs i on i.id = f.install_id join workspaces w on w.id = i.workspace_id
      where f.org_id = $1 and f.sent_at is not null and f.told_at is null order by f.at limit $2`,
    [orgId, PASS_RUNS],
  );
  if (!open.length) return { told: 0, dropped: 0, open: 0 };
  const runs = await jobRuns(ctx, orgId, now);
  const byRun = new Map(runs.rows.filter((r) => r.run).map((r) => [r.run!, r]));
  const oldest = now.getTime() - TELL_WITHIN_HOURS * 3_600_000;
  let told = 0;
  let dropped = 0;
  let freed = false;
  for (const r of open) {
    const seen = byRun.get(r.run);
    const end = runEnd(seen?.state ?? '');
    if (!end) {
      if (new Date(r.at).getTime() >= oldest) continue;
      await ctx.db.query('update job_fires set told_at = $3 where org_id = $1 and run = $2', [orgId, r.run, now]);
      log.info('jobs.ends.dropped', { run: r.run, state: seen?.state ?? null });
      dropped++;
      continue;
    }
    // A run withdrawn before it started, such as one a newer fire of its job replaced, did nothing to tell of.
    if (end !== 'withdrawn') {
      const made = await deliveredWords(ctx.db, orgId, r.mode === 'personal' ? r.person : null, r.run, r.report !== null);
      await tell(ctx, orgId, r, end, made);
      // What a run delivered is shown in its person's journal, never written into it (VAN-5071).
      if (!made) await journalRun(ctx, orgId, r, await runSummary(ctx.db, r.run), seen?.ended ?? null);
      await sampleForReview(ctx, orgId, r.run, now);
      // What a run on shipped work left open goes to a builder (VAN-3131).
      if (r.trigger.on === 'released') await handBack(ctx, orgId, r.run);
    }
    await ctx.db.query('update job_fires set told_at = $3 where org_id = $1 and run = $2', [orgId, r.run, now]);
    told++;
    freed ||= r.key?.startsWith('showcase:') ?? false;
  }
  // An ended run on finished work frees its install: the next item owed a page fires now, verdict or not.
  if (freed) await queueShowcasePass(ctx.db, orgId, now);
  // A job waiting on one of these runs starts now (VAN-3217).
  if (told || dropped) await releaseWaiting(ctx, orgId, now);
  log.info('jobs.ends', { open: open.length, told, dropped });
  return { told, dropped, open: open.length - told - dropped };
}

/** Whom a run tells: a personal job's person, or each admin of a workspace job's workspace, its owner and the Platform admins. */
async function toldOf(db: Db, orgId: string, r: OpenRun): Promise<string[]> {
  if (r.mode === 'personal') return r.person ? [r.person] : [];
  const admins = await db.query<{ id: string }>("select id from users where org_id = $1 and disabled_at is null and (system_role = 'platform' or id = $2) order by id", [orgId, r.owner]);
  return admins.map((a) => a.id);
}

/**
 * Stores the run's one `job` notice for each person the job serves, in the
 * hub and never by email (VAN-5040): a run that made something opens its
 * delivery on the Desk, a run that failed says so, and a run that finished
 * with nothing made tells nobody. A showcase is no delivery (VAN-3143), so
 * a run that made only that tells nobody. A job with nobody to tell tells nobody.
 * An open hub hears it at once.
 */
async function tell(ctx: AppContext, orgId: string, r: OpenRun, end: 'done' | 'failed', made: string | undefined): Promise<void> {
  const people = await toldOf(ctx.db, orgId, r);
  if (!people.length) {
    ctx.log.info('jobs.ends.nobody', { run: r.run, mode: r.mode });
    return;
  }
  if (!made && end === 'done') {
    ctx.log.info('jobs.ends.nothing', { run: r.run, template: r.template });
    return;
  }
  const base = ctx.config.PUBLIC_URL;
  // What it made waits on the Desk with its undo; anything else, the run's own page says.
  const link = `${base}${made ? deliveryHref(r.run) : runHref(r.run)}`;
  const started = clockOf(r.at);
  const job = r.mode === 'workspace' ? `${r.template} in ${r.space}` : r.template;
  const title = end === 'done' ? `${job} finished its run` : `${job} ended its run with work left`;
  const body = `${end === 'done' ? `Its run from ${started} is done.` : `Its run from ${started} did not finish everything.`} ${made ? `It made ${made}; it waits in your Inbox with its undo.` : 'Open it to see what it did.'}`;
  for (const userId of people) {
    const told = await notifyPerson(ctx, { orgId, workspaceId: r.workspace_id, userId, kind: 'job', title, body, link, once: `job:${r.run}` });
    if (told.row) await ctx.db.notify(channelName(PERSON_CHANNEL_PREFIX, userId), '{"delivered":true}');
  }
}
