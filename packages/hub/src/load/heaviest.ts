/**
 * How hard the hub's heaviest person works, and their agents beside them
 * (VAN-0012): the speed bench's load model has each of its people work at
 * this pace. Read from the ledger's callers by the hour, as numbers only:
 * no caller, name, or id leaves it.
 */
import type { Db } from '../db/db.ts';

/**
 * One caller's pace over a window: the hours they called in, their calls,
 * the most in one hour, and a busy hour, which 19 of 20 of their hours are
 * no busier than. One script that reads the whole hub in an hour sets an
 * agent's most, and never their busy hour.
 */
export interface Pace {
  readonly hours: number;
  readonly calls: number;
  readonly peak: number;
  readonly busy: number;
}

/** The person who called most, by their own calls, and every agent of their own, as one. */
export interface Heaviest {
  readonly person: Pace;
  readonly agents: Pace | null;
}

/**
 * An agent's calls are its person's: a named agent's by the person it was
 * made for, and a person's own sessions over MCP (`agent-of:`) by that
 * person. Their agents' hours are the hours any of them called. An agent an
 * automation token signs in is a service's (the runtime, a poller, a job),
 * and works for the organization whoever made its key, so it is no one's
 * own and is left out.
 */
export async function heaviestOf(db: Db, since: Date): Promise<Heaviest | null> {
  const rows = await db.query<{ own: boolean; hours: number; calls: number; peak: number; busy: number }>(
    `with c as (
       select h.hour, h.calls, h.name like 'person:%' as own,
              case when h.name like 'person:%' then substr(h.name, 8) when h.name like 'agent-of:%' then substr(h.name, 10) else a.user_id end as person
         from load_hours h
         left join agents a on h.name like 'agent:%' and a.id = substr(h.name, 7) and a.id not in (select agent_id from tokens where kind = 'automation' and agent_id is not null)
        where h.kind = 'caller' and h.hour >= $1 and (h.name like 'person:%' or h.name like 'agent-of:%' or h.name like 'agent:%')
     ), per as (
       select person, own, hour, sum(calls) as calls from c where person is not null group by person, own, hour
     ), paced as (
       select person, own, count(*)::int as hours, sum(calls)::float8 as calls, max(calls)::float8 as peak, (percentile_disc(0.95) within group (order by calls))::float8 as busy from per group by person, own
     )
     select own, hours, calls, peak, busy from paced where person = (select person from paced where own order by calls desc, person limit 1)`,
    [since],
  );
  const pace = (own: boolean): Pace | null => {
    const r = rows.find((x) => x.own === own);
    return r ? { hours: Number(r.hours), calls: Number(r.calls), peak: Number(r.peak), busy: Number(r.busy) } : null;
  };
  const person = pace(true);
  return person ? { person, agents: pace(false) } : null;
}
