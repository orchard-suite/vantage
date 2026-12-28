/** What asks for the check of started work (go-check.ts): a pass over what just moved, or the net over every group of it. Its writers import this, never the check. */
import type { Db } from '../db/db.ts';
import { randomId } from '../crypto.ts';
import { enqueue, wakeWorkers } from '../worker/jobs.ts';

/** The key that keeps one pass queued at a time for an organization. */
export const passKey = (orgId: string): string => `go-pass:${orgId}`;

/** Queues a pass once this transaction commits. Call inside the transaction that appends the events. */
export async function queueGoPass(tx: Db, orgId: string): Promise<void> {
  const rows = await tx.query<{ id: string }>(
    `insert into jobs (id, org_id, kind, payload, run_at, max_attempts, dedupe_key)
     values ($1, $2, 'go-pass', '{}'::jsonb, now(), 3, $3)
     on conflict do nothing returning id`,
    [randomId(), orgId, passKey(orgId)],
  );
  if (rows.length) await wakeWorkers(tx);
}

/** Queues a look at every group of started work, for a change no item event tells of. Call inside the transaction that makes it. */
export async function queueGoNet(tx: Db, orgId: string): Promise<void> {
  await enqueue(tx, { orgId, kind: 'go-pass', payload: { net: true }, dedupeKey: `go-net:${orgId}` });
}
