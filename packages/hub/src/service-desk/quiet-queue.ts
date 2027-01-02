/** Queues the look that closes the tickets nobody answers, and opens those whose customer wrote after all (quiet.ts). */
import type { Db } from '../db/db.ts';
import { enqueue } from '../worker/jobs.ts';

export async function queueQuiet(db: Db, orgId: string): Promise<void> {
  await enqueue(db, { orgId, kind: 'desk-quiet', payload: {}, dedupeKey: `desk-quiet:${orgId}` });
}

/** The organizations that keep a service desk. */
export const deskOrgs = async (db: Db): Promise<readonly string[]> => (await db.query<{ org_id: string }>('select distinct org_id from desk_people order by org_id')).map((r) => r.org_id);
