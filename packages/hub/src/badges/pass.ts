/**
 * The badge pass (VAN-5102): what people did since the last pass, read from
 * the feed, the audit log, and their talks, then what it earned them. It
 * runs in the worker beside the other followers (worker/follow.ts), so no
 * act a person makes waits for it.
 */
import type { AppContext } from '../context.ts';
import type { Db } from '../db/db.ts';
import type { Logger } from '../log.ts';
import { channelName } from '../db/db.ts';
import { follow } from '../models/model.ts';
import { BADGES } from './catalog.ts';
import { FIRSTS } from './firsts.ts';
import { PERSON_CHANNEL_PREFIX } from '../tracking/store.ts';
import { itemDeeds } from './item-model.ts';
import { judge } from './judge.ts';
import { HERE, want } from './people.ts';
import { GROUPS } from './person-deeds.ts';
import { firstOf } from './read.ts';
import { refresh, type Waiting } from './refresh.ts';
import { settle } from './settle.ts';

/** The least time between two passes: a badge comes within a minute of the act, and a busy hub is read in one go. */
export const BADGES_MS = 30_000;
/** People worked out in one pass; the rest wait for the next, which comes at once. */
const PEOPLE = 20;
/** Everyone is read whole again this often, for a year that turned or a rule that changed. */
const WHOLE = "interval '24 hours'";
/** A write may commit this long after the moment its audit row names. */
const LATE = "interval '60 seconds'";
/** A worker that took someone and said nothing for this long is gone: the next one takes them. */
const GONE = "interval '10 minutes'";

type State = 'off' | 'practice' | 'opening' | 'on';

/** Reads the audit log since the last pass, and asks for whoever it names, with the groups their acts can change. */
async function hear(db: Db, orgId: string): Promise<void> {
  await db.transaction(async (tx) => {
    const org = (await tx.query<{ audit_at: Date | null }>('select audit_at from badge_orgs where org_id = $1 for update skip locked', [orgId]))[0];
    if (!org) return;
    const newest = (await tx.query<{ at: Date | null }>('select max(at) as at from audit where org_id = $1', [orgId]))[0]?.at;
    if (!newest || (org.audit_at && newest <= org.audit_at)) return;
    const acts = await tx.query<{ uid: string; whats: string[] }>(
      `select split_part(a.who, ' ', 1) as uid, array_agg(distinct a.what) as whats from audit a where a.org_id = $1 and a.at <= $3 and ($2::timestamptz is null or a.at > $2::timestamptz - ${LATE}) and a.surface not in ('worker', 'system') group by 1`,
      [orgId, org.audit_at, newest],
    );
    await want(tx, acts.map((a) => ({ user: a.uid, groups: GROUPS.filter((g) => a.whats.some((w) => g.hears.test(w))).map((g) => g.name) })));
    const talked = await tx.query<{ uid: string }>(`select distinct user_id as uid from sprout_turns where org_id = $1 and ($2::timestamptz is null or created_at > $2::timestamptz - ${LATE})`, [orgId, org.audit_at]);
    await want(tx, talked.map((t) => ({ user: t.uid, groups: [] })));
    await tx.query('update badge_orgs set audit_at = $2 where org_id = $1', [orgId, newest]);
  });
}

/** Takes the people who wait, so no other worker does them too. One whose worker died is read whole, since what it had read is not known. */
const take = (db: Db, orgId: string): Promise<Waiting[]> =>
  db.transaction(async (tx) => {
    const rows = await tx.query<Waiting>(
      `select b.user_id, b.org_id, b.groups, case when b.taken_at is null then b.full_at end as full_at from badge_people b join users u on u.id = b.user_id
        where b.org_id = $1 and u.disabled_at is null and (b.taken_at is null or b.taken_at < now() - ${GONE})
          and (b.wanted_at is not null or b.taken_at is not null or (b.arrived_at is not null and b.full_at < now() - ${WHOLE}))
        order by b.wanted_at nulls last limit ${PEOPLE} for update of b skip locked`,
      [orgId],
    );
    if (rows.length) await tx.query("update badge_people set wanted_at = null, groups = '{}', taken_at = now() where user_id = any($1::text[])", [rows.map((r) => r.user_id)]);
    return rows;
  });

