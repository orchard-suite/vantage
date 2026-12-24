/**
 * What each person's agent runs reported, day by day, for the Money room:
 * the same count as `liveSpent` (VAN-3200), split by the day each report
 * came in the estate's zone, and the part of it paid by the token, which a
 * gateway counts. Each report adds what its run spent since the
 * run's most before it; a run that sent no report adds the cost its
 * finishes carried, on their day. And how many agent runs each person
 * started each day, how many of them sent a cost at all, and how many the
 * plugin opened that never got their instructions (POST /session/stack).
 */
import type { Db } from '../db/db.ts';
import { acts } from '../models/agent-acts.ts';
import { LIVE_CURRENCY } from '../tracking/budget.ts';
import { CONNECTION_RUN } from '../auth/principal.ts';

/** One person's day: what their runs reported, and the runs they started. */
export interface PersonDay {
  readonly person: string;
  /** YYYY-MM-DD in the estate's zone. */
  readonly day: string;
  readonly usd: number;
  /** What of it was paid by the token, which a gateway counts: every report but a subscription's. */
  readonly metered: number;
  readonly runs: number;
  /** Runs started that day that sent a cost. */
  readonly priced: number;
  /** Runs started that day that the plugin opened (their connection sent a run key) and that never asked for their instructions. */
  readonly unstacked: number;
}

/** Every person's days from `from` until `until`, in the zone `tz`. */
export async function personDays(db: Db, orgId: string, from: Date, until: Date, tz: string): Promise<PersonDay[]> {
  const params = [orgId, from, until, tz];
  const [reported, finished, runs] = await Promise.all([
    db.query<{ person: string; day: string; usd: string; metered: string }>(
      `with w as (
         select x.run, x.at, x.paid, max(x.usd) over (partition by x.run order by x.at rows unbounded preceding) as top
           from run_spend x
          where x.org_id = $1 and x.at < $3 and x.run in (select y.run from run_spend y where y.org_id = $1 and y.at >= $2 and y.at < $3)
       ), d as (select run, at, paid, top - coalesce(lag(top) over (partition by run order by at), 0) as usd from w)
       select r.user_id as person, to_char(d.at at time zone $4, 'YYYY-MM-DD') as day, sum(d.usd)::text as usd,
              coalesce(sum(d.usd) filter (where d.paid is distinct from 'subscription'), 0)::text as metered
         from d join runs r on r.org_id = $1 and r.id = d.run
        where d.at >= $2 and r.agent_id is not null and r.user_id is not null
        group by 1, 2`,
      params,
    ),
    db.query<{ person: string; day: string; usd: string }>(
      `select a.actor_id as person, to_char(a.at at time zone $4, 'YYYY-MM-DD') as day, sum(a.amount)::text as usd
         from ${acts('$1')} a
        where a.type = 'ran' and a.agent_id is not null and a.actor_id is not null and a.at >= $2 and a.at < $3
          and coalesce(a.currency, '${LIVE_CURRENCY}') = '${LIVE_CURRENCY}'
          and not exists (select 1 from run_spend x where x.org_id = $1 and x.run = a.run)
        group by 1, 2`,
      params,
    ),
    db.query<{ person: string; day: string; runs: number; priced: number; unstacked: number }>(
      `with priced as (select distinct a.run from ${acts('$1')} a where a.type = 'ran' and a.priced and a.at >= $2)
       select r.user_id as person, to_char(r.started_at at time zone $4, 'YYYY-MM-DD') as day, count(*)::int as runs,
              count(*) filter (where exists (select 1 from run_spend x where x.org_id = $1 and x.run = r.id) or r.id in (select run from priced))::int as priced,
              count(*) filter (where r.stacked = false and r.key_hash is not null and r.background is null and r.id not like '${CONNECTION_RUN}%')::int as unstacked
         from runs r
        where r.org_id = $1 and r.agent_id is not null and r.user_id is not null and r.started_at >= $2 and r.started_at < $3
        group by 1, 2`,
      params,
    ),
  ]);
  const out = new Map<string, { person: string; day: string; usd: number; metered: number; runs: number; priced: number; unstacked: number }>();
  const at = (person: string, day: string) => {
    const k = `${person} ${day}`;
    let d = out.get(k);
    if (!d) out.set(k, (d = { person, day, usd: 0, metered: 0, runs: 0, priced: 0, unstacked: 0 }));
    return d;
  };
  for (const r of reported) Object.assign(at(r.person, r.day), { usd: Number(r.usd), metered: Number(r.metered) });
  for (const r of finished) {
    const d = at(r.person, r.day);
    d.usd += Number(r.usd);
    d.metered += Number(r.usd);
  }
  for (const r of runs) Object.assign(at(r.person, r.day), { runs: r.runs, priced: r.priced, unstacked: r.unstacked });
  return [...out.values()].sort((a, b) => a.person.localeCompare(b.person) || a.day.localeCompare(b.day));
}
