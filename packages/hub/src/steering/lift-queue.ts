/**
 * The light half of a self-lifting cap (VAN-3173): queuing its pass. Every
 * write that can end what a cap waits on calls it (an item event, a
 * record's status), so it imports only the job queue; the pass lives in
 * `lift.ts`. It queues only while some steering names an `until`.
 */
import type { Db } from '../db/db.ts';
import { randomId } from '../crypto.ts';
import { wakeWorkers } from '../worker/jobs.ts';

/** The key that keeps one lift pass queued for an organization at a time. */
export const liftKey = (orgId: string): string => `steering-lift:${orgId}`;

/** Queues a lift pass once the caller's write commits, while a cap in the organization waits on something. */
export async function queueLift(db: Db, orgId: string): Promise<void> {
  const rows = await db.query<{ id: string }>(
    `insert into jobs (id, org_id, kind, payload, run_at, max_attempts, dedupe_key)
     select $1, $2, 'steering-lift', '{}'::jsonb, now(), 3, $3 where exists (select 1 from steering where org_id = $2 and jsonb_path_exists(rules, '$.**.until'))
     on conflict do nothing returning id`,
    [randomId(), orgId, liftKey(orgId)],
  );
  if (rows.length) await wakeWorkers(db);
}
