/**
 * The deeds read from items, kept in step with the feed (VAN-5102). It is
 * folded by the badge pass alone, on its own bookmark: reading years of
 * work the first time takes a while, and no page may wait on it.
 */
import type { Db } from '../db/db.ts';
import type { Model } from '../models/model.ts';
import { keepItems } from './keep.ts';
import { finishers, keepBuilders } from '../people/builders.ts';
import { want } from './people.ts';

/** Items read in one statement. */
const BATCH = 500;

async function keepAll(tx: Db, ids: readonly string[]): Promise<void> {
  const changed = new Set<string>();
  const builds = new Set<string>();
  for (let i = 0; i < ids.length; i += BATCH) {
    const some = ids.slice(i, i + BATCH);
    for (const u of await keepItems(tx, some)) changed.add(u);
    for (const u of await finishers(tx, some)) builds.add(u);
  }
  await keepBuilders(tx, [...changed, ...builds]);
  await want(tx, [...changed].map((user) => ({ user, groups: [] })));
}

/** An item, its parent, its parts, and whatever links to it: a deed may be true of one because of another. */
const NEAR = `with e as (select distinct item_id as id from item_events where position > $1 and position <= $2)
  select id from e union select w.parent_id from item_rows w join e on e.id = w.id where w.parent_id is not null
  union select w.id from item_rows w join e on e.id = w.parent_id union select l.item_id from item_links l join e on l.target = e.id`;

export const itemDeeds: Model = {
  name: 'badge_deeds',
  version: 1,
  async fold(tx, from, to) {
    await keepAll(tx, (await tx.query<{ id: string }>(NEAR, [from, to])).map((r) => r.id));
  },
  async rebuild(tx, at) {
    // Only work somebody did: an item a mirror wrote and nobody touched holds no deed.
    const ids = await tx.query<{ id: string }>("select distinct item_id as id from item_events where position <= $1 and actor_id is not null and actor_kind in ('person', 'agent', 'token') and surface not in ('worker', 'system')", [at]);
    await tx.query("delete from badge_deeds where source = 'items' and not (item = any($1::text[]))", [ids.map((r) => r.id)]);
    await keepAll(tx, ids.map((r) => r.id));
  },
};
