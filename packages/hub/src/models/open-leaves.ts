/**
 * Open work, kept (VAN-3123): what a person's List holds, counted by place,
 * so the Inbox reads a few rows and never every open item with its kind and
 * its space. Each open item of a work kind keeps one row in `open_leaves`:
 * its space, its own scope, its parent, whether an open part of it stands in
 * the same place, and the other places its open parts stand. `open_counts`
 * adds the rows up by place and parts; an item with a part in its own place
 * is no leaf, and counts nowhere. A fold writes again the rows of the items
 * a stretch of the feed touched and of their parents, old and new, as they
 * stand now, and moves each count it was in and is in by one, so folding an
 * item twice changes nothing. A discarded item is kept nowhere.
 */
import type { Db } from '../db/db.ts';
import type { Model } from './model.ts';
import { WORK_ROOT } from '../tracking/open-rows.ts';

const OPEN = "class in ('not-started', 'in-progress')";
/** The place a row is counted in: its own scope and the places of its parts. */
const PLACE = "coalesce(scope, '') || ' ' || coalesce(parts::text, '')";
const ADD = 'on conflict (workspace_id, place) do update set n = open_counts.n + excluded.n';

/** An item's open parts of a work kind: their places, apart from its own. */
const PARTS = `(select jsonb_agg(distinct jsonb_build_object('workspace', c.workspace_id, 'scope', c.scope)) from items c join item_kinds ck on ck.id = c.kind_id
   where c.parent_id = i.id and c.${OPEN} and ${WORK_ROOT.replaceAll('k.', 'ck.')} and not (c.workspace_id = i.workspace_id and c.scope is not distinct from i.scope))`;
const HOME = `exists (select 1 from items c join item_kinds ck on ck.id = c.kind_id
   where c.parent_id = i.id and c.${OPEN} and ${WORK_ROOT.replaceAll('k.', 'ck.')} and c.workspace_id = i.workspace_id and c.scope is not distinct from i.scope)`;
const ROWS = `select i.id, i.org_id, i.workspace_id, i.scope, i.parent_id, ${HOME}, ${PARTS} from items i join item_kinds k on k.id = i.kind_id where i.${OPEN} and ${WORK_ROOT}`;

/** Writes these items' rows again as they stand now, with their parents', and moves their counts. */
async function rekeep(tx: Db, ids: readonly string[]): Promise<void> {
  if (!ids.length) return;
  const parents = await tx.query<{ id: string }>(
    'select parent_id as id from open_leaves where item_id = any($1::text[]) and parent_id is not null union select parent_id from items where id = any($1::text[]) and parent_id is not null',
    [[...ids]],
  );
  const all = [...new Set([...ids, ...parents.map((r) => r.id)])];
  await tx.query(
    `with gone as (delete from open_leaves where item_id = any($1::text[]) returning *)
     insert into open_counts (workspace_id, place, org_id, scope, parts, n) select workspace_id, ${PLACE}, org_id, scope, parts, -count(*)::int from gone where not home group by 1, 2, 3, 4, 5 ${ADD}`,
    [all],
  );
  await tx.query(
    `with came as (insert into open_leaves (item_id, org_id, workspace_id, scope, parent_id, home, parts) ${ROWS} and i.id = any($1::text[]) returning *)
     insert into open_counts (workspace_id, place, org_id, scope, parts, n) select workspace_id, ${PLACE}, org_id, scope, parts, count(*)::int from came where not home group by 1, 2, 3, 4, 5 ${ADD}`,
    [all],
  );
}

export const openLeaves: Model = {
  name: 'open-leaves',
  version: 1,
  async fold(tx, from, to) {
    const touched = await tx.query<{ item_id: string }>('select distinct item_id from item_events where position > $1 and position <= $2', [from, to]);
    await rekeep(tx, touched.map((t) => t.item_id));
  },
  async rebuild(tx) {
    await tx.query('delete from open_leaves');
    await tx.query('delete from open_counts');
    await tx.query(`insert into open_leaves (item_id, org_id, workspace_id, scope, parent_id, home, parts) ${ROWS}`);
    await tx.query(`insert into open_counts (workspace_id, place, org_id, scope, parts, n) select workspace_id, ${PLACE}, org_id, scope, parts, count(*)::int from open_leaves where not home group by 1, 2, 3, 4, 5`);
  },
};

/** A kind's items moved to another space with no event (a document moved, documents/move.ts): their rows move with them. */
export async function openKindsMoved(tx: Db, kindIds: readonly string[]): Promise<void> {
  if (!kindIds.length) return;
  const ids = await tx.query<{ id: string }>('select id from item_rows where kind_id = any($1::text[])', [[...kindIds]]);
  await rekeep(tx, ids.map((r) => r.id));
}

/** A space's items deleted with the space (workspace-lifecycle.ts), after they are gone: their rows go, and their parents elsewhere count again. */
export async function openSpaceGone(tx: Db, workspaceId: string): Promise<void> {
  const parents = await tx.query<{ id: string }>('select distinct parent_id as id from open_leaves where workspace_id = $1 and parent_id is not null', [workspaceId]);
  await tx.query('delete from open_leaves where workspace_id = $1', [workspaceId]);
  await tx.query('delete from open_counts where workspace_id = $1', [workspaceId]);
  await rekeep(tx, parents.map((r) => r.id));
}
