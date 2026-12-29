/**
 * What a badge means beside everyone else's (VAN-5101): who was the first
 * here to reach each level, for good, and how many people hold it. Worked
 * out after a whole batch is judged, so the first is the person who did it
 * first, never the one whose badges were counted first.
 */
import type { Db } from '../db/db.ts';
import { BADGES } from './catalog.ts';
import { FIRSTS } from './firsts.ts';
import { HERE } from './people.ts';

/** Below this share a badge is rare. */
export const RARE = 0.1;
/** Below this many people, a share says little, and none is called rare. */
export const RARE_FROM = 20;

const FIRST_IDS = FIRSTS.map((f) => f.id);

/** Names the first person here at each level nobody was first at. A tie names both. */
const FIRST_HERE = `with open as (
    select a.badge, a.round, a.level, min(a.earned_at) as at from badge_awards a join badge_people b on b.user_id = a.user_id join users u on u.id = a.user_id
     where a.org_id = $1 and ${HERE} and not (a.badge = any($2::text[])) group by 1, 2, 3
     having not exists (select 1 from badge_awards f where f.org_id = $1 and f.badge = a.badge and f.round = a.round and f.level = a.level and f.first_here))
  update badge_awards a set first_here = true from open o, badge_people b, users u
   where a.org_id = $1 and a.badge = o.badge and a.round = o.round and a.level = o.level and a.earned_at = o.at and b.user_id = a.user_id and u.id = a.user_id and ${HERE}`;

interface Holding {
  readonly badge: string;
  readonly round: number;
  readonly level: number;
  readonly holders: number;
}

/** Works the shares of an organization out again; answers whose badge has good news. `quiet` keeps the news back, while the past is being read. */
export async function settle(db: Db, orgId: string, quiet: boolean): Promise<string[]> {
  return db.transaction(async (tx) => {
    const org = (await tx.query<{ people: number }>('select people from badge_orgs where org_id = $1 for update', [orgId]))[0];
    if (!org) return [];
    await tx.query(FIRST_HERE, [orgId, FIRST_IDS]);
    const people = (await tx.query<{ n: number }>(`select count(*)::int as n from badge_people b join users u on u.id = b.user_id where b.org_id = $1 and ${HERE}`, [orgId]))[0]!.n;
    const before = await tx.query<Holding>('select badge, round, level, holders from badge_holders where org_id = $1', [orgId]);
    const now = await tx.query<Holding>(
      `select a.badge, a.round, a.level, count(*)::int as holders from badge_awards a join badge_people b on b.user_id = a.user_id join users u on u.id = a.user_id where a.org_id = $1 and ${HERE} group by 1, 2, 3`,
      [orgId],
    );
    await tx.query('delete from badge_holders where org_id = $1', [orgId]);
    await tx.query('insert into badge_holders (org_id, badge, round, level, holders) select $1, x.* from unnest($2::text[], $3::int[], $4::int[], $5::int[]) as x', [orgId, now.map((n) => n.badge), now.map((n) => n.round), now.map((n) => n.level), now.map((n) => n.holders)]);
    await tx.query('update badge_orgs set people = $2 where org_id = $1', [orgId, people]);
    if (quiet) return [];
    const had = new Map(before.map((b) => [`${b.badge} ${b.round} ${b.level}`, b.holders]));
    const started = now.filter((n) => n.round === 0 && n.level === 1);
    const rare = people >= RARE_FROM ? started.filter((n) => n.holders / people < RARE && (had.get(`${n.badge} 0 1`) ?? 0) / Math.max(1, org.people) >= RARE).map((n) => n.badge) : [];
    const followed = started.filter((n) => n.holders > 1 && had.get(`${n.badge} 0 1`) === 1).map((n) => n.badge);
    const told = await tx.query<{ user_id: string }>(
      `insert into badge_news (org_id, user_id, badge, kind)
         select $1, a.user_id, a.badge, 'rare' from badge_awards a where a.org_id = $1 and a.badge = any($2::text[]) and a.round = 0 and a.level = 1
         union all select $1, a.user_id, a.badge, 'followed' from badge_awards a where a.org_id = $1 and a.badge = any($3::text[]) and a.round = 0 and a.level = 1 and a.first_here
         on conflict do nothing returning user_id`,
      [orgId, rare, followed],
    );
    return [...new Set(told.map((t) => t.user_id))];
  });
}

/** Every badge a full set is of: the firsts, then the rest, less the ones taken off the list. */
export const LISTED = FIRST_IDS.length + BADGES.filter((b) => !b.retired).length;
