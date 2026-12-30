/**
 * An app that fails in one way, again and again, is a problem, kept from
 * its first bad day until it works again. It is one problem however many of
 * its acts fail that way: they are listed on it, so one cause is never
 * several rows. One call that fails is no problem: an act needs several
 * fails and a real share of its calls, or several people it failed for.
 * Admins read each on its own page, and see what the app's version was when
 * it began.
 */
import type { AppContext } from '../../context.ts';
import { randomId } from '../../crypto.ts';
import { dayOf, timeZone } from '../../day.ts';
import type { Db } from '../../db/db.ts';

export interface Problem {
  readonly id: string;
  readonly app: string;
  /** How it fails (fail-kind.ts); an app has one open problem of each kind. */
  readonly kind: string;
  /** What fails that way, the most failed first when it was noted. */
  readonly acts: readonly string[];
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
  readonly kind: string;
  readonly acts: string[];
  readonly state: Problem['state'];
  readonly version: number | null;
  readonly before: number | null;
  readonly began_at: Date;
  readonly last_at: Date;
  readonly closed_at: Date | null;
  readonly note: string | null;
}
const COLUMNS = 'id, app, kind, acts, state, version, before, began_at, last_at, closed_at, note';
const fromRow = (r: Row): Problem => ({ id: r.id, app: r.app, kind: r.kind, acts: r.acts, state: r.state, version: r.version, before: r.before, beganAt: new Date(r.began_at), lastAt: new Date(r.last_at), closedAt: r.closed_at ? new Date(r.closed_at) : null, note: r.note });

/** The problems open now, the oldest last. */
export const openProblems = async (db: Db, orgId: string): Promise<Problem[]> => (await db.query<Row>(`select ${COLUMNS} from sprout_problems where org_id = $1 and state <> 'closed' order by began_at desc`, [orgId])).map(fromRow);
/** Problems that closed since a time, the newest first. */
export const closedProblems = async (db: Db, orgId: string, since: Date): Promise<Problem[]> => (await db.query<Row>(`select ${COLUMNS} from sprout_problems where org_id = $1 and state = 'closed' and closed_at >= $2 order by closed_at desc limit 50`, [orgId, since])).map(fromRow);
export const problemOf = async (db: Db, orgId: string, id: string): Promise<Problem | undefined> => (await db.query<Row>(`select ${COLUMNS} from sprout_problems where org_id = $1 and id = $2`, [orgId, id])).map(fromRow)[0];

/** A day of some acts: their calls, in chats and in jobs, and how many failed in the one way. */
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

interface Bad {
  readonly app: string;
  readonly act: string;
  readonly kind: string;
  readonly n: number;
  /** People it failed for in their own chats; a job's calls are nobody's. */
  readonly people: number;
  readonly last: Date;
  readonly calls: number;
}

/** Whether so many fails among so many calls are a problem. */
const isBad = (b: Pick<Bad, 'n' | 'people' | 'calls'>): boolean =>
  b.people >= PEOPLE ? b.n / Math.max(b.calls, b.n) >= WELL : b.n >= FAILS && b.calls > 0 && b.n / Math.max(b.calls, b.n) >= SHARE;

/** Rows by a name each has, in the order each name first came. */
export function grouped<T>(rows: readonly T[], of: (row: T) => string): Map<string, T[]> {
  const by = new Map<string, T[]>();
  for (const r of rows) by.set(of(r), [...(by.get(of(r)) ?? []), r]);
  return by;
}

/** The acts that fail too much, by app and by how they fail. An app that fails a little everywhere is bad as a whole. */
function badOnes(rows: readonly Bad[]): Bad[][] {
  const by = grouped(rows, (b) => `${b.app}/${b.kind}`);
  return [...by.values()].flatMap((all) => {
    const acts = all.filter(isBad);
    const whole = { n: all.reduce((n, b) => n + b.n, 0), calls: all.reduce((n, b) => n + b.calls, 0), people: 0 };
    return acts.length ? [acts] : isBad(whole) ? [all] : [];
  });
}

