/**
 * The agent runtime that runs installed jobs (ORC-0062): Graft, or any
 * runtime that takes the same event. The hub posts each fired job straight
 * to the runtime's events address over HTTPS with a bearer token from its
 * secret store, the one path in every estate whether or not it runs a
 * broker. A fire is its own outbox: written in the transaction that decides
 * it, sent once that commits, tried again with a longer wait each time the
 * runtime could not take it, and kept with the reason when the runtime
 * refuses it for good. The runtime knows a fire by its run id, so a fire
 * sent twice is one run. While the runtime holds the shared host's line, a
 * fire of a template it runs there goes as a conversation instead
 * (ORC-0077 point 1, conversation.ts); any other goes to the events port.
 */
import { z } from 'zod';
import type { AppContext } from '../context.ts';
import type { Config } from '../config.ts';
import { secretResolver } from '../secrets.ts';
import { enqueue } from '../worker/jobs.ts';
import { retryAfter } from '../events/outbox.ts';
import { SEND_TIMEOUT_MS } from '../events/broker.ts';
import { CLOUDEVENTS_JSON, type CloudEvent } from '../events/envelope.ts';
import { sharedLineLive, startJob, type FiredJob } from './conversation.ts';
import { jobTemplates } from './templates.ts';

export const JobRunnerSchema = z
  .object({
    events: z.url().describe("Where each fired job is POSTed as a CloudEvent: the runtime's events port, such as https://graft-events.example.com/v1/events"),
    token: z.string().min(1).describe('The secret that holds the bearer token the hub sends: a store name, or env:<NAME>'),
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

/**
 * Whether the runtime's answer ends the fire for good. A refusal (the
 * install does not stand behind it, or the event is wrong) never turns
 * into a run however often it is sent; a busy or broken runtime, a lost
 * connection, or a limit is tried again.
 */
export const refusedForGood = (status: number): boolean => status >= 400 && status < 500 && ![408, 425, 429].includes(status);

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
  // The events port's token is read only when a fire goes there: a fire on the shared line needs none.
  let token: string | undefined;
  let sent = 0;
  let refused = 0;
  let failed = 0;
  const rows = await ctx.db.query<DueRow>('select id, run, install_id, person, event, attempts from job_fires where org_id = $1 and sent_at is null and refused is null and held is null and next_at <= $2 order by at, id limit $3', [orgId, now, SEND_BATCH]);
  // A fire runs on the shared line only where its template's runtime says the shared host runs it, every tool it needs served there.
  const hosted = rows.length > 0 && (await sharedLineLive(ctx.db, orgId)) ? new Set((await jobTemplates(ctx, { orgId }))?.templates.filter((t) => t.hosted).map((t) => t.name)) : new Set<string>();
  for (const r of rows) {
    const attempts = r.attempts + 1;
    try {
      if (hosted.has(r.event.data.template)) {
        const conversationId = await startJob(ctx, orgId, r);
        await ctx.db.query('update job_fires set sent_at = $2, attempts = $3, last_error = null where id = $1', [r.id, now, attempts]);
        sent++;
        log.info('jobs.sent', { run: r.run, conversationId });
        continue;
      }
      token ??= await secretResolver(ctx.db, ctx.config.SECRETS_KEY, orgId, log)(runner.token);
      const res = await ctx.fetch(runner.events, { method: 'POST', headers: { 'content-type': CLOUDEVENTS_JSON, authorization: `Bearer ${token}` }, body: JSON.stringify(r.event), signal: AbortSignal.timeout(SEND_TIMEOUT_MS) });
      const said = res.ok ? '' : (await res.text().catch(() => '')).slice(0, 400);
      if (res.ok) {
        await ctx.db.query('update job_fires set sent_at = $2, attempts = $3, last_error = null where id = $1', [r.id, now, attempts]);
        sent++;
        log.info('jobs.sent', { run: r.run, status: res.status });
      } else if (refusedForGood(res.status)) {
        await ctx.db.query('update job_fires set refused = $2, attempts = $3, last_error = $2 where id = $1', [r.id, `${res.status} ${reasonOf(said)}`.trim().slice(0, 500), attempts]);
        refused++;
        log.warn('jobs.refused', { run: r.run, status: res.status, reason: reasonOf(said) });
      } else {
        await ctx.db.query('update job_fires set attempts = $2, next_at = $3, last_error = $4 where id = $1', [r.id, attempts, new Date(now.getTime() + retryAfter(attempts) * 1000), `${res.status} ${reasonOf(said)}`.trim().slice(0, 500)]);
        failed++;
        log.warn('jobs.send.failed', { run: r.run, status: res.status, attempts });
      }
    } catch (err) {
      await ctx.db.query('update job_fires set attempts = $2, next_at = $3, last_error = $4 where id = $1', [r.id, attempts, new Date(now.getTime() + retryAfter(attempts) * 1000), (err as Error).message.slice(0, 500)]);
      failed++;
      log.warn('jobs.send.failed', { run: r.run, error: (err as Error).message, attempts });
    }
  }
  const more = rows.length === SEND_BATCH;
  const wait = more ? now : ((await ctx.db.query<{ next: Date | null }>('select min(next_at) as next from job_fires where org_id = $1 and sent_at is null and refused is null and held is null', [orgId]))[0]?.next ?? null);
  const next = wait ? new Date(wait) : null;
  if (next) await enqueue(ctx.db, { orgId, kind: 'job-send', payload: {}, runAt: next, dedupeKey: sendKey(orgId) });
  log.info('jobs.send', { sent, refused, failed, next: next?.toISOString() ?? null });
  return { sent, refused, failed, next };
}

/** The reason in a runtime's error answer: its `error` field when it sends JSON, else its words. */
function reasonOf(body: string): string {
  try {
    const j = JSON.parse(body) as unknown;
    if (j && typeof j === 'object' && 'error' in j && typeof j.error === 'string') return j.error;
  } catch {
    // Not JSON: its words are the reason.
  }
  return body.trim();
}

/** The organizations whose fires wait to be sent now: what the net's delivery looks at. */
export async function waitingFires(ctx: AppContext, now = new Date()): Promise<string[]> {
  return (await ctx.db.query<{ org_id: string }>('select distinct org_id from job_fires where sent_at is null and refused is null and held is null and next_at <= $1', [now])).map((r) => r.org_id);
}
