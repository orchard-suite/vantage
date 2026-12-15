/**
 * When an item last entered each stage of each kind (VAN-3179 point 8): a
 * stage is entered when an item is made in it, moves into it, is restated
 * into it, or comes into it from another kind. A space's unused setup reads
 * these rows to find the stages nobody entered, and never searches the log
 * (VAN-3122, VAN-3123).
 */
import type { Model } from './model.ts';
import { keptSql, reachSql } from './model.ts';

const ENTERS = "type in ('created', 'moved', 'restated', 'rekinded')";
/** The kind and the stage an event entered: a rekinded event enters a stage of the kind it came to. */
const ENTERED = "case when type = 'rekinded' then data ->> 'kindId' else kind_id end as kind_id, coalesce(data ->> 'to', data ->> 'state') as state";
const ADD = 'insert into stage_entries (kind_id, state, last_at)';
const MERGE = 'on conflict (kind_id, state) do update set last_at = greatest(stage_entries.last_at, excluded.last_at)';
const latest = (where: string): string => `select kind_id, state, max(at) as last_at from (select ${ENTERED}, at from item_events where ${where} and ${ENTERS}) e where kind_id is not null and state is not null group by 1, 2`;

export const stageEntries: Model = {
  name: 'stage-entries',
  version: 1,
  async fold(tx, from, to) {
    await tx.query(`${ADD} ${latest('position > $1 and position <= $2')} ${MERGE}`, [from, to]);
  },
  async rebuild(tx, at) {
    await tx.query('delete from stage_entries');
    await tx.query(`${ADD} ${latest('position <= $1')}`, [at]);
  },
};

/**
 * The stages of these kinds an item entered since a time, as a query of
 * `(kind_id, state)` (SQL: parameters or expressions for an organization,
 * the kinds as a text array, and the time): the kept rows, and the events
 * after them as they stand.
 */
export function enteredSince(org: string, kinds: string, since: string): string {
  return `(select kind_id, state from stage_entries where ${keptSql(stageEntries)} and kind_id = any(${kinds}) and last_at >= ${since}
    union select kind_id, state from (${latest(`org_id = ${org} and position > ${reachSql(stageEntries)} and at >= ${since}`)}) e where kind_id = any(${kinds}))`;
}
