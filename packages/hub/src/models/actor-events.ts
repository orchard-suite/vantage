/**
 * What each person and their agents did (VAN-3123): one row for each event
 * a person wrote, by position, so the Desk's timeline finds a person's
 * newest events and then reads only those from the log, by position, never
 * the log across items (VAN-3122).
 */
import type { Model } from './model.ts';
import { keptSql, reachSql } from './model.ts';

const COLUMNS = 'position, org_id, actor_id, at, type';
const KEEP = `insert into actor_events (${COLUMNS}) select ${COLUMNS} from item_events e where e.actor_id is not null`;

export const actorEvents: Model = {
  name: 'actor-events',
  version: 1,
  async fold(tx, from, to) {
    await tx.query(`${KEEP} and e.position > $1 and e.position <= $2 on conflict do nothing`, [from, to]);
  },
  async rebuild(tx, at) {
    await tx.query('delete from actor_events');
    await tx.query(`${KEEP} and e.position <= $1`, [at]);
  },
};

/**
 * One person's events as a table: the kept rows and the events after them
 * that no worker kept yet, so a read is exact at once. `org` and `actor`
 * are SQL: parameters or expressions.
 */
export function actorRows(org: string, actor: string): string {
  return `(select ${COLUMNS} from actor_events where org_id = ${org} and actor_id = ${actor} and ${keptSql(actorEvents)}
    union all select ${COLUMNS} from item_events e where e.org_id = ${org} and e.position > ${reachSql(actorEvents)} and e.actor_id = ${actor})`;
}
