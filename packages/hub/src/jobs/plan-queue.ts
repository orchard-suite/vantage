/**
 * The light half of the planner's looks (VAN-3211): queuing one, and what
 * a look hands a run. The plan's graph pass and the check of started work call it,
 * so it imports only the job queue; the look itself, which reads the plan
 * and fires its space's installs, lives apart (plan-look.ts).
 */
import { createHash } from 'node:crypto';
import type { Db } from '../db/db.ts';
import { randomId } from '../crypto.ts';
import { wakeWorkers } from '../worker/jobs.ts';

/** How long after work joins a draft its look waits, so a plan filled in one sitting is one run. */
export const PLAN_QUIET_MINUTES = 5;

/** Which look a run takes: a draft that gained work is read for the waits its design shows, and a running plan that stopped moving for what holds it. */
export type PlanLookKind = 'waits' | 'stalled';

/** What one look at a plan hands a run, as its trigger names it. */
export interface PlanLook {
  /** The plan, by key. */
  readonly plan: string;
  readonly look: PlanLookKind;
  /** How many open items the plan holds. */
  readonly items: number;
  /** The read that lists the plan's work, in its order. */
  readonly read: string;
}

/** The read that lists a plan's work. */
export const planRead = (key: string): string => `?plan: ${key}`;

/** What a queued look carries: the plan by id, and, for a plan that stopped, the standstill it was seen in. */
export interface PlanLookJob {
  readonly plan: string;
  readonly look: PlanLookKind;
  readonly shape?: string;
  /** A person's Work it out again, by the id of their ask: read it now, whatever was read before. */
  readonly again?: string;
}

/** A standstill as a short name: the same open items held by the same work are the same standstill. */
export const standstill = (lines: readonly string[]): string => createHash('sha256').update([...lines].sort().join('\n')).digest('hex').slice(0, 16);

/**
 * Queues one look at a plan, when a job in the plan's space starts on
 * plans. A draft's look waits out a quiet spell, and work that joins
 * meanwhile moves it later, so a plan filled in one sitting is one run. A
 * stopped plan's look goes at once: nothing in it is moving. So does a
 * look a person asked for. Answers whether a job there will read it.
 */
export async function queuePlanLook(db: Db, orgId: string, job: PlanLookJob): Promise<boolean> {
  const rows = await db.query<{ id: string }>(
    `insert into jobs (id, org_id, kind, payload, run_at, max_attempts, dedupe_key)
     select $1, $2, 'job-plan', $3, now() + make_interval(mins => $5), 3, $4
      where exists (select 1 from job_installs j join item_rows p on p.workspace_id = j.workspace_id where p.id = $6 and j.org_id = $2 and j.removed_at is null and j.trigger ->> 'on' = 'plan')
     on conflict (dedupe_key) where state = 'queued' do update set run_at = greatest(jobs.run_at, excluded.run_at), payload = excluded.payload, updated_at = now() returning id`,
    [randomId(), orgId, JSON.stringify(job), `job-plan:${job.plan}:${job.again ? 'again' : job.look}`, job.look === 'waits' && !job.again ? PLAN_QUIET_MINUTES : 0, job.plan],
  );
  if (rows.length) await wakeWorkers(db);
  return rows.length > 0;
}
