/**
 * Friction on a piece of work (VAN-3180): the snags on each top item and
 * every item under it, by day in the hub's zone, kept in `top_days` so
 * Orchestrate's map reads rows and never counts (VAN-3123). A snag is a
 * question or a step asked on an item, a run's claim that ended unfinished,
 * or a run sent back. A pass keeps today and yesterday; an organization
 * with no days kept is kept from the first day the map shows.
 */
import type { Db } from '../db/db.ts';
import type { Logger } from '../log.ts';
import { dayOf, timeZone } from '../day.ts';
import { askedRows, runRows } from '../models/person-events.ts';
import { noProving } from '../proving/org.ts';

/** How many days of snags the map adds up. */
export const TOP_DAYS = 30;

/** Each top item's snags on each day from `from` on: the item itself, or the highest item above it. The events are found in the read model of people's events and read from the log by position (VAN-3122). */
async function snagsFrom(db: Db, orgId: string, from: Date): Promise<{ item_id: string; day: string; n: number }[]> {
  return db.query(
    `with asked as (select distinct position from ${askedRows('$1')} a where a.at >= $2),
          runs_for as (select distinct position from ${runRows('$1')} f where f.at >= $2),
          ran as materialized (select e.item_id, e.at, e.type, e.run, e.data, e.actor_kind, e.org_id from runs_for join item_events e using (position)),
          snag as (
       select e.item_id, e.at from asked join item_events e using (position)
       union all
       select e.item_id, e.at from ran e
        where e.type = 'released' and e.data->>'how' is distinct from 'finished' and (e.actor_kind not in ('person', 'token') or e.data->>'how' = 'stopped')
       union all
       select distinct on (r.id, e.item_id) e.item_id, coalesce(r.sent_back_at, r.last_at)
         from ran e join runs r on r.org_id = e.org_id and r.id = e.run
        where e.type = 'claimed' and r.sent_back is not null and coalesce(r.sent_back_at, r.last_at) >= $2)
     select coalesce((select a.above_id from item_above a where a.item_id = s.item_id order by a.depth desc limit 1), s.item_id) as item_id,
            to_char((s.at at time zone $3)::date, 'YYYY-MM-DD') as day, count(*)::int as n
       from snag s group by 1, 2`,
    [orgId, from, timeZone()],
  );
}

/** Keeps an organization's snags from the day `from` falls in: those days' rows are replaced. */
export async function keepTops(db: Db, orgId: string, from: Date): Promise<number> {
  const day = dayOf(from);
  const start = await db.query<{ at: Date }>(`select ($1::date::timestamp at time zone $2) as at`, [day, timeZone()]);
  const rows = await snagsFrom(db, orgId, start[0]!.at);
  await db.transaction(async (tx) => {
    await tx.query('delete from top_days where org_id = $1 and day >= $2', [orgId, day]);
    if (!rows.length) return;
    await tx.query(
      `insert into top_days (org_id, item_id, day, n) select $1, i, d::date, n from unnest($2::text[], $3::text[], $4::int[]) as c(i, d, n)`,
      [orgId, rows.map((r) => r.item_id), rows.map((r) => r.day), rows.map((r) => r.n)],
    );
  });
  return rows.length;
}

/** One pass over every organization: kept from yesterday on, or from the first day shown when none is kept; days past what the map shows go. */
export async function topsPass(db: Db, log?: Logger, now = Date.now()): Promise<void> {
  const orgs = await db.query<{ id: string; kept: boolean }>(`select o.id, exists (select 1 from top_days t where t.org_id = o.id) as kept from orgs o where ${noProving('o.id')}`);
  for (const o of orgs) {
    try {
      await keepTops(db, o.id, new Date(now - (o.kept ? 1 : TOP_DAYS) * 86_400_000));
    } catch (err) {
      log?.warn('friction.tops.failed', { orgId: o.id, error: err as Error });
    }
  }
  await db.query('delete from top_days where day < (now() - make_interval(days => $1))::date', [TOP_DAYS + 1]);
}
