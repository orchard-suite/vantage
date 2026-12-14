/** The order a run works (VAN-3172 point 2), read with nothing of the item store, so a reader of runs can ask it. */
import type { Db } from '../db/db.ts';
import { maybe } from '../db/db.ts';
import { fromLabel } from './order.ts';
import { OPEN_ORDER } from './order-measures.ts';
import type { HandOut } from './handout.ts';

/** The order a run works: the one its hand-out names, else the open one written from the run. */
export async function runOrder(db: Db, orgId: string, run: string, handout: Pick<HandOut, 'order'> | null | undefined): Promise<string | undefined> {
  if (handout?.order) return handout.order;
  const from = fromLabel({ run });
  const row = await maybe<{ key: string }>(db, `select o.key from items o join item_kinds k on k.id = o.kind_id where o.org_id = $1 and o.labels ->> 'from' = $2 and ${OPEN_ORDER} order by o.created_at desc limit 1`, [orgId, from]);
  return row?.key;
}