/** When a problem's run of bad days began, with the app's version then and the one it worked with before; never before the last one like it closed. */
async function beginning(db: Db, orgId: string, it: Pick<Problem, 'app' | 'kind' | 'acts'>, now: Date): Promise<Pick<Problem, 'version' | 'before'> & { readonly at: Date } | undefined> {
  const { app, kind, acts } = it;
  const closed = (await db.query<{ at: Date | null }>("select max(closed_at) as at from sprout_problems where org_id = $1 and app = $2 and kind = $3 and state = 'closed'", [orgId, app, kind]))[0]?.at;
  const back = new Date(Math.max(now.getTime() - 60 * DAY_MS, closed ? new Date(closed).getTime() : 0));
  const began = runBegan(await actDays(db, orgId, it, dayOf(back)));
  if (!began) return undefined;
  const fails = await db.query<{ at: Date; version: number | null }>('select at, version from sprout_tool_fails where org_id = $1 and app = $2 and kind = $3 and act = any($4::text[]) and at >= ($5::date - 1) and at > $6 order by at', [orgId, app, kind, acts, began, back]);
  const start = fails.find((f) => dayOf(new Date(f.at)) >= began);
  if (!start) return undefined;
  const at = new Date(start.at);
  const versions = await db.query<{ version: number; at: Date }>('select version, at from tool_switch_events where org_id = $1 and template = $2 and is_on order by position desc limit 20', [orgId, app]);
  // Only a version turned on just before it began is one that may have caused it.
  const turned = versions.find((v) => v.version === start.version);
  const near = turned && at.getTime() - new Date(turned.at).getTime() < 3 * DAY_MS && new Date(turned.at) <= at;
  const before = near ? (versions.find((v) => new Date(v.at) < new Date(turned.at) && v.version !== start.version)?.version ?? null) : null;
  return { at, version: start.version, before };
}

/** Opens a problem for each way an app fails too much, and adds to an open one what now fails that way too, dated from the first of it: an older fail may be read after a newer one. Runs after answers with failed calls are counted. */
export async function noteProblems(ctx: Pick<AppContext, 'db' | 'log'>, orgId: string, now = new Date()): Promise<void> {
  const week = new Date(now.getTime() - 7 * DAY_MS);
  const rows = await ctx.db.query<Bad>(
    `select f.app, f.act, f.kind, f.n, f.people, f.last, coalesce(c.calls, 0)::int as calls
       from (select f.app, f.act, f.kind, count(*)::int as n, count(distinct f.user_id) filter (where not f.job)::int as people, max(f.at) as last
               from sprout_tool_fails f where f.org_id = $1 and f.at >= $2
                and not exists (select 1 from sprout_problems p where p.org_id = $1 and p.app = f.app and p.kind = f.kind and p.state = 'closed' and f.at <= p.closed_at)
              group by f.app, f.act, f.kind) f
       left join (select key, sum(n) as calls from sprout_day_counts where org_id = $1 and what in ('act', 'job-act') and day >= $3::date group by key) c on c.key = f.app || '/' || f.act
      order by f.n desc, f.app, f.act`,
    [orgId, week, dayOf(week)],
  );
  const open = await openProblems(ctx.db, orgId);
  for (const bad of badOnes(rows)) {
    const { app, kind } = bad[0]!;
    const acts = bad.map((b) => b.act);
    const is = open.find((p) => p.app === app && p.kind === kind);
    if (is) {
      const more = acts.filter((a) => !is.acts.includes(a));
      // Whoever is on it took on what failed then, so one that grew waits on an admin again.
      if (more.length) await ctx.db.query("update sprout_problems set acts = acts || $3::text[], state = 'open' where org_id = $1 and id = $2 and state <> 'closed'", [orgId, is.id, more]);
      const start = await beginning(ctx.db, orgId, { app, kind, acts: [...is.acts, ...more] }, now);
      if (start && start.at < is.beganAt) await ctx.db.query("update sprout_problems set began_at = $3, version = $4, before = $5 where org_id = $1 and id = $2 and state <> 'closed'", [orgId, is.id, start.at, start.version, start.before]);
      continue;
    }
    const last = new Date(Math.max(...bad.map((b) => +new Date(b.last))));
    const start = await beginning(ctx.db, orgId, { app, kind, acts }, now);
    await ctx.db.query(
      `insert into sprout_problems (id, org_id, app, kind, acts, version, before, began_at, last_at) values ($1, $2, $3, $4, $5, $6, $7, $8, $9) on conflict do nothing`,
      [`prb_${randomId()}`, orgId, app, kind, acts, start?.version ?? null, start?.before ?? null, start?.at ?? last, last],
    );
    ctx.log.info('sprout.problem.opened', { orgId, app, kind, acts: acts.length });
  }
  await ctx.db.query("update sprout_problems p set last_at = f.at from (select p.id, max(f.at) as at from sprout_problems p join sprout_tool_fails f on f.org_id = p.org_id and f.app = p.app and f.kind = p.kind and f.act = any(p.acts) where p.org_id = $1 and p.state <> 'closed' and f.at >= $2 group by p.id) f where p.id = f.id and f.at > p.last_at", [orgId, week]);
}

