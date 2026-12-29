/**
 * An act that fails again and again is a problem, kept from its first bad
 * day until it works again. One call that fails is not: a problem needs
 * several fails and a real share of the calls, or several people it failed
 * for. Admins read each on its own page, and see what the app's version was
 * when it began.
 */
import type { AppContext } from '../../context.ts';
import { randomId } from '../../crypto.ts';
import { dayOf } from '../../day.ts';
import type { Db } from '../../db/db.ts';

export interface Problem {
  readonly id: string;
  readonly app: string;
  readonly act: string;
  readonly kind: string;
  readonly state: 'open' | 'fixing' | 'closed';
  /** The app's version when it began, and the one it worked with before that. */
  readonly version: number | null;
  readonly before: number | null;
  readonly beganAt: Date;
  readonly lastAt: Date;
  readonly closedAt: Date | null;
  readonly note: string | null;
}
interface Row {
  readonly id: string;
  readonly app: string;
  readonly act: string;
  readonly kind: string;
  readonly state: Problem['state'];
  readonly version: number | null;
  readonly before: number | null;
  readonly began_at: Date;
  readonly last_at: Date;
  readonly closed_at: Date | null;
  readonly note: string | null;
}
const COLUMNS = 'id, app, act, kind, state, version, before, began_at, last_at, closed_at, note';
const fromRow = (r: Row): Problem => ({ id: r.id, app: r.app, act: r.act, kind: r.kind, state: r.state, version: r.version, before: r.before, beganAt: new Date(r.began_at), lastAt: new Date(r.last_at), closedAt: r.closed_at ? new Date(r.closed_at) : null, note: r.note });

/** The problems open now, the oldest last. */
export const openProblems = async (db: Db, orgId: string): Promise<Problem[]> => (await db.query<Row>(`select ${COLUMNS} from sprout_problems where org_id = $1 and state <> 'closed' order by began_at desc`, [orgId])).map(fromRow);
/** Problems that closed since a time, the newest first. */
export const closedProblems = async (db: Db, orgId: string, since: Date): Promise<Problem[]> => (await db.query<Row>(`select ${COLUMNS} from sprout_problems where org_id = $1 and state = 'closed' and closed_at >= $2 order by closed_at desc limit 50`, [orgId, since])).map(fromRow);
export const problemOf = async (db: Db, orgId: string, id: string): Promise<Problem | undefined> => (await db.query<Row>(`select ${COLUMNS} from sprout_problems where org_id = $1 and id = $2`, [orgId, id])).map(fromRow)[0];

/** One act's day: its calls, in chats and in jobs, and how many failed. */
export interface ActDay {
  readonly day: string;
  readonly calls: number;
  readonly fails: number;
}

const DAY_MS = 86_400_000;
/** Fewest fails, and the least share of an act's calls, that make a problem in a week; or this many people it failed for, where it does not work well. */
const FAILS = 5;
const SHARE = 0.05;
const PEOPLE = 3;
/** A day this good ends the run of bad days a problem is dated from. */
const WELL = 0.02;

/** The first bad day of the run that reaches today: back over days it was not called, until a day it worked. */
export function runBegan(days: readonly ActDay[]): string | undefined {
  let began: string | undefined;
  for (const d of [...days].sort((a, b) => (a.day < b.day ? 1 : -1))) {
    if (!d.calls) continue;
    if (d.fails / d.calls < WELL) break;
    if (d.fails) began = d.day;
  }
  return began;
}

