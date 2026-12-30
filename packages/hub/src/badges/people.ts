/** Whose badges wait to be worked out again (VAN-5102), and who counts as here. */
import type { Db } from '../db/db.ts';
import { keepBuilders } from '../people/builders.ts';

/** Someone signed in here, whose account is on: badges are theirs to earn, and every share is of them. `b` is their row, `u` their account. */
export const HERE = 'b.arrived_at is not null and u.disabled_at is null and u.pending_since is null';

export interface Want {
  readonly user: string;
  /** The groups of deeds to read again; none is only the count. */
  readonly groups: readonly string[];
}

/** Asks for people's badges to be worked out again; asking twice adds the groups up. */
export async function want(db: Db, wants: readonly Want[]): Promise<void> {
  if (!wants.length) return;
  await db.query(
    `insert into badge_people (user_id, org_id, wanted_at, groups)
       select u.id, u.org_id, now(), coalesce(string_to_array(nullif(x.groups, ''), ' '), '{}') from unnest($1::text[], $2::text[]) as x(id, groups) join users u on u.id = x.id order by u.id
       on conflict (user_id) do update set wanted_at = coalesce(badge_people.wanted_at, excluded.wanted_at),
         groups = array(select distinct g from unnest(badge_people.groups || excluded.groups) as g order by g)`,
    [wants.map((w) => w.user), wants.map((w) => w.groups.join(' '))],
  );
}

/** Moves what one account did and earned to the account that turned out to be the same person: a badge both hold keeps the earlier day. */
export async function moveBadges(tx: Db, from: string, to: string): Promise<void> {
  const [org] = await tx.query<{ org_id: string }>('select org_id from users where id = $1', [to]);
  if (!org) return;
  await tx.query(
    `insert into badge_deeds (org_id, user_id, deed, thing, item, at, until, day, source) select org_id, $2, deed, thing, item, at, until, day, source from badge_deeds where user_id = $1
       on conflict (user_id, deed, thing, item, source) do update set at = excluded.at, until = excluded.until, day = excluded.day where excluded.at < badge_deeds.at`,
    [from, to],
  );
  await tx.query(
    `insert into badge_awards (org_id, user_id, badge, round, level, need, earned_at, given_at, first_here, told_at) select org_id, $2, badge, round, level, need, earned_at, given_at, first_here, told_at from badge_awards where user_id = $1
       on conflict (user_id, badge, round, level) do update set earned_at = least(badge_awards.earned_at, excluded.earned_at), given_at = least(badge_awards.given_at, excluded.given_at), first_here = badge_awards.first_here or excluded.first_here, told_at = least(badge_awards.told_at, excluded.told_at)`,
    [from, to],
  );
  await tx.query('insert into badge_presses (org_id, user_id, badge, round, pressed_at) select org_id, $2, badge, round, pressed_at from badge_presses where user_id = $1 on conflict do nothing', [from, to]);
  await tx.query('update badge_founders set user_id = $2 where user_id = $1 and not exists (select 1 from badge_founders where user_id = $2)', [from, to]);
  for (const table of ['badge_deeds', 'badge_awards', 'badge_presses', 'badge_news', 'badge_people', 'space_builders']) await tx.query(`delete from ${table} where user_id = $1`, [from]);
  await keepBuilders(tx, [to]);
  await tx.query('insert into badge_people (user_id, org_id, wanted_at) values ($1, $2, now()) on conflict (user_id) do update set wanted_at = now(), full_at = null', [to, org.org_id]);
}
