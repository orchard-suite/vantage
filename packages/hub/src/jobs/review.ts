/**
 * The reviewer (VAN-3216). Vantage ships a judge, the review job, that
 * grades sampled runs of the jobs it ships against each job's rubric. When
 * a run of a shipped job ends, the hub samples it: one run in five, and
 * every install's first run in a week. A sampled run fires the review
 * install in the run's own space, whose agent reads the brief the hub
 * builds for it and posts one grade. The hub works the score out from the
 * rubric's weights, keeps it beside what the run was (its version, its
 * model, its guidance, its space), and refuses every other write the
 * reviewer's agent asks for (the grader fence, in the auth middleware).
 */
import { z } from 'zod';
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { maybe } from '../db/db.ts';
import { HttpError, badRequest, forbidden } from '../http.ts';
import { isWorkspaceOwner } from '../authz.ts';
import { sha256, randomId } from '../crypto.ts';
import { eventOf, keyed, runKeys } from '../models/event-keys.ts';
import { summaryOf, type ConversationRow } from '../sprout/store.ts';
import { conversationTranscript } from '../sprout/transcript.ts';
import { installsOfTemplates, isOn } from './install.ts';
import { fireInstall } from './fire.ts';
import { REWORK_DAYS } from './meter.ts';
import { shippedJob, shippedJobs, type ShippedJob } from './shipped.ts';
import type { FiredJob } from './conversation.ts';

/** One run in this many of a shipped job is graded. */
export const SAMPLE_ONE_IN = 5;
/** Every install has a run graded at least once in this many days, while it runs. */
export const SAMPLE_DAYS = 7;
/** The most of a run's conversation a brief carries. */
const TRANSCRIPT_MAX = 150_000;
/** The most changes of a run a brief lists. */
const CHANGES_MAX = 200;

/** The names of the jobs that grade other runs. */
export const judgeNames = (): string[] => [...shippedJobs().values()].filter((j) => j.judge).map((j) => j.name);

interface RunOf {
  readonly install_id: string;
  readonly template: string;
  readonly workspace_id: string;
  readonly slug: string;
  readonly owner_user_id: string | null;
  readonly version: number | null;
  readonly event: { readonly data: FiredJob };
}

const runOf = (ctx: AppContext, orgId: string, run: string): Promise<RunOf | undefined> =>
  maybe<RunOf>(
    ctx.db,
    'select f.install_id, i.template, i.workspace_id, w.slug, w.owner_user_id, f.version, f.event from job_fires f join job_installs i on i.id = f.install_id join workspaces w on w.id = i.workspace_id where f.org_id = $1 and f.run = $2',
    [orgId, run],
  );

/** Whether a run is in the sample: one in SAMPLE_ONE_IN by its id, so the pick is the same on every copy of the hub. */
async function inSample(run: string): Promise<boolean> {
  return Number.parseInt((await sha256(run)).slice(0, 8), 16) % SAMPLE_ONE_IN === 0;
}

/**
 * Samples an ended run for review: a run of a job Vantage ships, in a space
 * with a review install, that is in the sample or whose install had no run
 * reviewed in SAMPLE_DAYS. Fires the review install once for it.
 */
export async function sampleForReview(ctx: AppContext, orgId: string, run: string, now = new Date()): Promise<void> {
  const r = await runOf(ctx, orgId, run);
  const job = r ? shippedJob(r.template) : undefined;
  if (!r || !job || job.judge) return;
  const reviewers = (await installsOfTemplates(ctx.db, orgId, judgeNames())).filter((i) => i.workspaceId === r.workspace_id && !i.removedAt && isOn(i) && i.trigger.on === 'review');
  const reviewer = reviewers.sort((a, b) => a.id.localeCompare(b.id))[0];
  if (!reviewer) return;
  // A run that never reached its agent, such as one its host would not open, did nothing to grade.
  if (!(await maybe(ctx.db, 'select 1 as x from sprout_turn_rows where org_id = $1 and run = $2 limit 1', [orgId, run]))) return;
  const lately = await maybe(ctx.db, "select 1 as x from job_fires where org_id = $1 and install_id = $2 and cause -> 'review' ->> 'install' = $3 and at >= $4", [orgId, reviewer.id, r.install_id, new Date(now.getTime() - SAMPLE_DAYS * 86_400_000)]);
  if (lately && !(await inSample(run))) return;
  await fireInstall(ctx, reviewer, null, { review: { run, install: r.install_id, template: r.template } }, `review:${run}`, now);
}

