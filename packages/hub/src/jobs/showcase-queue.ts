/**
 * The light half of the showcase net (VAN-3143): queuing its pass, and
 * what one fire hands a run. Every item write calls it, and the fire reads
 * it, so it imports only the job queue; the pass itself, which reads the
 * items, lives apart.
 */
import type { Db } from '../db/db.ts';
import { randomId } from '../crypto.ts';
import { wakeWorkers } from '../worker/jobs.ts';

/** How long after the first write a pass waits: a done item's page waits this long after the last write under it, so a pass any sooner would find nothing at rest. */
export const SHOWCASE_PASS_MINUTES = 30;

/** The key that keeps one pass over an organization's finished work queued at a time. */
export const showcasePassKey = (orgId: string): string => `job-showcase:${orgId}`;

/** Whether a job makes the showcases people ask for here. */
export const showcasesMade = async (db: Db, orgId: string): Promise<boolean> => (await db.query("select 1 from job_installs where org_id = $1 and removed_at is null and trigger ->> 'on' = 'showcase' limit 1", [orgId])).length > 0;

/** Queues a pass over finished work once the caller's write commits, when an install starts on it; `at` is when it runs, the quiet spell from now when absent. One pass waits at a time, at the earliest time asked for. */
export async function queueShowcasePass(db: Db, orgId: string, at?: Date): Promise<void> {
  const rows = await db.query<{ id: string }>(
    `insert into jobs (id, org_id, kind, payload, run_at, max_attempts, dedupe_key)
     select $1, $2, 'job-showcase', '{}'::jsonb, coalesce($5::timestamptz, now() + make_interval(mins => $4)), 3, $3 where exists (select 1 from job_installs where org_id = $2 and removed_at is null and trigger ->> 'on' = 'showcase')
     on conflict (dedupe_key) where state = 'queued' do update set run_at = excluded.run_at where excluded.run_at < jobs.run_at returning id`,
    [randomId(), orgId, showcasePassKey(orgId), SHOWCASE_PASS_MINUTES, at ?? null],
  );
  if (rows.length) await wakeWorkers(db);
}

/** The one item a fire hands a run: its key, and what its pieces and releases were when it fired, which the run's verdict names. */
export interface Owed {
  readonly item: string;
  readonly version: string;
}
