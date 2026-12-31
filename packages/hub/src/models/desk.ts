/**
 * Each person's Desk and open work as a read model (VAN-3123). The Desk is
 * folded from the person's work, mentions, records, conflicts, approvals,
 * and the day, so a worker builds it, and a page reads the row. The feed's
 * fold builds nothing itself: it marks wanted each person whose row a
 * stretch can change (one an event concerns, or whose row read an item the
 * stretch touched), so a burst of changes to one person is one build. The
 * sources off the feed mark them too: a comment marks whom it mentions
 * (mentions.ts), and a pass marks an organization's rows when its records,
 * conflicts, approvals, or access moved. A row ages too: it names when a
 * mention on it leaves the Desk or the day turns, and is built again then.
 * A person is built only once they have read their Desk.
 */
import type { AppContext } from '../context.ts';
import { channelName, type Db } from '../db/db.ts';
import type { Logger } from '../log.ts';
import type { Principal } from '../auth/principal.ts';
import { memberTeams, userById } from '../auth/identity.ts';
import { dayStart } from '../day.ts';
import { deskParts } from '../desk/read.ts';
import { MENTION_DAYS } from '../desk/read.ts';
import { deskQueue } from '../desk/queue.ts';
import { keepCards } from '../friction/cards.ts';
import { PERSON_CHANNEL_PREFIX } from '../tracking/store.ts';
import { CONCERNS } from '../tracking/concerns.ts';
import { heldJson } from '../desk/held.ts';
import { WORK_CHANNEL } from '../db/tell.ts';
import { positionOf, type Model } from './model.ts';

export const DESK_MODEL = 'desks';

/** The most people one worker builds in a pass. */
const BUILD_BATCH = 8;
/** A build a worker took and never finished is taken again after this long. */
const LEASE_SECONDS = 60;
/** The least time between two reads of each organization's sources off the feed for a move: a write to one tells the worker (db/tell.ts). */
export const MARKS_MS = 5_000;

/** The people a stretch can change the Desk of: those its events concern, and the members of a team they name. */
const PEOPLE = `
  select user_id from (${CONCERNS}) c where user_id is not null
  union
  select m.user_id from item_events e join item_named n on n.item_id = e.item_id and n.subject_kind = 'team' join team_members m on m.team_id = n.subject_id
   where e.position > $1 and e.position <= $2`;

const WANT = 'on conflict (user_id) do update set since = clock_timestamp(), taken = null, own = desk_wanted.own or excluded.own';

export const desks: Model = {
  name: DESK_MODEL,
  version: 13,
  async fold(tx, from, to) {
    // Whose row read an item the stretch touched: a weight, a question, or a row that moved.
    await tx.query(
      `with touched as (select coalesce(array_agg(distinct i.key), '{}') as keys from item_events e join item_rows i on i.id = e.item_id where e.position > $1 and e.position <= $2)
       insert into desk_wanted (user_id, org_id) select d.user_id, d.org_id from desk_rows d, touched t
        where d.user_id in (${PEOPLE}) or d.reads && t.keys ${WANT}`,
      [from, to],
    );
  },
  async rebuild(tx) {
    // Rows of the old shape are thrown away, and each of those people is built again; a reader with none meanwhile reads the sources.
    await tx.query(`insert into desk_wanted (user_id, org_id) select user_id, org_id from desk_rows ${WANT}`);
    await tx.query('delete from desk_rows');
    tx.tell(WORK_CHANNEL, 'wanted');
  },
};

/** Marks these people's rows wanted; `own` when it is their own change, which their next read waits for. */
export async function wantDesks(db: Db, orgId: string, userIds: readonly string[], own = false): Promise<void> {
  if (!userIds.length) return;
  await db.query(`insert into desk_wanted (user_id, org_id, own) select u, $1, $3 from unnest($2::text[]) u ${WANT}`, [orgId, [...new Set(userIds)], own]);
  db.tell(WORK_CHANNEL, 'wanted');
}

/** Marks wanted every row that read one of these items: a change to them off the feed. */
export async function wantReaders(db: Db, keys: readonly string[]): Promise<void> {
  if (!keys.length) return;
  await db.query(`insert into desk_wanted (user_id, org_id) select user_id, org_id from desk_rows where reads && $1::text[] ${WANT}`, [[...keys]]);
  db.tell(WORK_CHANNEL, 'wanted');
}

