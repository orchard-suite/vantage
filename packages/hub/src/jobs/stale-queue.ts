/**
 * The light half of the recheck net (VAN-3111): queuing its pass, and
 * what one change hands a run. Every write that can move what an approval
 * rests on calls it, and the fire reads it, so it imports only the job
 * queue; the pass itself, which reads the items, lives apart.
 */
import type { Db } from '../db/db.ts';
import { randomId } from '../crypto.ts';
import { JOBS_CHANNEL } from '../worker/jobs.ts';

/** How long after the first item event a fire waits, so a burst is one run. */
export const ITEM_QUIET_MINUTES = 5;

/** The key that keeps one pass over an organization's stale work queued at a time. */
export const stalePassKey = (orgId: string): string => `job-stale:${orgId}`;

/**
 * Queues a pass over stale work once the caller's write commits, when an
 * install starts on it. Call it from every write that can move what an
 * approval rests on: an item event, a record, a document, an edition.
 */
export async function queueStalePass(db: Db, orgId: string): Promise<void> {
  const rows = await db.query<{ id: string }>(
    `insert into jobs (id, org_id, kind, payload, run_at, max_attempts, dedupe_key)
     select $1, $2, 'job-stale', '{}'::jsonb, now() + make_interval(mins => $4), 3, $3 where exists (select 1 from job_installs where org_id = $2 and removed_at is null and trigger ->> 'on' = 'stale')
     on conflict do nothing returning id`,
    [randomId(), orgId, stalePassKey(orgId), ITEM_QUIET_MINUTES],
  );
  if (rows.length) await db.notify(JOBS_CHANNEL, rows[0]!.id);
}

/** What one change left stale, as a run's trigger names it. */
export interface StaleChange {
  /** The thing that moved, as an item's `#footing` names it. */
  readonly change: string;
  /** Its version now: what the run judges, and what its verdict names. */
  readonly version: string;
  readonly items: number;
}

/** The read that lists the stale work under a change: by what it rests on, for a record or an item; every stale item otherwise, whose cards name what moved. */
export const staleRead = (change: string): string => (/^[A-Z][A-Z0-9]*-\d+$/.test(change) ? `?rests-on: ${change} is: stale` : '?is: stale');
