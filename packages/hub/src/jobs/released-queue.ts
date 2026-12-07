/**
 * The light half of the close-shipped net (VAN-3129): queuing its pass,
 * and what one fire hands a run. Every item write calls it, and the fire
 * reads it, so it imports only the job queue; the pass itself, which reads
 * the items, lives apart.
 */
import type { Db } from '../db/db.ts';
import { randomId } from '../crypto.ts';
import { wakeWorkers } from '../worker/jobs.ts';

/** How long after the first write a pass waits, so a burst of commits and ticks is one pass, and a release still fires within a minute. */
export const RELEASED_QUIET_SECONDS = 30;

/** The key that keeps one pass over an organization's released work queued at a time. */
export const releasedPassKey = (orgId: string): string => `job-released:${orgId}`;

/** Queues a pass over released work once the caller's write commits, when an install starts on it. */
export async function queueReleasedPass(db: Db, orgId: string): Promise<void> {
  const rows = await db.query<{ id: string }>(
    `insert into jobs (id, org_id, kind, payload, run_at, max_attempts, dedupe_key)
     select $1, $2, 'job-released', '{}'::jsonb, now() + make_interval(secs => $4), 3, $3 where exists (select 1 from job_installs where org_id = $2 and removed_at is null and trigger ->> 'on' = 'released')
     on conflict do nothing returning id`,
    [randomId(), orgId, releasedPassKey(orgId), RELEASED_QUIET_SECONDS],
  );
  if (rows.length) await wakeWorkers(db);
}

/** One item a fire hands a run: its key, the release that carries its newest commit, and whether nothing names its next turn. */
export interface Shipped {
  readonly key: string;
  readonly release: string;
  readonly orphan: boolean;
}

/** The read that lists what a run works: every released item in its workspace. */
export const RELEASED_READ = '?is: released';
