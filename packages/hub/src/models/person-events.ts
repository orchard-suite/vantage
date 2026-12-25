/**
 * The events about each person (VAN-3123): one row for each event a person
 * or their agents wrote (`by`), each that asks them by name (`to`), and
 * each a run made for them (`for`), by position. A person's friction score
 * finds their events here and then reads only those from the log, by
 * position, never the log across items (VAN-3122).
 */
import type { Model } from './model.ts';
import { keptSql, reachSql } from './model.ts';

const COLUMNS = 'position, org_id, user_id, role, at, type';

/** Each person an event is about, and how, from the event aliased `e`. */
const WHO = `cross join lateral (
    select e.actor_id as user_id, 'by' as role where e.actor_id is not null
    union select t ->> 'id', 'to' from jsonb_array_elements(case when jsonb_typeof(e.data -> 'to') = 'array' then e.data -> 'to' else '[]'::jsonb end) t where t ->> 'kind' = 'user' and t ->> 'id' is not null
    union select e.data ->> 'userId', 'for' where e.data ->> 'userId' is not null
  ) w`;
const ROWS = `select e.position, e.org_id, w.user_id, w.role, e.at, e.type from item_events e ${WHO}`;
const KEEP = `insert into person_events (${COLUMNS}) ${ROWS}`;

export const personEvents: Model = {
  name: 'person-events',
  version: 1,
  async fold(tx, from, to) {
    await tx.query(`${KEEP} where e.position > $1 and e.position <= $2 on conflict do nothing`, [from, to]);
  },
  async rebuild(tx, at) {
    await tx.query('delete from person_events');
    await tx.query(`${KEEP} where e.position <= $1`, [at]);
  },
};

/** Rows of one organization that match `where`, a condition on the row's columns: the kept rows and the events after them that no worker kept yet, so a read is exact at once. */
function rowsWhere(org: string, where: string): string {
  return `(select ${COLUMNS} from person_events where org_id = ${org} and ${where} and ${keptSql(personEvents)}
    union all select * from (${ROWS} where e.org_id = ${org} and e.position > ${reachSql(personEvents)}) tail where ${where})`;
}

/** One person's events as a table. `org` and `user` are SQL: parameters or expressions. */
export const personRows = (org: string, user: string): string => rowsWhere(org, `user_id = ${user}`);

/** Every question and step asked of a person by name, in one organization, as a table. */
export const askedRows = (org: string): string => rowsWhere(org, `role = 'to' and type = 'asked'`);

/** Every claim and release a run made for a person, in one organization, as a table. */
export const runRows = (org: string): string => rowsWhere(org, `role = 'for' and type in ('claimed', 'released')`);
