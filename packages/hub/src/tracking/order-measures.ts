/**
 * What the hub's telemetry reads of orders (VAN-5049): how many are open
 * by whose move it is, the tries they count, and how long one has waited
 * on a person's machine. It imports nothing of the check, so the metrics
 * read it without loading the item store.
 */
import { noProving } from '../proving/org.ts';
import type { Db } from '../db/db.ts';
import { WAITS } from './facts.ts';
import { AT_WORK, ORDER_ITEMS, START_LIVE, WALK_IN, WALK_IN_YES } from './order-items.ts';

/** The item (aliased `o`, its kind `k`) is an open order. */
export const OPEN_ORDER = "o.class = 'in-progress' and k.root = 'order'";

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
            coalesce(sum((select sum((regexp_match(t, ':([0-9]+)$'))[1]::int) from unnest(string_to_array(o.labels ->> 'tries', ',')) t)), 0) as tries,
            max(extract(epoch from now() - (select max(e.at) from item_events e where e.item_id = o.id and e.type = 'told'))) as waited
       from items o join item_kinds k on k.id = o.kind_id where ${OPEN_ORDER} and ${noProving('o.org_id')}
      group by o.org_id, coalesce(o.labels ->> 'move', 'none') order by 1, 2`,
  );
  return rows.map((r) => ({ org: r.org, move: r.move, open: Number(r.open), tries: Number(r.tries), waitedSeconds: r.move === 'machine' ? Math.round(Number(r.waited ?? 0)) : 0 }));
}

/** How long an item of an order may stand with nobody on it before it counts as idle: past the longest the check waits before it looks again. */
export const IDLE_MINUTES = 20;

/** Items an open order started that nobody is on now, in one organization. */
export interface IdleMeasure {
  readonly org: string;
  readonly items: number;
}

/**
 * The items an open order started that no agent is on, that wait on
 * nothing, that ask nobody, and that nothing held for `IDLE_MINUTES`. The
 * check starts each of these again or asks its person, so the count is
 * none; anything else is a fault in the check. It is read from the items
 * themselves, never from what the check says it did. An item its person
 * paused, one a full limit holds, one whose start failed and says so, and
 * one that only proof moves on are none of these.
 */
export async function idleMeasures(db: Db): Promise<IdleMeasure[]> {
  const rows = await db.query<{ org: string; n: number }>(
    `select g.org_id as org, count(distinct g.id)::int as n
       from items o join item_kinds k on k.id = o.kind_id join ${ORDER_ITEMS} oi on oi.order_id = o.id join items g on g.id = oi.item_id join items i on i.id = g.id join item_kinds gk on gk.id = g.kind_id
       join lateral (select t.at, t.data -> 'started' ? g.id as started from item_events t where t.item_id = o.id and t.type = 'told' and (t.data -> 'started' ? g.id or t.data -> 'failed' ? g.id or t.data -> 'again' ? g.id) order by t.position desc limit 1) m on m.started
      where ${OPEN_ORDER} and ${noProving('o.org_id')} and coalesce(o.labels ->> '${WALK_IN}', '') <> '${WALK_IN_YES}' and g.class in ('not-started', 'in-progress')
        and not (g.key = any(string_to_array(coalesce(o.labels ->> 'paused', ''), ','))) and not (coalesce(o.labels ->> 'held', '') like '%' || g.key || ':%')
        and g.holders = '[]'::jsonb and not ${AT_WORK} and jsonb_array_length(g.questions) = 0 and i.waiter is null and not ${WAITS} and not ${START_LIVE}
        and not exists (select 1 from item_links pl join items pt on pt.id = pl.item_id where pl.rel = 'part-of' and pl.target = g.id and pt.class not in ('done', 'parked') and (pt.holders <> '[]'::jsonb or jsonb_array_length(pt.questions) > 0))
        and not (exists (select 1 from jsonb_array_elements(gk.definition -> 'moves') mv where mv ->> 'from' = g.state) and not exists (select 1 from jsonb_array_elements(gk.definition -> 'moves') mv where mv ->> 'from' = g.state and not coalesce(mv -> 'who' ? 'proof', false)))
        and greatest(m.at, (select max(e.at) from item_events e where e.item_id = g.id and e.type in ('claimed', 'released', 'run-ended', 'answered', 'waited', 'woke'))) < now() - make_interval(mins => ${IDLE_MINUTES})
      group by g.org_id`,
  );
  return rows.map((r) => ({ org: r.org, items: Number(r.n) }));
}