/** Marks every row of an organization wanted: a change off the feed that any of them can show. */
export async function wantOrgDesks(db: Db, orgId: string): Promise<void> {
  await db.query(`insert into desk_wanted (user_id, org_id) select user_id, org_id from desk_rows where org_id = $1 ${WANT}`, [orgId]);
  db.tell(WORK_CHANNEL, 'wanted');
}

/** One mark for what an organization's Desks read off the feed: records, conflicts, approvals, new versions, access, and spaces. */
export async function orgMarks(db: Db, orgId: string): Promise<string> {
  const row = await db.query<{ mark: string }>(
    `select concat_ws('|',
       (select coalesce(max(updated_at), 'epoch'::timestamptz) from decisions where org_id = $1),
       (select md5(coalesce(string_agg(concat(number, state, ruling, pick::text), ',' order by number), '')) from standard_conflicts where org_id = $1 and state = 'open'),
       (select concat(count(*), '/', coalesce(max(updated_at), 'epoch'::timestamptz)) from sources where org_id = $1 and approval = 'pending'),
       (select concat(count(*), '/', coalesce(max(updated_at), 'epoch'::timestamptz)) from publications where org_id = $1 and approval = 'pending'),
       (select md5(coalesce(string_agg(concat(name, offered, version, mark, reaches, facts ->> 'tested', approved_version, approved_mark, approved_reaches), ',' order by name), '')) from agent_templates where org_id = $1),
       (select md5(coalesce(string_agg(concat(template, version, is_on), ',' order by template), '')) from tool_switches where org_id = $1),
       (select string_agg(id, ',' order by id) from sprout_trials where org_id = $1 and state = 'on'),
       (select concat(count(*), '/', coalesce(max(created_at), 'epoch'::timestamptz)) from grants where org_id = $1),
       (select concat(count(*), '/', coalesce(max(created_at), 'epoch'::timestamptz)) from team_members where org_id = $1),
       (select concat(count(*) filter (where system_role is not null), '/', string_agg(system_role, '' order by id), '/', count(*) filter (where disabled_at is null)) from users where org_id = $1),
       (select concat(count(*) filter (where disabled_at is null), '/', count(*)) from workspaces where org_id = $1)) as mark`,
    [orgId],
  );
  return row[0]?.mark ?? '';
}

/** Marks wanted the rows of each organization whose sources off the feed moved since they were built. */
export async function markMoved(db: Db): Promise<void> {
  const orgs = await db.query<{ org_id: string }>('select distinct org_id from desk_rows');
  for (const { org_id } of orgs) {
    const mark = await orgMarks(db, org_id);
    await db.query(`insert into desk_wanted (user_id, org_id) select user_id, org_id from desk_rows where org_id = $1 and marks <> $2 ${WANT}`, [org_id, mark]);
  }
}

/** The principal the person's own sign-in would make, as the worker builds their row; undefined for a person gone or disabled. */
export async function personPrincipal(db: Db, userId: string): Promise<Principal | undefined> {
  const user = await userById(db, userId);
  if (!user || user.disabled_at) return undefined;
  return { userId: user.id, orgId: user.org_id, subject: user.subject, ...(user.system_role ? { system: user.system_role } : {}), ...(user.is_reader ? { reader: true as const } : {}), teamIds: await memberTeams(db, user.id, user.org_id), surface: 'worker', via: 'session' };
}

/** When the row next changes with no event to tell of it: a mention on it ages off, or the day turns. */
function untilOf(mentionTimes: readonly number[], now: number): Date {
  const nextDay = dayStart(dayStart(now).getTime() + 36 * 3_600_000).getTime();
  return new Date(Math.min(nextDay, ...mentionTimes.map((t) => t + MENTION_DAYS * 86_400_000)));
}

/**
 * Builds one person's row from its sources, read from the primary so it
 * reaches the position it names. The build is one unit of its own
 * (load.ts `reads`): each thing it asks for is read once however many items
 * the queue holds, and the spaces, the people, and the kinds are what the
 * process holds under their numbers. A row whose content moved tells its
 * person's open pages, which may have read the row before it.
 */