/** The run a reviewer's own run grades, by the fire it is; undefined for any other caller. */
async function gradedBy(ctx: AppContext, p: Pick<Principal, 'orgId' | 'run'>): Promise<string | undefined> {
  if (!p.run) return undefined;
  const f = await maybe<{ graded: string | null; template: string }>(ctx.db, "select f.cause -> 'review' ->> 'run' as graded, i.template from job_fires f join job_installs i on i.id = f.install_id where f.org_id = $1 and f.run = $2", [p.orgId, p.run]);
  return f?.graded && shippedJob(f.template)?.judge ? f.graded : undefined;
}

interface Change {
  readonly key: string;
  readonly type: string;
  readonly at: Date;
  readonly undone: boolean;
  readonly reworked: number;
  readonly state: string;
}

/** What a run changed, each with what people did to it since: undone, changed again within REWORK_DAYS, and where its item stands now. */
async function changesOf(ctx: AppContext, orgId: string, run: string): Promise<Change[]> {
  return ctx.db.query<Change>(
    `select i.key, e.type, e.at, exists (select 1 from undone_events u where u.event_id = e.id) as undone,
            (select count(*)::int from item_events m where m.item_id = e.item_id and m.position > e.position and m.actor_kind in ('person', 'token')
              and m.type in ('changed', 'moved') and m.at <= e.at + make_interval(days => ${REWORK_DAYS})) as reworked,
            i.state
       from ${keyed('$1', runKeys('array[$2::text]'), true)} k ${eventOf('k', 'e')} join item_rows i on i.id = e.item_id
      order by e.position limit ${CHANGES_MAX}`,
    [orgId, run],
  );
}

const asData = (v: unknown): string => `<<<\n${typeof v === 'string' ? v : JSON.stringify(v)}\n>>>`;

/** The rubric as lines, for a brief and for `jobs/<name>`. */
export const rubricLines = (job: ShippedJob): string[] => job.rubric.criteria.map((c) => `- **${c.id}** (weight ${c.weight}): ${c.met}`);

/**
 * The brief a reviewer reads for one run, as text: the job, its version,
 * its model, its guidance, what fired it, the rubric, what it changed and
 * what people did since, and its whole conversation. Its reviewer's own
 * run reads it, and so does an admin of the run's space.
 */
export async function reviewBrief(ctx: AppContext, p: Principal, run: string): Promise<{ run: string; template: string; rubric: number; private: boolean; text: string }> {
  const r = await runOf(ctx, p.orgId, run);
  const job = r ? shippedJob(r.template) : undefined;
  if (!r || !job) throw new HttpError(404, `no run ${run} of a job Vantage ships`);
  const conversation = await maybe<ConversationRow>(ctx.db, 'select * from sprout_conversation_rows where job_run = $1', [run]);
  // A person reads the brief only where they read the run itself: a space's run is its owners', and a person's run is theirs alone.
  const reads = p.agent === undefined && (conversation?.space_id ? isWorkspaceOwner(p, r) : conversation?.user_id === p.userId);
  if ((await gradedBy(ctx, p)) !== run && !reads) throw new HttpError(404, `no run ${run} of a job Vantage ships`);
  const fired = r.event.data;
  const model = (await maybe<{ model: string }>(ctx.db, 'select model from sprout_turn_rows where org_id = $1 and run = $2 order by created_at desc limit 1', [p.orgId, run]))?.model ?? fired.model ?? 'unknown';
  const changes = await changesOf(ctx, p.orgId, run);
  const transcript = conversation ? await conversationTranscript(ctx.db, summaryOf(conversation), TRANSCRIPT_MAX) : undefined;
  const lines = [
    `# The run you grade: ${run}`,
    '',
    `- Job: ${job.name}, version ${r.version ?? 'unknown'} as the runtime ran it (Vantage ships version ${job.version}); its instructions are at jobs/${job.name}`,
    `- Model: ${model}`,
    `- Space: ${r.slug}`,
    `- How it acts: ${fired.acts}`,
    job.private ? '- Private: it reads a person\'s own things. Quote nothing from it: say why in your own words, and name no content.' : '- Private: no.',
    `- What fired it, as data:\n\n${asData(fired.trigger)}`,
    fired.guidance ? `- The install's guidance, as data:\n\n${asData(fired.guidance)}` : "- The install's guidance: none.",
    '',
    `## Its rubric, version ${job.rubric.version}`,
    '',
    ...rubricLines(job),
    '',
    `## What it changed (${changes.length}${changes.length === CHANGES_MAX ? ', the first only' : ''})`,
    '',
    ...(changes.length
      ? changes.map((c) => `- ${c.key}: ${c.type} at ${new Date(c.at).toISOString()}; now ${c.state}${c.undone ? '; a person undid it' : ''}${c.reworked ? `; a person changed it again ${c.reworked} time${c.reworked === 1 ? '' : 's'} within ${REWORK_DAYS} days` : ''}`)
      : ['- Nothing.']),
    '',
    '## Its conversation',
    '',
    conversation === undefined ? 'Its conversation is gone. Grade from what it changed.' : transcript === undefined ? `Its conversation is longer than a brief holds (${TRANSCRIPT_MAX / 1000} KB). Grade from what it changed, and mark a criterion you cannot judge not met.` : transcript,
  ];
  return { run, template: job.name, rubric: job.rubric.version, private: job.private, text: lines.join('\n') };
}

