/**
 * Who builds in a space (VAN-5102): whoever finished an item there lately,
 * as the deeds kept for badges say, worked out once whenever those change
 * (badges/item-model.ts). A person's page, the card over their face, a
 * space's People page, and its count in the Spaces panel all read it here,
 * so they never disagree. It says that someone works in a space, never how
 * much they did there (VAN-3094), and never who was only let in.
 */
import type { Db } from '../db/db.ts';

/** How far back "lately" looks. */
export const LATELY = "interval '90 days'";

/** Reads these people's spaces again from the items they finished. */
export async function keepBuilders(db: Db, users: readonly string[]): Promise<void> {
  if (!users.length) return;
  await db.query(
    `with done as (
       select d.org_id, i.workspace_id, d.user_id, max(coalesce(d.until, d.at)) as last_at from badge_deeds d join items i on i.id = d.thing join workspaces w on w.id = i.workspace_id
        where d.user_id = any($1::text[]) and d.deed in ('proven', 'shift') and w.kind = 'team' group by 1, 2, 3),
     gone as (delete from space_builders b where b.user_id = any($1::text[]) and not exists (select 1 from done where done.workspace_id = b.workspace_id and done.user_id = b.user_id))
     insert into space_builders (org_id, workspace_id, user_id, last_at) select org_id, workspace_id, user_id, last_at from done order by workspace_id, user_id
       on conflict (workspace_id, user_id) do update set last_at = excluded.last_at where space_builders.last_at <> excluded.last_at`,
    [[...new Set(users)]],
  );
}

/** Whoever finished these items: a move of one to another space changes no deed, and still changes where they build. */
export const finishers = async (db: Db, items: readonly string[]): Promise<string[]> => (await db.query<{ id: string }>("select distinct user_id as id from badge_deeds where item = any($1::text[]) and deed in ('proven', 'shift')", [[...items]])).map((r) => r.id);

/** Who runs each space: its owner, then its leads, in the order they were named. */
export async function runners(db: Db, orgId: string): Promise<{ readonly space: string; readonly user: string }[]> {
  return db.query<{ space: string; user: string }>(
    `select id as space, owner_user_id as "user" from workspaces where org_id = $1 and kind = 'team' and owner_user_id is not null
     union select workspace_id, user_id from space_leads where org_id = $1`,
    [orgId],
  );
}

/** Who builds in each space lately. */
export async function builders(db: Db, orgId: string): Promise<{ readonly space: string; readonly user: string }[]> {
  return db.query<{ space: string; user: string }>(`select workspace_id as space, user_id as "user" from space_builders where org_id = $1 and last_at > now() - ${LATELY}`, [orgId]);
}

/** How many people run or build in each of these spaces, whose accounts are on. */
export async function peopleIn(db: Db, spaces: readonly string[]): Promise<Map<string, number>> {
  if (!spaces.length) return new Map();
  const rows = await db.query<{ id: string; n: number }>(
    `select x.space as id, count(distinct x.person)::int as n from (
       select id as space, owner_user_id as person from workspaces where id = any($1::text[])
       union all select workspace_id, user_id from space_leads where workspace_id = any($1::text[])
       union all select workspace_id, user_id from space_builders where workspace_id = any($1::text[]) and last_at > now() - ${LATELY}
     ) x join users u on u.id = x.person where u.disabled_at is null group by 1`,
    [[...spaces]],
  );
  return new Map(rows.map((r) => [r.id, r.n]));
}
