/** Queues the look that closes the tickets nobody answers, and opens those whose customer wrote after all (quiet.ts). */
import type { Db } from '../db/db.ts';
import { enqueue } from '../worker/jobs.ts';

export async function queueQuiet(db: Db, orgId: string): Promise<void> {
  await enqueue(db, { orgId, kind: 'desk-quiet', payload: {}, dedupeKey: `desk-quiet:${orgId}` });
}
