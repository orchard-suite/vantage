/**
 * The weeks a person kept something up (VAN-5101), looked at as each ends
 * and kept for good: the desk each weekday ended with, and whether every
 * diagram of theirs still matched the real thing.
 */
import type { Db } from '../db/db.ts';
import { clockIn } from '../day.ts';
import { addDays, mondayOf, weekdayOf } from './days.ts';
import type { Kept, Someone } from './keep.ts';

/** What on an Inbox waits for its person's own answer; the rest is news. */
const WAITS = ['ruling', 'choice', 'step', 'person'];

/** Each week every weekday of which ended with nothing left waiting, and in which the person answered something. */
const CLEAR = `with d as (select g::date as day, (g::date + 1)::timestamp at time zone $2 as shut from generate_series((select date_trunc('week', min(opened_at) at time zone $2) from card_lives where user_id = $1), now() at time zone $2, interval '1 day') as g where extract(isodow from g) <= 5),
  e as (select date_trunc('week', d.day)::date as week, d.shut, exists (select 1 from card_lives c where c.user_id = $1 and c.need = any($3::text[]) and c.opened_at < d.shut and (c.gone_at is null or c.gone_at >= d.shut)) as held from d where d.shut <= now())
  select week::text as thing, max(shut) as at from e group by week
    having count(*) = 5 and not bool_or(held) and exists (select 1 from card_lives c where c.user_id = $1 and c.fate = 'you' and c.gone_at < max(e.shut) and c.gone_at >= max(e.shut) - interval '5 days')`;

/** The person's diagrams that are tied to a real thing, and how many of them say something else now. */
const TIED = `select count(*)::int as n, count(*) filter (where (r.counts->>'declaredNotObserved')::int + (r.counts->>'observedNotDeclared')::int + (r.counts->>'factMismatch')::int > 0)::int as off
  from documents d join drift_reports r on r.document_id = d.id and r.version_id = d.head_version_id where d.org_id = $1 and d.created_by = $2 and d.form = 'diagram' and jsonb_typeof(to_jsonb(d.bind_sources)) = 'array' and jsonb_array_length(to_jsonb(d.bind_sources)) > 0`;

export const clearWeeks = async (db: Db, who: Someone): Promise<Kept[]> => (await db.query<{ thing: string; at: Date }>(CLEAR, [who.id, who.zone, WAITS])).map((w) => ({ deed: 'clear-week', ...w, day: addDays(w.thing, 4) }));

/**
 * Looks at the person's diagrams now, and at what the last look of a week
 * that ended said: a week counts when that look found every one of them true.
 */
export async function trueWeek(db: Db, who: Someone, now = new Date()): Promise<Kept[]> {
  const today = clockIn(who.zone, now).day;
  const week = mondayOf(today);
  const before = await db.query<{ thing: string; at: Date }>("select thing, at from badge_deeds where user_id = $1 and deed = 'true-look' and thing < $2", [who.id, week]);
  // The weekend is too late to say how a week went.
  if (weekdayOf(today) < 5) {
    const [tied] = await db.query<{ n: number; off: number }>(TIED, [who.orgId, who.id]);
    await db.query("delete from badge_deeds where user_id = $1 and deed = 'true-look' and thing = $2", [who.id, week]);
    if (tied && tied.n && !tied.off) {
      await db.query("insert into badge_deeds (org_id, user_id, deed, thing, at, day, source) values ($1, $2, 'true-look', $3, $4, $5, 'look')", [who.orgId, who.id, week, now, today]);
    }
  }
  return before.map((b) => ({ deed: 'true-week', thing: b.thing, at: b.at }));
}
