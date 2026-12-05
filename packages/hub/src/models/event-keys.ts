/**
 * Where to find the events a question across items asks for (VAN-3122,
 * VAN-3123). The log is read by item or by position; this model files each
 * event under the keys it is found by, so a question like "what did this run
 * do" reads its keys and then the log by position, one month's piece each.
 *
 * The keys, by what an event is:
 * - `run:<run>`: written by a run.
 * - `delegation:<id>`: written under a standing delegation.
 * - `claim-run:<run>`: a claim made for a run.
 * - `holder:<user>`: a hold, claim, or release for a person.
 * - `timed:<user>`, `timed:<user>:<day>`, and `timed-day:<day>`: a time entry, by its person and the day it names.
 * - `done`: a move into a done state.
 * - `hour:<YYYY-MM-DDTHH>`: every event, by the hour it happened in UTC, so a day is read in any zone.
 */
import type { Model } from './model.ts';
import { keptSql, reachSql } from './model.ts';

/** The keys of an event `e`, as a SQL array; a key whose value is missing is left out. */
export const KEYS_SQL = (e: string): string => `array_remove(array[
  'run:' || ${e}.run,
  'delegation:' || ${e}.under_delegation,
  case when ${e}.type = 'claimed' then 'claim-run:' || (${e}.data ->> 'run') end,
  case when ${e}.type in ('held', 'claimed', 'released') then 'holder:' || (${e}.data ->> 'userId') end,
  case when ${e}.type = 'timed' then 'timed:' || (${e}.data ->> 'userId') end,
  case when ${e}.type = 'timed' then 'timed:' || (${e}.data ->> 'userId') || ':' || (${e}.data ->> 'day') end,
  case when ${e}.type = 'timed' then 'timed-day:' || (${e}.data ->> 'day') end,
  case when ${e}.type = 'moved' and ${e}.data ->> 'class' = 'done' then 'done' end,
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
    union all select t.item_id, t.position, t.at from item_events t where t.org_id = ${org} and t.position > ${reachSql(eventKeys)} and ${tail})`;
}

/**
 * The event a keyed row `k` points at, as `e`, read by its position and
 * time, so one month's piece is read. The fence keeps the planner from
 * turning the lookup into a scan of the log.
 */
export const eventOf = (k: string, e: string): string => `cross join lateral (select * from item_events where position = ${k}.position and at = ${k}.at offset 0) ${e}`;

/** The keys of the runs in a SQL array of run ids, as an array to pass `keyed` with `many`. */
export const runKeys = (ids: string): string => `array(select 'run:' || x from unnest(${ids}::text[]) x)`;

/** The keys of every hour in [`from`, `to`) (SQL timestamps), as an array to pass `keyed` with `many`: the events of a span of time. */
export const hourKeys = (from: string, to: string): string =>
  `array(select 'hour:' || to_char(h at time zone 'UTC', 'YYYY-MM-DD"T"HH24') from generate_series(date_trunc('hour', ${from}, 'UTC'), ${to} - interval '1 microsecond', interval '1 hour') h)`;
