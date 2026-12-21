import type { Db } from '../db/db.ts';
import { badRequest } from '../http.ts';
import { placedByRef, refOf, type PlacedRow } from './repo.ts';

/** What a write carries: the Decisions of records that were in force, whose words back the new Decision as the record's own did (VAN-0015). */
export interface Carried {
  readonly refs: readonly string[];
  readonly decisions: readonly string[];
}

/**
 * The records a write names in `carries`, each one that was in force: accepted, or superseded after it was.
 * Carrying a Decision a person already accepted brings nothing new into force, so those words back the write (VAN-0015).
 */
export async function carriedBy(db: Db, orgId: string, row: Pick<PlacedRow, 'id' | 'prefix' | 'number'>, refs: readonly string[] | undefined): Promise<Carried | undefined> {
  if (!refs?.length) return undefined;
  const found: PlacedRow[] = [];
  for (const ref of refs) {
    const at = await placedByRef(db, orgId, ref);
    if (!at) throw badRequest(`carries names ${ref}, which is no record here`);
    if (at.id === row.id) throw badRequest(`carries names ${refOf(row)} itself; name the records whose Decision this write carries in`);
    if (at.status !== 'accepted' && at.status !== 'superseded') throw badRequest(`carries names ${refOf(at)}, which is ${at.status}: only a Decision that was in force backs another (VAN-0015)`);
    found.push(at);
  }
  return { refs: found.map(refOf), decisions: found.map((x) => x.decision) };
}
