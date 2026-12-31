/**
 * What is read of the people who asked: who filed a request for its first
 * asker, whether that person ever signed in, how many people asked for a
 * piece of work, and the lane each of them is in (VAN-3155 points 3 and
 * 17). Each is worked out as it is read, from the requests and their
 * links, and kept nowhere.
 */
import type { Lane } from '@vantage/model';
import type { Db } from '../db/db.ts';
import { byId } from '../load/loader.ts';
import { newestEvent } from './newest-event.ts';
import { people } from './item-turn.ts';
import type { AppContext } from '../context.ts';
import { laneSql } from './sql-rules.ts';

/** Who filed the request for its first asker, by name; undefined where they filed it themselves. */
export async function filedByName(ctx: AppContext, itemId: string): Promise<string | undefined> {
  const by = (await newestEvent<{ filed_by: string | null }>(ctx.dbRead, 'created', itemId))?.filed_by;
  return by ? ((await people(ctx, [by])).get(by) ?? 'a person') : undefined;
}

/** Whether the hub knows a person by an address alone, since they have never signed in. */
export const neverSignedIn = async (db: Db, userId: string): Promise<boolean> =>
  (await byId('user-pending', userId, ['users'], async (some) => new Map((await db.query<{ id: string; pending: boolean }>('select id, pending_since is not null as pending from users where id = any($1::text[])', [[...some]])).map((r) => [r.id, r.pending])))) === true;

/**
 * How many people asked for an item of a list, as SQL over its row `i`: a
 * request's own askers, and for work the askers of each request it came
 * from or proves, each person once. A request declined, withdrawn, or
 * merged away no longer asks.
 */
export const ASKED_COUNT = `(select count(distinct a.person)::int
   from (select i.id as id, true as own
         union all select cf.target, false from item_links cf where cf.item_id = i.id and cf.rel = 'came-from'
         union all select pf.item_id, false from item_links pf where pf.target = i.id and pf.rel = 'proof') n
   join items r on r.id = n.id and (n.own or r.class <> 'parked')
   join item_kinds rk on rk.id = r.kind_id and rk.root = 'request'
   cross join lateral (select r.asker_id as person union all select jsonb_array_elements_text(r.askers)) a
  where a.person is not null and a.person not like 'app:%')`;

/** Each person's lane in the space they asked in, by name, in the order asked. */
export async function lanesOf(db: Db, asked: readonly { readonly workspaceId: string; readonly person: string }[]): Promise<(string | undefined)[]> {
  if (!asked.length) return [];
  const rows = await db.query<{ lane: Lane | null }>(`select ${laneSql('x.space', 'x.person')} as lane from unnest($1::text[], $2::text[]) with ordinality x(space, person, n) order by x.n`, [asked.map((a) => a.workspaceId), asked.map((a) => a.person)]);
  return rows.map((r) => r.lane?.name);
}

/** The same count for every open item of some spaces at once, by item id; an item nobody asked for is left out. */
export async function askedCounts(db: Db, orgId: string, spaces: readonly string[]): Promise<ReadonlyMap<string, number>> {
  if (!spaces.length) return new Map();
  const rows = await db.query<{ id: string; n: number }>(
    `with near as (
       select i.id as item, i.id as request, true as own from items i where i.org_id = $1 and i.workspace_id = any($2::text[]) and i.class not in ('done', 'parked')
       union all select l.item_id, l.target, false from item_links l join items i on i.id = l.item_id where l.rel = 'came-from' and i.org_id = $1 and i.workspace_id = any($2::text[]) and i.class not in ('done', 'parked')
       union all select l.target, l.item_id, false from item_links l join items i on i.id = l.target where l.rel = 'proof' and i.org_id = $1 and i.workspace_id = any($2::text[]) and i.class not in ('done', 'parked')
     )
     select n.item as id, count(distinct a.person)::int as n
       from near n
       join items r on r.id = n.request and (n.own or r.class <> 'parked')
       join item_kinds rk on rk.id = r.kind_id and rk.root = 'request'
       cross join lateral (select r.asker_id as person union all select jsonb_array_elements_text(r.askers)) a
      where a.person is not null and a.person not like 'app:%'
      group by n.item`,
    [orgId, [...spaces]],
  );
  return new Map(rows.map((r) => [r.id, r.n]));
}