/** The days of a problem's acts since a day, in chats and jobs together: every call of them, and the fails of its kind. */
export async function actDays(db: Db, orgId: string, it: Pick<Problem, 'app' | 'kind' | 'acts'>, since: string): Promise<ActDay[]> {
  return db.query<ActDay>(
    `select to_char(day, 'YYYY-MM-DD') as day, greatest(c.calls, f.fails, 0)::int as calls, coalesce(f.fails, 0)::int as fails
       from (select day, sum(n) as calls from sprout_day_counts where org_id = $1 and what in ('act', 'job-act') and key = any($2::text[]) and day >= $6::date group by day) c
       full join (select (at at time zone $7)::date as day, count(*) as fails from sprout_tool_fails where org_id = $1 and app = $3 and kind = $4 and act = any($5::text[]) and (at at time zone $7)::date >= $6::date group by 1) f using (day) order by 1`,
    [orgId, it.acts.map((a) => `${it.app}/${a}`), it.app, it.kind, it.acts, since, timeZone()],
  );
}

/** Closes each problem whose acts work again: ten calls and three days with no fail, a busy one whose last three days went well, or two weeks with none at all. Answers how many closed. */
export async function closeProblems(ctx: Pick<AppContext, 'db' | 'log'>, now = new Date()): Promise<number> {
  const calls = (since: string): string => `(select coalesce(sum(c.n), 0) from sprout_day_counts c where c.org_id = p.org_id and c.what in ('act', 'job-act') and c.key in (select p.app || '/' || a from unnest(p.acts) a) and c.day > ${since})`;
  const rows = await ctx.db.query<{ id: string }>(
    `update sprout_problems p set state = 'closed', closed_at = $1::timestamptz, note = coalesce(note, 'It works again.')
      where state <> 'closed' and (last_at < $1::timestamptz - interval '14 days'
         or (last_at < $1::timestamptz - interval '3 days' and ${calls("(p.last_at at time zone 'UTC')::date")} >= 10)
         or (began_at < $1::timestamptz - interval '3 days' and ${calls("($1::timestamptz at time zone 'UTC')::date - 3")} >= 10
             and (select count(*) from sprout_tool_fails f where f.org_id = p.org_id and f.app = p.app and f.kind = p.kind and f.act = any(p.acts) and f.at > $1::timestamptz - interval '3 days') < ${WELL} * ${calls("($1::timestamptz at time zone 'UTC')::date - 3")}))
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