async function buildOne(ctx: AppContext, orgId: string, userId: string, started: string): Promise<void> {
  // The bookmark and the marks are read first: what the build reads, the shared facts' numbers too, is at least as new as they are.
  const position = await positionOf(ctx.db, DESK_MODEL);
  const marks = await orgMarks(ctx.db, orgId);
  const p = await personPrincipal(ctx.db, userId);
  if (!p) {
    await ctx.db.query('delete from desk_rows where user_id = $1', [userId]);
    return;
  }
  const primary: AppContext = { ...ctx, dbRead: ctx.db };
  const { parts, mine } = await deskParts(primary, p, { elsewhere: false });
  const desk = deskQueue({ ...parts, mine, me: undefined, names: (s) => s });
  const floor = await ctx.db.query<{ n: number }>('select count(distinct claim_run)::int as n from items where org_id = $1 and claim_user = $2 and claim_agent is not null and claim_until > now()', [p.orgId, p.userId]);
  const lists = [mine.owned, mine.running, mine.stopped, mine.waiting, mine.start, mine.waits, mine.watched, mine.due].flatMap((l) => l.rows.map((r) => r.key));
  const weighed = [...(parts.weights?.values() ?? [])].flatMap((w) => [...w.freed.map((f) => f.key), ...(w.milestone ? [w.milestone.key] : [])]);
  const reads = [...new Set([...lists, ...mine.waiting.insights.map((g) => g.first.key), ...parts.orphan.map((r) => r.key), ...parts.freed.map((r) => r.key), ...Object.values(mine.waiting.frees ?? {}).flatMap((f) => f.behind), ...weighed])];
  const until = untilOf(parts.mentions.map((m) => m.createdAt.getTime()), Date.now());
  const moved = await ctx.db.query<{ moved: boolean | null }>(
    `with was as (select n from desk_rows where user_id = $1)
     insert into desk_rows (user_id, org_id, desk, open_work, count, floor, reads, position, until, marks, built_at) values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11::timestamptz)
       on conflict (user_id) do update set org_id = excluded.org_id, desk = excluded.desk, open_work = excluded.open_work, count = excluded.count, floor = excluded.floor, reads = excluded.reads, position = excluded.position, until = excluded.until, marks = excluded.marks, built_at = excluded.built_at
       where desk_rows.built_at <= excluded.built_at
     returning n <> (select n from was) as moved`,
    [p.userId, p.orgId, JSON.stringify(heldJson(parts)), JSON.stringify(mine), desk.counts.all, floor[0]?.n ?? 0, reads, position, until, marks, started],
  );
  if (moved[0]?.moved) await ctx.db.notify(channelName(PERSON_CHANNEL_PREFIX, p.userId), '{"items":true}');
  // The day's cards are the person's friction score's first part (VAN-3196).
  await keepCards(ctx.db, p, desk, new Date(started));
}

/**
 * One pass of the Desk builder: rows whose time came are wanted, then up to
 * a batch of wanted people are taken and built. A want that came while its
 * build ran stays, so the person is built again.
 */
export async function buildDesks(ctx: AppContext, log?: Logger, batch = BUILD_BATCH): Promise<number> {
  await ctx.db.query(`insert into desk_wanted (user_id, org_id) select user_id, org_id from desk_rows where until <= now() on conflict do nothing`);
  const taken = await ctx.db.query<{ user_id: string; org_id: string; since: string; taken: string }>(
    `update desk_wanted set taken = clock_timestamp() where user_id in (
       select user_id from desk_wanted where taken is null or taken < now() - interval '${LEASE_SECONDS} seconds' order by since limit $1 for update skip locked)
     returning user_id, org_id, since::text as since, taken::text as taken`,
    [batch],
  );
  for (const t of taken) {
    const began = performance.now();
    try {
      await ctx.load.loop('desk build one', () => buildOne(ctx, t.org_id, t.user_id, t.taken), { reads: t.org_id });
      await ctx.db.query('delete from desk_wanted where user_id = $1 and since = $2::timestamptz', [t.user_id, t.since]);
      log?.debug('desk.built', { userId: t.user_id, ms: Math.round(performance.now() - began) });
    } catch (err) {
      // It stays wanted; its lease lapses and a worker takes it again.
      log?.warn('desk.build.failed', { userId: t.user_id, error: err as Error });
    }
  }
  return taken.length;
}

/** How long until the builder is next due with no notice, in milliseconds on the database's clock: a row's time comes, or a build a worker took and never finished lapses; nothing when no row is kept. */
export async function deskDue(db: Db): Promise<number | undefined> {
  const row = await db.query<{ wait: number | null }>(
    `select (extract(epoch from least((select min(until) from desk_rows), (select min(taken) from desk_wanted) + interval '${LEASE_SECONDS} seconds') - now()) * 1000)::float8 as wait`,
  );
  return row[0]?.wait ?? undefined;
}
