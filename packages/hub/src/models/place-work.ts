/**
 * What each place holds, kept (VAN-3123): when its open work last changed,
 * how many open items each kind has there, and how many items it finished
 * in each hour, so Orchestrate reads a few rows a place and never every
 * item. A place is a space and the item's own scope. Each counted item
 * keeps one row in `place_items`, which says where it is counted now;
 * `place_open` and `place_shipped` add them up by kind, so what a kind is
 * built on is read with the page and never kept. A fold writes again the
 * rows of the items a stretch of the feed touched and of their parents, old
 * and new, as they stand now, and moves each count by what changed, so
 * folding an item twice changes nothing. A discarded item is kept nowhere.
 */
import type { Db } from '../db/db.ts';
import type { Model } from './model.ts';

/** Days of finished work a place counts as shipped, as the map keeps them (MAP_DAYS); the rebuild keeps no older. */
export const SHIPPED_DAYS = 90;

const COUNTED = `(i.class in ('not-started', 'in-progress') or (i.class = 'done' and i.state_since > now() - make_interval(days => ${SHIPPED_DAYS + 1})))`;
/** An item as it is counted: open, or finished at an hour, at the top of its tree, and with nothing under it. */
const ROWS = `select i.id, i.workspace_id, coalesce(i.scope, ''), i.kind_id, case when i.class <> 'done' then i.updated_at end, case when i.class = 'done' then date_trunc('hour', i.state_since) end,
       i.parent_id is null, not exists (select 1 from items c where c.parent_id = i.id)
  from items i where ${COUNTED}`;
const COLUMNS = 'item_id, workspace_id, place, kind_id, changed, shipped, top, leaf';

const openInto = (from: string, sign: '' | '-'): string =>
  `insert into place_open (workspace_id, place, kind_id, n, changed) select workspace_id, place, kind_id, ${sign}count(*)::int, max(changed) from ${from} where changed is not null group by 1, 2, 3`;
const shippedInto = (from: string, sign: '' | '-'): string =>
  `insert into place_shipped (workspace_id, place, kind_id, hour, top, leaf, n) select workspace_id, place, kind_id, shipped, top, leaf, ${sign}count(*)::int from ${from} where shipped is not null group by 1, 2, 3, 4, 5, 6`;
/** The newest change of a place's kind is read again once its rows stand, so what left takes its own with it. */
const ADD_OPEN = 'on conflict (workspace_id, place, kind_id) do update set n = place_open.n + excluded.n';
const ADD_SHIPPED = 'on conflict (workspace_id, hour, place, kind_id, top, leaf) do update set n = place_shipped.n + excluded.n';

/** Writes these items' rows again as they stand now, and moves their counts. */
async function rekeep(tx: Db, ids: readonly string[]): Promise<void> {
  if (!ids.length) return;
  const all = [...new Set(ids)];
  const at = 'select distinct workspace_id, place, kind_id from place_items where item_id = any($1::text[]) and changed is not null';
  type At = { workspace_id: string; place: string; kind_id: string };
  const left = await tx.query<At>(at, [all]);
  await tx.query(`with gone as (delete from place_items where item_id = any($1::text[]) returning *), shipped as (${shippedInto('gone', '-')} ${ADD_SHIPPED}) ${openInto('gone', '-')} ${ADD_OPEN}`, [all]);
  await tx.query(`with came as (insert into place_items (${COLUMNS}) ${ROWS} and i.id = any($1::text[]) returning *), shipped as (${shippedInto('came', '')} ${ADD_SHIPPED}) ${openInto('came', '')} ${ADD_OPEN}`, [all]);
  const moved = [...left, ...(await tx.query<At>(at, [all]))];
  if (!moved.length) return;
  await tx.query(
    `update place_open o set changed = (select max(p.changed) from place_items p where p.workspace_id = o.workspace_id and p.place = o.place and p.kind_id = o.kind_id and p.changed is not null)
       from (select distinct * from unnest($1::text[], $2::text[], $3::text[]) x(workspace_id, place, kind_id)) x
      where o.workspace_id = x.workspace_id and o.place = x.place and o.kind_id = x.kind_id`,
    [moved.map((m) => m.workspace_id), moved.map((m) => m.place), moved.map((m) => m.kind_id)],
  );
}

export const placeWork: Model = {
  name: 'place-work',
  version: 1,
  async fold(tx, from, to) {
    // An item under a new parent, or taken from its old one, changes whether that parent has anything under it; its events name both.
    const touched = await tx.query<{ id: string }>(
      `with e as (select item_id, type, data from item_events where position > $1 and position <= $2)
       select item_id as id from e
       union select r.parent_id from item_rows r where r.id in (select item_id from e) and r.parent_id is not null
       union select e.data ->> 'target' from e where e.type in ('linked', 'unlinked') and e.data ->> 'rel' = 'part-of'`,
      [from, to],
    );
    await rekeep(tx, touched.map((t) => t.id));
  },
  async rebuild(tx) {
    for (const table of ['place_items', 'place_open', 'place_shipped']) await tx.query(`delete from ${table}`);
    await tx.query(`insert into place_items (${COLUMNS}) ${ROWS}`);
    await tx.query(openInto('place_items', ''));
    await tx.query(shippedInto('place_items', ''));
    for (const table of ['place_items', 'place_open', 'place_shipped']) await tx.query(`analyze ${table}`);
  },
};

/** A kind's items moved to another space with no event (a document moved, documents/move.ts): their rows move with them. */
export async function placeKindsMoved(tx: Db, kindIds: readonly string[]): Promise<void> {
  if (!kindIds.length) return;
  const ids = await tx.query<{ id: string }>('select item_id as id from place_items where kind_id = any($1::text[])', [[...kindIds]]);
  await rekeep(tx, ids.map((r) => r.id));
}

/** A space's items deleted with the space (workspace-lifecycle.ts): its rows go, and the parents elsewhere, named before the items went, are read again. */
export async function placeSpaceGone(tx: Db, workspaceId: string, parents: readonly string[]): Promise<void> {
  for (const table of ['place_items', 'place_open', 'place_shipped']) await tx.query(`delete from ${table} where workspace_id = $1`, [workspaceId]);
  await rekeep(tx, parents);
}