/** Tells a person's open pages that their badges moved. */
const tell = (db: Db, userId: string): Promise<void> => db.notify(channelName(PERSON_CHANNEL_PREFIX, userId), '{"badges":true}');

/**
 * Gives everyone here everything they earned, from the start: what practice
 * gave is thrown away first, and the first here is named once all are in.
 * One worker does it, once, and whole or not at all; answers false while
 * another still reads someone's past, or opens it.
 */
async function open(db: Db, orgId: string, log: Logger): Promise<boolean> {
  const done = await db.transaction(async (tx) => {
    const mine = await tx.query("select 1 from badge_orgs where org_id = $1 and state = 'opening' for update skip locked", [orgId]);
    if (!mine.length) return undefined;
    // Nobody is judged against half the hub.
    const unread = await tx.query('select 1 from badge_people b join users u on u.id = b.user_id where b.org_id = $1 and u.disabled_at is null and (b.taken_at is not null or (b.wanted_at is not null and b.full_at is null)) limit 1', [orgId]);
    if (unread.length) return undefined;
    const people = await tx.query<{ id: string }>(`select b.user_id as id from badge_people b join users u on u.id = b.user_id where b.org_id = $1 and ${HERE}`, [orgId]);
    for (const table of ['badge_awards', 'badge_news', 'badge_holders']) await tx.query(`delete from ${table} where org_id = $1`, [orgId]);
    let given = 0;
    for (const p of people) given += (await judge(tx, orgId, p.id)).length;
    await settle(tx, orgId, true);
    await tx.query("update badge_orgs set state = 'on', opened_at = now() where org_id = $1", [orgId]);
    return { people, given };
  });
  if (!done) return false;
  for (const p of done.people) await tell(db, p.id);
  log.info('badges.opened', { orgId, people: done.people.length, given: done.given });
  return true;
}

/** Whether this process wrote the release's list down. */
let listed = false;
/** Keeps the day each badge first stood on this hub's list, so a later one is marked new, and gives a hub made since badges began its own row, on from the start. */
async function begin(db: Db): Promise<void> {
  await db.query("insert into badge_orgs (org_id, opened_at) select id, now() from orgs on conflict do nothing");
  if (listed) return;
  await db.query('insert into badge_list (badge) select unnest($1::text[]) on conflict do nothing', [[...FIRSTS.map((f) => f.id), ...BADGES.filter((b) => !b.surprise && !b.retired).map((b) => b.id)]]);
  listed = true;
}

/** One pass; answers whether people still wait. */
export async function badgePass(ctx: AppContext, log: Logger): Promise<boolean> {
  const { db } = ctx;
  let more = false;
  await begin(db);
  // A stretch at a time, until the deeds stand where the feed does.
  while ((await follow(db, itemDeeds, log)) > 0);
  for (const { org_id: orgId, state } of await db.query<{ org_id: string; state: State }>('select org_id, state from badge_orgs order by org_id')) {
    await hear(db, orgId);
    const waiting = await take(db, orgId);
    const earned = new Set<string>();
    for (const w of waiting) {
      try {
        const got = await refresh(db, w, log);
        if (got.length) earned.add(w.user_id);
        if (state === 'on') for (const a of got) ctx.metrics.badges.add(1, { look: firstOf.has(a.badge) ? 'first' : 'badge' });
      } catch (err) {
        log.warn('badges.person.failed', { userId: w.user_id, error: err as Error });
        await want(db, [{ user: w.user_id, groups: w.groups }]);
      }
      await db.query('update badge_people set taken_at = null where user_id = $1', [w.user_id]);
    }
    if (waiting.length === PEOPLE || (state === 'opening' && !(await open(db, orgId, log)))) more = true;
    if (state !== 'opening' && (waiting.length || earned.size)) {
      const news = await settle(db, orgId, state !== 'on');
      if (state === 'on') for (const id of new Set([...earned, ...news])) await tell(db, id);
    }
  }
  return more;
}