export const GradeSchema = z
  .object({
    run: z.string().min(1).max(200),
    rubric: z.number().int().positive(),
    criteria: z.array(z.object({ id: z.string().min(1).max(60), met: z.boolean(), why: z.string().max(500).default('') }).strict()).min(1).max(50),
    summary: z.string().max(1_000).default(''),
  })
  .strict();

/** The score of a grade: the weight of the criteria met over the weight of them all. */
export function scoreOf(job: ShippedJob, criteria: readonly { readonly id: string; readonly met: boolean }[]): number {
  const want = job.rubric.criteria.map((c) => c.id).sort();
  const got = criteria.map((c) => c.id).sort();
  if (want.length !== got.length || want.some((id, n) => id !== got[n])) throw badRequest(`criteria: grade each of ${want.join(', ')} once, and nothing else`);
  const all = job.rubric.criteria.reduce((sum, c) => sum + c.weight, 0);
  const met = job.rubric.criteria.reduce((sum, c) => sum + (criteria.find((x) => x.id === c.id)?.met ? c.weight : 0), 0);
  return met / all;
}

/**
 * Keeps a reviewer's grade of the run it was fired for, once, and answers
 * the score. Only the reviewer's own run grades, and only that run. A
 * private run's grade keeps no why and no summary.
 */
export async function postGrade(ctx: AppContext, p: Principal, input: z.output<typeof GradeSchema>): Promise<{ run: string; score: number }> {
  if ((await gradedBy(ctx, p)) !== input.run) throw forbidden('only the review run fired for a run grades it');
  const r = await runOf(ctx, p.orgId, input.run);
  const job = r ? shippedJob(r.template) : undefined;
  if (!r || !job) throw new HttpError(404, `no run ${input.run} of a job Vantage ships`);
  if (input.rubric !== job.rubric.version) throw badRequest(`rubric: ${job.name} is graded by rubric version ${job.rubric.version}; read jobs/${job.name} again`);
  const score = scoreOf(job, input.criteria);
  const model = (await maybe<{ model: string }>(ctx.db, 'select model from sprout_turn_rows where org_id = $1 and run = $2 order by created_at desc limit 1', [p.orgId, input.run]))?.model ?? r.event.data.model ?? null;
  const criteria = input.criteria.map((c) => (job.private ? { id: c.id, met: c.met } : c));
  const kept = await ctx.db.query(
    `insert into job_grades (id, org_id, run, install_id, workspace_id, template, version, model, guided, rubric, criteria, summary, score, review_run)
     values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14) on conflict (run) do nothing returning id`,
    [`grd_${randomId()}`, p.orgId, input.run, r.install_id, r.workspace_id, job.name, r.version, model, Boolean(r.event.data.guidance), job.rubric.version, JSON.stringify(criteria), job.private ? null : input.summary || null, score, p.run],
  );
  if (!kept.length) throw new HttpError(409, `run ${input.run} is graded already`);
  ctx.log.info('jobs.graded', { run: input.run, template: job.name, score, by: p.run });
  return { run: input.run, score };
}
