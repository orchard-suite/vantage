/**
 * A ruling lands only on the record its ruler read (VANW-7758). The page
 * it was pressed on says where in the feed it was read, and every revision
 * of a record takes a place in the same feed, so a record someone else
 * changed after that place refuses the ruling. A caller that names no
 * place, an agent's, is taken as before.
 */
import type { Principal } from '../auth/principal.ts';
import type { Db } from '../db/db.ts';
import { maybe } from '../db/db.ts';
import { movedOn } from '../tracking/seen.ts';
import { waits, type Ruled } from './authority.ts';

/** Refuses a ruling on a record another person or an agent changed since its ruler's page was read. In a transaction it holds the record's row, so nothing changes it before the ruling lands. */
export async function refuseRewritten(db: Db, p: Principal, row: Ruled): Promise<void> {
  if (p.seen === undefined) return;
  const now = await maybe<{ status: string }>(db, 'select status from decisions where id = $1 for update', [row.id]);
  const changed = await maybe(db, 'select 1 from decision_revisions where decision_id = $1 and position > $2 and (author_user_id is distinct from $3 or agent is not null) limit 1', [row.id, p.seen, p.userId]);
  if (!changed) return;
  const ruled = now !== undefined && !waits({ ...row, status: now.status as Ruled['status'] });
  throw movedOn(ruled ? `This decision is ${now.status} now, so your ruling was not sent.` : 'This decision changed since you opened this page, so your ruling was not sent.');
}
