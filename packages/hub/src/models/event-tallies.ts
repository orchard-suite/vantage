/**
 * The log counted by the hour (VAN-3123): how many events of each type each
 * kind of actor wrote to each kind of item, the size of their data, and the
 * earliest time among them. The census, the admin pages, and the start of
 * an organization's log read these rows and never count the log itself
 * (VAN-3122).
 */
import type { Model } from './model.ts';
import { keptSql, reachSql } from './model.ts';

/** The hour of an event, the same in every session's zone. */
const HOUR = "date_trunc('hour', at, 'UTC')";
const COUNT = `select org_id, ${HOUR} as hour, kind_id, type, actor_kind, count(*) as n, coalesce(sum(octet_length(data::text)), 0) as bytes, min(at) as first_at from item_events`;
const GROUP = 'group by org_id, 2, kind_id, type, actor_kind';
const ADD = `insert into event_tallies (org_id, hour, kind_id, type, actor_kind, n, bytes, first_at)`;
const MERGE = `on conflict (org_id, hour, kind_id, type, actor_kind) do update set n = event_tallies.n + excluded.n, bytes = event_tallies.bytes + excluded.bytes, first_at = least(event_tallies.first_at, excluded.first_at)`;

export const eventTallies: Model = {
  name: 'event-tallies',
  version: 1,
  async fold(tx, from, to) {
    await tx.query(`${ADD} ${COUNT} where position > $1 and position <= $2 ${GROUP} ${MERGE}`, [from, to]);
  },
  async rebuild(tx, at) {
    await tx.query('delete from event_tallies');
    await tx.query(`${ADD} ${COUNT} where position <= $1 ${GROUP}`, [at]);
  },
};

/**
 * The tallies as a table, of one organization when `org` is given (SQL: a
 * parameter or an expression): the kept rows, and the events after them
 * counted as they stand. An hour may then appear twice; a reader sums.
 */
export function tallies(org?: string): string {
  const of = org ? `org_id = ${org} and ` : '';
  return `(select org_id, hour, kind_id, type, actor_kind, n, bytes, first_at from event_tallies where ${of}${keptSql(eventTallies)}
    union all ${COUNT} where ${of}position > ${reachSql(eventTallies)} ${GROUP})`;
}

/** When an organization's log starts, as SQL (`org` is SQL): its earliest event's time, or null when it has none. */
export function firstAt(org: string): string {
  return `(select min(t.first_at) from ${tallies(org)} t)`;
}
