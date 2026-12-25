/**
 * What the hub's telemetry reads of plans and the runs that build them
 * (VAN-3211). A running plan starts every item that waits on nothing, so
 * its health is read from where each open item a builder takes stands: a
 * builder is at it, it asks its person something, it is free with nobody
 * at it, someone holds it and no builder is at it, or it is held, by work
 * in the plan or by something no item in the plan starts. Free items
 * beside no builder at work is a plan that does not start. The waits the
 * hub wrote say how well it derives them: each one a person or their
 * agent took away is a wait it got wrong. A run's handoff is what the next
 * builder starts from, so the runs that left none are counted. It reads
 * the rules the frontier, the order, and the builders limit read, and
 * imports nothing of the item store.
 */
import type { Db } from '../db/db.ts';
import { ASKED, DATE_WAIT, UNCLAIMED, WAITS } from './facts.ts';
import { AT_WORK, NOT_BUILDERS } from './order-items.ts';
import { OPEN_WAIT, TAKEN, WAIT_LINKS } from './sql-rules.ts';

/** Where an open item of a running plan stands, the first that fits: each item is counted once. */
export const PLAN_STANDS = ['working', 'asked', 'held_outside', 'held_plan', 'free', 'quiet'] as const;
export type PlanStand = (typeof PLAN_STANDS)[number];

/** One organization's plans: the open items a builder takes in its running plans by where each stands, and the waits the hub wrote in its open plans, kept or taken away. */
export interface PlanMeasure {
  readonly org: string;
  readonly items: Readonly<Record<PlanStand, number>>;
  readonly hubWaits: { readonly kept: number; readonly removed: number };
}

/** The item (aliased `i`) waits on something no item of its own plan starts: the day it starts, a record, a ticket, a run, or open work outside the plan. */
const HELD_OUTSIDE = `(${DATE_WAIT} or exists (select 1 from ${WAIT_LINKS} l where l.item_id = i.id and ${OPEN_WAIT} and not exists (select 1 from items w where w.id = l.target and w.plan_id = i.plan_id)))`;

const count = (n: string | number | null): number => Number(n ?? 0);

/** Each open item a builder takes in the plans `plans` picks (aliased `p`), with where it stands: one rule for every count of stands. */
const standsOf = (plans: string): string => `select id, key, org_id,
       case when working then 'working' when asked then 'asked' when blocked and outside then 'held_outside' when blocked then 'held_plan' when unclaimed then 'free' else 'quiet' end as stands
  from (select i.id, i.key, i.org_id, ${ASKED} as asked, ${UNCLAIMED} as unclaimed, ${WAITS} as blocked, ${HELD_OUTSIDE} as outside,
               exists (select 1 from item_links ol join items o on o.id = ol.item_id join item_kinds ok on ok.id = o.kind_id join items g on g.id = i.id
                        where ol.rel = 'waits-on' and ol.target = p.id and ok.root = 'order' and o.class = 'in-progress' and ${AT_WORK}) as working
          from items i join item_kinds k on k.id = i.kind_id join items p on p.id = i.plan_id join item_kinds pk on pk.id = p.kind_id
         where pk.root = 'plan' and ${plans} and i.class not in ('done', 'parked')
           and coalesce(k.root, '') <> all(array[${NOT_BUILDERS.map((r) => `'${r}'`).join(', ')}]::text[])) x`;

/** Where each open item a builder takes in one plan stands, by its key, by the same rule the telemetry counts with. */
export async function planGroups(db: Db, planId: string): Promise<Map<string, PlanStand>> {
  const rows = await db.query<{ key: string; stands: PlanStand }>(`select key, stands from (${standsOf('p.id = $1')}) s`, [planId]);
  return new Map(rows.map((r) => [r.key, r.stands]));
}

/** The measures behind the plan telemetry, one row for each organization with an open plan. */
export async function planMeasures(db: Db): Promise<PlanMeasure[]> {
  const stands = await db.query<{ org: string; stands: PlanStand; n: string | number }>(`select org_id as org, count(*) as n, stands from (${standsOf("p.class = 'in-progress'")}) s group by 1, 3`);
  // Each wait the hub wrote counts once, however often it wrote it: kept while no one took it away.
  const waits = await db.query<{ org: string; kept: string | number; removed: string | number }>(
    `with wrote as (select distinct i.org_id, h.item_id, h.data ->> 'target' as target
       from item_events h join items i on i.id = h.item_id join items p on p.id = i.plan_id join item_kinds pk on pk.id = p.kind_id
      where pk.root = 'plan' and p.class not in ('done', 'parked') and h.type = 'linked' and h.data ->> 'rel' = 'waits-on' and h.actor_kind = 'system')
     select w.org_id as org, count(*) filter (where not t.taken) as kept, count(*) filter (where t.taken) as removed
       from wrote w cross join lateral (select exists (select 1 from item_events e where e.item_id = w.item_id and e.data ->> 'target' = w.target and ${TAKEN}) as taken) t
      group by w.org_id`,
  );
  const orgs = [...new Set([...stands.map((r) => r.org), ...waits.map((r) => r.org)])].sort();
  return orgs.map((org) => {
    const w = waits.find((r) => r.org === org);
    const at = (stand: PlanStand): number => count(stands.find((r) => r.org === org && r.stands === stand)?.n ?? 0);
    return { org, items: { working: at('working'), asked: at('asked'), held_outside: at('held_outside'), held_plan: at('held_plan'), free: at('free'), quiet: at('quiet') }, hubWaits: { kept: count(w?.kept ?? 0), removed: count(w?.removed ?? 0) } };
  });
}

/** One organization's runs that ended in the last seven days, and how many of them left a handoff for the next builder. */
export interface RunMeasure {
  readonly org: string;
  readonly runs: number;
  readonly handoffs: number;
}

/** The measures behind the run telemetry: read from each item's `ran` events, never a conversation. */
export async function runMeasures(db: Db): Promise<RunMeasure[]> {
  const rows = await db.query<{ org: string; runs: string | number; handoffs: string | number }>(
    `select i.org_id as org, count(*) as runs, count(*) filter (where coalesce(e.data -> 'run' ->> 'handoff', '') <> '') as handoffs
       from item_events e join items i on i.id = e.item_id where e.type = 'ran' and e.at > now() - interval '7 days'
      group by i.org_id order by 1`,
  );
  return rows.map((r) => ({ org: r.org, runs: count(r.runs), handoffs: count(r.handoffs) }));
}
