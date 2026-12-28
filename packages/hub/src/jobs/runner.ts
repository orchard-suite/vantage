/**
 * The agent runtime that runs installed jobs (ORC-0062): Graft, or any
 * runtime that holds the shared host's line. Every fired job runs as a
 * conversation on that line (ORC-0077 point 1, conversation.ts). A fire is
 * its own outbox: written in the transaction that decides it, started once
 * that commits, tried again with a longer wait while the line is down,
 * and kept with the reason when the runtime hosts no agent for its template. The runtime knows a fire by its
 * run id, so a fire started twice is one run.
 */
import { z } from 'zod';
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import type { Config } from '../config.ts';
import { enqueue } from '../worker/jobs.ts';
import { retryAfter } from '../events/outbox.ts';
import type { CloudEvent } from '../events/envelope.ts';
import { sharedLineLive, startJob, type FiredJob } from './conversation.ts';
import { jobTemplates } from './templates.ts';
import { agentTemplates } from '../templates/store.ts';

export const JobRunnerSchema = z
  .object({
    events: z.url().describe("The runtime's events port, where the hub opens live sessions and Sprout's seats, such as https://graft-events.example.com/v1/events"),
    token: z.string().min(1).describe('The secret that holds the bearer token the hub sends there: a store name, or env:<NAME>'),
    pages: z.url().transform((u) => u.replace(/\/$/, '')).optional().describe("The runtime's page origin, where a person's visit to the hub passes through the sign-in provider when the runtime holds no grant for them (VAN-3114)"),
    gate: z.url().transform((u) => u.replace(/\/$/, '')).optional().describe("The runtime's gate, where Sprout calls a live session's tools with the session's secret (ORC-0063), such as https://graft-gate.example.com. With none, the hub opens no live session, and Sprout holds the hub's tools alone"),
    reader: z.string().min(1).default('Graft').describe("The name of the runtime's own agent here, which reads an install back before each run"),
  })
  .strict();

export type JobRunner = z.output<typeof JobRunnerSchema>;

/** The runner setting, or undefined when the hub fires no job. */
export function jobRunner(config: Pick<Config, 'JOB_RUNNER'>): JobRunner | undefined {
  return config.JOB_RUNNER ? JobRunnerSchema.parse(JSON.parse(config.JOB_RUNNER)) : undefined;
}

/** How many fires one delivery sends at a time. */
export const SEND_BATCH = 50;

/** The key that keeps one delivery of an organization's fires queued at a time. */
export const sendKey = (orgId: string): string => `job-send:${orgId}`;

interface DueRow {
  readonly id: string;
  readonly run: string;
  readonly install_id: string;
  readonly person: string | null;
  readonly event: CloudEvent & { readonly data: FiredJob };
  readonly attempts: number;
}

export interface Sent {
  readonly sent: number;
  readonly refused: number;
  readonly failed: number;
  readonly next: Date | null;
}

/** Sends an organization's due fires to the runtime, and queues the next delivery for the earliest one that waits. A failure is kept on its fire; it never throws for one. */
export async function sendFires(ctx: AppContext, orgId: string, now = new Date()): Promise<Sent> {
  const runner = jobRunner(ctx.config);
  const log = ctx.log.child({ task: 'jobs.send', orgId });
  if (!runner) {
    log.info('jobs.send.none', { reason: 'JOB_RUNNER is not set; the fires wait' });
    return { sent: 0, refused: 0, failed: 0, next: null };
  }
  let sent = 0;
  let refused = 0;
  let failed = 0;
  const rows = await ctx.db.query<DueRow>('select id, run, install_id, person, event, attempts from job_fires where org_id = $1 and sent_at is null and refused is null and held is null and next_at <= $2 order by at, id limit $3', [orgId, now, SEND_BATCH]);
  // A fire waits while the line is down; nothing else carries it.
  const live = rows.length > 0 && (await sharedLineLive(ctx.db, orgId));
  // A runtime that has told of no agents is older than the list: it vets a job's template itself, and an admin installed this one.
  const told = live && (await agentTemplates(ctx.db, orgId)).length > 0;
  const templates = told ? await jobTemplates(ctx, { orgId }) : [];
  for (const r of rows) {
    const attempts = r.attempts + 1;
    const wait = async (why: string): Promise<void> => {
      await ctx.db.query('update job_fires set attempts = $2, next_at = $3, last_error = $4 where id = $1', [r.id, attempts, new Date(now.getTime() + retryAfter(attempts) * 1000), why.slice(0, 500)]);
      failed++;
      log.warn('jobs.send.failed', { run: r.run, error: why, attempts });
    };
    if (!live) {
      await wait("the runtime's shared host line is down");
      continue;
    }
    const template = templates.find((t) => t.name === r.event.data.template && t.hosted);
    if (told && !template) {
      const why = `the runtime hosts no agent for the template ${r.event.data.template}`;
      await ctx.db.query('update job_fires set refused = $2, attempts = $3, last_error = $2 where id = $1', [r.id, why, attempts]);
      refused++;
      log.warn('jobs.refused', { run: r.run, reason: why });
      continue;
    }
    try {
      const conversationId = await startJob(ctx, orgId, r);
      // The version it went at, so its measures split by version (VAN-3216); none while the runtime tells of none.
      await ctx.db.query('update job_fires set sent_at = $2, attempts = $3, last_error = null, version = $4 where id = $1', [r.id, now, attempts, template?.version ?? null]);
      sent++;
      log.info('jobs.sent', { run: r.run, conversationId });
    } catch (err) {
      await wait((err as Error).message);
    }
  }
  const more = rows.length === SEND_BATCH;
  const wait = more ? now : ((await ctx.db.query<{ next: Date | null }>('select min(next_at) as next from job_fires where org_id = $1 and sent_at is null and refused is null and held is null', [orgId]))[0]?.next ?? null);
  const next = wait ? new Date(wait) : null;
  if (next) await enqueue(ctx.db, { orgId, kind: 'job-send', payload: {}, runAt: next, dedupeKey: sendKey(orgId) });
  log.info('jobs.send', { sent, refused, failed, next: next?.toISOString() ?? null });
  return { sent, refused, failed, next };
}

/** The organizations whose fires wait to be sent now: what the net's delivery looks at. */
export async function waitingFires(ctx: AppContext, now = new Date()): Promise<string[]> {
  return (await ctx.db.query<{ org_id: string }>('select distinct org_id from job_fires where sent_at is null and refused is null and held is null and next_at <= $1', [now])).map((r) => r.org_id);
}

/** Whether the caller is the runtime's own agent, made by a Platform admin: the one reader beside admins and the workspace's people. */
export async function isRunner(ctx: AppContext, p: Principal): Promise<boolean> {
  const runner = jobRunner(ctx.config);
  if (!runner || !p.agent || p.token?.kind !== 'automation') return false;
  const r = await ctx.db.query<{ ok: boolean }>("select (a.name = $2 and u.system_role = 'platform') as ok from agents a join users u on u.id = $3 where a.id = $1", [p.agent.id, runner.reader, p.userId]);
  return r[0]?.ok === true;
}
