/**
 * Time in the daily counts (VAN-3095, VAN-3081): the `time` fact, hours by
 * person, item or category, and scope, on the day the time names, which is
 * not the day it was written. The newest entry of each slot counts; a slot
 * taken back counts nothing.
 */
import type { Db } from '../db/db.ts';
import { eventOf, keyed } from '../models/event-keys.ts';

const COLS = 'insert into work_facts (org_id, day, fact, workspace_id, scope, item_id, user_id, agent_id, size, ref, value, unit, kind_id)';
const SCOPE = 'coalesce(i.scope, (select w.scope from workspaces w where w.id = i.workspace_id))';

/** The keys of the time entries that name each day in [$2, $3). */
const TIMED_ON = "array(select 'timed-day:' || to_char(d, 'YYYY-MM-DD') from generate_series($2::text::date, $3::text::date - 1, interval '1 day') d)";

/** Time on items in the days [$2, $3). */
const ON_ITEMS = `${COLS} select $1, (t.data ->> 'day')::date, 'time', i.workspace_id, ${SCOPE}, i.id, t.data ->> 'userId', null::text, i.labels ->> 'size', i.id, (t.data ->> 'hours')::double precision, 'h', i.kind_id
  from (select distinct on (e.item_id, e.data ->> 'userId', e.data ->> 'day') e.item_id, e.data from ${keyed('$1', TIMED_ON, true)} dk ${eventOf('dk', 'e')}
         where e.data ->> 'day' >= $2 and e.data ->> 'day' < $3
         order by e.item_id, e.data ->> 'userId', e.data ->> 'day', e.position desc) t
  join items i on i.id = t.item_id where (t.data ->> 'hours')::double precision > 0`;

/** Time off items in the days [$2, $3): no workspace, the program it is against as its scope, the category as its ref. */
const OFF_ITEMS = `${COLS} select $1, t.day, 'time', null::text, t.scope, null::text, t.user_id, null::text, null::text, t.category, t.hours, 'h', null::text
  from (select distinct on (user_id, day, category, coalesce(scope, '')) user_id, day, category, scope, hours from time_log
         where org_id = $1 and day >= $2::date and day < $3::date order by user_id, day, category, coalesce(scope, ''), position desc) t
  where t.hours > 0`;

/** Counts the time of the days [from, to). Call inside a transaction that deleted those days' time rows. */
export async function countTime(tx: Db, orgId: string, from: string, to: string): Promise<void> {
  await tx.query(ON_ITEMS, [orgId, from, to]);
  await tx.query(OFF_ITEMS, [orgId, from, to]);
}

const next = (day: string): string => new Date(Date.parse(`${day}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10);

/**
 * Holds these days' facts until the transaction ends, in day order, so a
 * count of a day never interleaves with another count of the same day and
 * a count of other days never waits on it.
 */
export async function holdDays(tx: Db, orgId: string, days: readonly string[]): Promise<void> {
  if (days.length) await tx.query("select pg_advisory_xact_lock(hashtext('vantage.facts.' || $1 || '.' || d)) from unnest($2::text[]) as d order by d", [orgId, [...new Set(days)].sort()]);
}

/** Counts the time of these days again, holding only those days. */
export async function recountTime(db: Db, orgId: string, days: readonly string[]): Promise<void> {
  await db.transaction(async (tx) => {
    await holdDays(tx, orgId, days);
    for (const day of new Set(days)) {
      await tx.query("delete from work_facts where org_id = $1 and day = $2::date and fact = 'time'", [orgId, day]);
      await countTime(tx, orgId, day, next(day));
    }
  });
}

/** The days time events written after a position name, so a refresh recounts them beside the days they were written on. */
export const TIMED_DAYS = "select distinct data ->> 'day' as day from item_events where org_id = $1 and position > $2 and position <= $3 and type = 'timed'";
