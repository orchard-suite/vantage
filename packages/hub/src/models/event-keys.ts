/**
 * Where to find the events a question across items asks for (VAN-3122,
 * VAN-3123). The log is read by item or by position; this model files each
 * event under the keys it is found by, so a question like "what did this run
 * do" reads its keys and then the log by position, one month's piece each.
 *
 * The keys, by what an event is:
 * - `run:<run>`: written by a run: its session's, where the run it was written under was a piece of one (VAN-3167).
 * - `delegation:<id>`: written under a standing delegation.
 * - `claim-run:<run>`: a claim made for a run.
 * - `holder:<user>`: a hold, claim, or release for a person.
 * - `timed:<user>`, `timed:<user>:<day>`, and `timed-day:<day>`: a time entry, by its person and the day it names.
 * - `done`: a move into a done state.
 * - `against:<record>`: a weighing that says an item goes against a line of this record (VAN-3151).
 * - `hour:<YYYY-MM-DDTHH>`: every event, by the hour it happened in UTC, so a day is read in any zone.
 */
import type { Model } from './model.ts';
import { keptSql, tailSql } from './model.ts';

/** The first and last position a piece that is a whole run covers. */
export const WHOLE = { first: 0, last: '9223372036854775807' } as const;

/**
 * The run an event `e` belongs to, as SQL (VAN-3167): the session its run
 * was a piece of at that position, else the run it was written under.
 * `run` is the run to follow, the event's own by default; a claim names
 * the run it was made for in its data.
 */
export const RUN_OF = (e: string, run = `${e}.run`): string =>
  `coalesce((select rp.run from run_parts rp where rp.org_id = ${e}.org_id and rp.part = ${run} and ${e}.position between rp.first and rp.last), ${run})`;

/** The keys of an event `e`, as a SQL array; a key whose value is missing is left out. */
export const KEYS_SQL = (e: string): string => `array_remove(array[
  'run:' || ${RUN_OF(e)},
  'delegation:' || ${e}.under_delegation,
  case when ${e}.type = 'claimed' then 'claim-run:' || (${e}.data ->> 'run') end,
  case when ${e}.type in ('held', 'claimed', 'released') then 'holder:' || (${e}.data ->> 'userId') end,
  case when ${e}.type = 'timed' then 'timed:' || (${e}.data ->> 'userId') end,
  case when ${e}.type = 'timed' then 'timed:' || (${e}.data ->> 'userId') || ':' || (${e}.data ->> 'day') end,
  case when ${e}.type = 'timed' then 'timed-day:' || (${e}.data ->> 'day') end,
  case when ${e}.type = 'moved' and ${e}.data ->> 'class' = 'done' then 'done' end,
  case when ${e}.type = 'aligned' then 'against:' || (${e}.data -> 'line' ->> 'record') end,
  'hour:' || to_char(${e}.at at time zone 'UTC', 'YYYY-MM-DD"T"HH24')
], null)`;

const FILE = `insert into event_keys (org_id, key, position, at, item_id)
  select e.org_id, k, e.position, e.at, e.item_id from item_events e cross join unnest(${KEYS_SQL('e')}) k`;

export const eventKeys: Model = {
  name: 'event-keys',
  version: 1,
  async fold(tx, from, to) {
    await tx.query(`${FILE} where e.position > $1 and e.position <= $2 on conflict do nothing`, [from, to]);
  },
  async rebuild(tx, at) {
    await tx.query('delete from event_keys');
    await tx.query(`${FILE} where e.position <= $1`, [at]);
  },
};

/**
 * The events filed under a key, or under any of several when `many`, as a
 * table of (item_id, position, at) to join the log on its position and
 * time: the kept rows, and the events after them that no worker filed yet.
 * `org` and `key` are SQL: a parameter or an expression.
 */
export function keyed(org: string, key: string, many = false): string {
  const match = many ? `key = any(${key})` : `key = ${key}`;
  const tail = many ? `${KEYS_SQL('t')} && ${key}` : `${key} = any(${KEYS_SQL('t')})`;
  return `(select item_id, position, at from event_keys where org_id = ${org} and ${match} and ${keptSql(eventKeys)}
    union all select t.item_id, t.position, t.at from item_events t where t.org_id = ${org} and ${tailSql(eventKeys, 't.position')} and ${tail})`;
}

/**
 * The event a keyed row `k` points at, as `e`, read by its position and
 * time, so one month's piece is read. The fence keeps the planner from
 * turning the lookup into a scan of the log.
 */
export const eventOf = (k: string, e: string): string => `cross join lateral (select * from item_events where position = ${k}.position and at = ${k}.at offset 0) ${e}`;

/** The run an event `e` belongs to, as `<as>.run`: a join to put after the event's own. */
export const runOfEvent = (e: string, as: string, run?: string): string => `cross join lateral (select ${RUN_OF(e, run)} as run) ${as}`;

/** The keys of the runs in a SQL array of run ids, as an array to pass `keyed` with `many`. */
export const runKeys = (ids: string): string => `array(select 'run:' || x from unnest(${ids}::text[]) x)`;

/** The run an event `e` works for: the one it was written under, or, for a claim the hub made for a run, the run it names. */
export const WORKS_FOR = (e: string): string => `coalesce(${e}.run, case when ${e}.type = 'claimed' then ${e}.data ->> 'run' end)`;

/**
 * The keys of what a run did and of each claim made for it, for one run id
 * in SQL or, when `many`, an array of them; pass it to `keyed` with `many`.
 * The hub claims an item for the run a Start opened or a commit names, and
 * writes that claim under no run, so `runKeys` alone misses it. A claim a
 * run made itself is under both keys and is read twice.
 */
export const workKeys = (ids: string, many = false): string => (many ? `array(select y || x from unnest(${ids}::text[]) x cross join unnest(array['run:', 'claim-run:']) y)` : `array['run:' || ${ids}, 'claim-run:' || ${ids}]`);

/** The keys of every hour in [`from`, `to`) (SQL timestamps), as an array to pass `keyed` with `many`: the events of a span of time. */
export const hourKeys = (from: string, to: string): string =>
  `array(select 'hour:' || to_char(h at time zone 'UTC', 'YYYY-MM-DD"T"HH24') from generate_series(date_trunc('hour', ${from}, 'UTC'), ${to} - interval '1 microsecond', interval '1 hour') h)`;
