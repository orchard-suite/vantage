/**
 * What the hub's telemetry reads of orders (VAN-5049): how many are open
 * by whose move it is, the tries they count, and how long one has waited
 * on a person's machine. It imports nothing of the check, so the metrics
 * read it without loading the item store.
 */
import type { Db } from '../db/db.ts';

/** The item (aliased `o`, its kind `k`) is an open order. */
export const OPEN_ORDER = "o.class = 'in-progress' and coalesce(k.definition ->> 'root', k.definition ->> 'base') = 'order'";

/** Open orders in one organization by whose move it is, with the tries they count and the longest any has waited on a machine since it last moved. */
export interface OrderMeasure {
  readonly org: string;
  readonly move: string;
  readonly open: number;
  readonly tries: number;
  readonly waitedSeconds: number;
}

/** The measures behind the order telemetry (VAN-5049): read from the orders and their last `told` event, never a conversation. */
export async function orderMeasures(db: Db): Promise<OrderMeasure[]> {
  const rows = await db.query<{ org: string; move: string; open: string | number; tries: string | number; waited: string | number | null }>(
    `select o.org_id as org, coalesce(o.labels ->> 'move', 'none') as move, count(*) as open,
            coalesce(sum(case when o.labels ->> 'tries' ~ '^[0-9]+$' then (o.labels ->> 'tries')::int end), 0) as tries,
            max(extract(epoch from now() - (select max(e.at) from item_events e where e.item_id = o.id and e.type = 'told'))) as waited
       from items o join item_kinds k on k.id = o.kind_id where ${OPEN_ORDER}
      group by o.org_id, coalesce(o.labels ->> 'move', 'none') order by 1, 2`,
  );
  return rows.map((r) => ({ org: r.org, move: r.move, open: Number(r.open), tries: Number(r.tries), waitedSeconds: r.move === 'machine' ? Math.round(Number(r.waited ?? 0)) : 0 }));
}