/** Opens a problem for each act that fails too much and has none open. Runs after answers with failed calls are counted. */
export async function noteProblems(ctx: Pick<AppContext, 'db' | 'log'>, orgId: string, now = new Date()): Promise<void> {
  const week = new Date(now.getTime() - 7 * DAY_MS);
  const bad = await ctx.db.query<{ app: string; act: string; n: number; people: number; kind: string; last: Date }>(
    `select f.app, f.act, count(*)::int as n, count(distinct f.user_id)::int as people, mode() within group (order by f.kind) as kind, max(f.at) as last
       from sprout_tool_fails f where f.org_id = $1 and f.at >= $2
         and not exists (select 1 from sprout_problems p where p.org_id = $1 and p.app = f.app and p.act = f.act and (p.state <> 'closed' or f.at <= p.closed_at))
      group by f.app, f.act having count(*) >= ${FAILS} or count(distinct f.user_id) >= ${PEOPLE}`,
    [orgId, week],
  );
  for (const b of bad) {
    const days = await actDays(ctx.db, orgId, b.app, b.act, dayOf(new Date(now.getTime() - 60 * DAY_MS)));
    const last7 = days.filter((d) => d.day >= dayOf(week));
    const calls = last7.reduce((n, d) => n + d.calls, 0);
    if (!calls ? b.people < PEOPLE : b.n / calls < (b.people < PEOPLE ? SHARE : WELL)) continue;
    const began = runBegan(days) ?? dayOf(new Date(b.last));
    const versions = await ctx.db.query<{ version: number; at: Date }>('select version, at from tool_switch_events where org_id = $1 and template = $2 and is_on order by position desc limit 20', [orgId, b.app]);
    const first = await ctx.db.query<{ at: Date; version: number | null }>("select at, version from sprout_tool_fails where org_id = $1 and app = $2 and act = $3 and at >= ($4::date - 1) order by at", [orgId, b.app, b.act, began]);
    const start = first.find((f) => dayOf(new Date(f.at)) >= began) ?? first.at(-1);
    const version = start?.version ?? null;
    // Only a version turned on just before it began is one that may have caused it.
    const turned = versions.find((v) => v.version === version);
    const near = turned && start && new Date(start.at).getTime() - new Date(turned.at).getTime() < 3 * DAY_MS && new Date(turned.at) <= new Date(start.at);
    const before = near ? (versions.find((v) => new Date(v.at) < new Date(turned.at) && v.version !== version)?.version ?? null) : null;
    await ctx.db.query(
      `insert into sprout_problems (id, org_id, app, act, kind, version, before, began_at, last_at) values ($1, $2, $3, $4, $5, $6, $7, $8, $9) on conflict do nothing`,
      [`prb_${randomId()}`, orgId, b.app, b.act, b.kind, version, before, start?.at ?? b.last, b.last],
    );
    ctx.log.info('sprout.problem.opened', { orgId, app: b.app, act: b.act, kind: b.kind });
  }
  await ctx.db.query('update sprout_problems p set last_at = f.at from (select app, act, max(at) as at from sprout_tool_fails where org_id = $1 and at >= $2 group by app, act) f where p.org_id = $1 and p.app = f.app and p.act = f.act and p.state <> $3 and f.at > p.last_at', [orgId, week, 'closed']);
}

/** One act's days since a day, in chats and jobs together. */
export async function actDays(db: Db, orgId: string, app: string, act: string, since: string): Promise<ActDay[]> {
  return db.query<ActDay>("select to_char(day, 'YYYY-MM-DD') as day, sum(n)::int as calls, sum(total)::int as fails from sprout_day_counts where org_id = $1 and what in ('act', 'job-act') and key = $2 and day >= $3::date group by day order by day", [orgId, `${app}/${act}`, since]);
}

/** Closes each problem whose act works again: ten calls and three days with no fail, or two weeks with none at all. Answers the organizations with one that closed. */
export async function closeProblems(ctx: Pick<AppContext, 'db' | 'log'>, now = new Date()): Promise<number> {
  const rows = await ctx.db.query<{ id: string }>(
    `update sprout_problems p set state = 'closed', closed_at = $1::timestamptz, note = coalesce(note, 'It works again.')
      where state <> 'closed' and (last_at < $1::timestamptz - interval '14 days' or (last_at < $1::timestamptz - interval '3 days' and
        (select coalesce(sum(c.n), 0) from sprout_day_counts c where c.org_id = p.org_id and c.what in ('act', 'job-act') and c.key = p.app || '/' || p.act and c.day > (p.last_at at time zone 'UTC')::date) >= 10))
     returning id`,
    [now],
  );
  if (rows.length) ctx.log.info('sprout.problem.closed', { n: rows.length });
  return rows.length;
}

/** Days a failed call is kept: a quarter, and room to compare it. */
const FAIL_DAYS = 100;

/** Lets go of the oldest failed calls once no page reads that far back. Ids grow with time, so it looks at the oldest alone. */
export async function dropOldFails(db: Db): Promise<void> {
  await db.query('delete from sprout_tool_fails where id = any(array(select id from sprout_tool_fails order by id limit 500)) and at < now() - make_interval(days => $1)', [FAIL_DAYS]);
}
