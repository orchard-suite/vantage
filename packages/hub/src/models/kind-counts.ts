/**
 * Items by space and kind (VAN-3123), the counts the rail and each space's
 * lines show. A fold reads which items a stretch of the feed touched and
 * where each stands now, and moves the count it was in and the count it is
 * in by one each, so a fold costs the items it touched and never counts a
 * space. Folding an item twice changes nothing, so a stretch read again
 * after a rebuild is safe. A discarded item is counted nowhere.
 */
import type { Db } from '../db/db.ts';
import type { Model } from './model.ts';

/** Adds each moved count to its row; rows of nothing stay, read as 0. */
const ADD = 'on conflict (workspace_id, kind_id) do update set n = kind_counts.n + excluded.n';

/** Moves each touched item's count from where it was counted to where it stands now. */
async function recount(tx: Db, ids: readonly string[]): Promise<void> {
  if (!ids.length) return;
  await tx.query(
    `with gone as (delete from kind_counted where item_id = any($1::text[]) returning workspace_id, kind_id)
     insert into kind_counts (workspace_id, kind_id, n) select workspace_id, kind_id, -count(*)::int from gone group by 1, 2 ${ADD}`,
    [[...ids]],
  );
  await tx.query(
    `with came as (insert into kind_counted (item_id, workspace_id, kind_id) select id, workspace_id, kind_id from items where id = any($1::text[]) returning workspace_id, kind_id)
     insert into kind_counts (workspace_id, kind_id, n) select workspace_id, kind_id, count(*)::int from came group by 1, 2 ${ADD}`,
    [[...ids]],
  );
}

export const kindCounts: Model = {
  name: 'kind-counts',
  version: 1,
  async fold(tx, from, to) {
    const touched = await tx.query<{ item_id: string }>('select distinct item_id from item_events where position > $1 and position <= $2', [from, to]);
    await recount(tx, touched.map((t) => t.item_id));
  },
  async rebuild(tx) {
    await tx.query('delete from kind_counted');
    await tx.query('delete from kind_counts');
    await tx.query('insert into kind_counted (item_id, workspace_id, kind_id) select id, workspace_id, kind_id from items');
    await tx.query('insert into kind_counts (workspace_id, kind_id, n) select workspace_id, kind_id, count(*)::int from kind_counted group by 1, 2');
  },
};

/** A kind's items moved to another space with no event (a document moved, documents/move.ts): their counts move with them. */
export async function kindsMoved(tx: Db, kindIds: readonly string[]): Promise<void> {
  if (!kindIds.length) return;
  const ids = await tx.query<{ item_id: string }>('select item_id from kind_counted where kind_id = any($1::text[])', [[...kindIds]]);
  await recount(tx, ids.map((r) => r.item_id));
}

/** A space's items deleted with the space (workspace-lifecycle.ts): its counts go with them. */
export async function spaceGone(tx: Db, workspaceId: string): Promise<void> {
  await tx.query('delete from kind_counted where workspace_id = $1', [workspaceId]);
  await tx.query('delete from kind_counts where workspace_id = $1', [workspaceId]);
}

/** Each kind's count of items in these spaces, by kind id. */
export async function countsIn(db: Db, workspaceIds: readonly string[]): Promise<Map<string, number>> {
  if (!workspaceIds.length) return new Map();
  const rows = await db.query<{ kind_id: string; n: number }>('select kind_id, n from kind_counts where workspace_id = any($1::text[]) and n > 0', [[...workspaceIds]]);
  return new Map(rows.map((r) => [r.kind_id, Number(r.n)]));
}
