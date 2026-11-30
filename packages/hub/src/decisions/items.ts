/**
 * The tracked items a record leaves owed: every item linked to it with
 * rel decision, as the reader may see them (VAN-3022). The record's page
 * and its outline list them; the link itself is the item's, kept in its
 * event history.
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { reachOf, visibleWhere } from '../tracking/access.ts';
import { kindById, stateOf, type KindRow } from '../tracking/kinds.ts';
import type { ItemState } from '../tracking/state.ts';

export interface RecordItem {
  readonly key: string;
  readonly title: string;
  readonly state: string;
  /** The state's words in its kind's lifecycle. */
  readonly stateText: string;
  readonly class: ItemState['class'];
  readonly workspace: string;
}

/** The items linked to the record that the reader may see, by key. */
export async function itemsOfRecord(ctx: AppContext, p: Principal, decisionId: string): Promise<RecordItem[]> {
  const vis = visibleWhere(await reachOf(ctx, p), 3);
  const rows = await ctx.dbRead.query<{ key: string; title: string; state: string; class: ItemState['class']; kind_id: string; slug: string }>(
    `select i.key, i.title, i.state, i.class, i.kind_id, w.slug
       from item_links l join items i on i.id = l.item_id join workspaces w on w.id = i.workspace_id
      where i.org_id = $1 and l.rel = 'decision' and l.target = $2 and ${vis.sql}
      order by i.key`,
    [p.orgId, decisionId, ...vis.params],
  );
  const kinds = new Map<string, KindRow | undefined>();
  const out: RecordItem[] = [];
  for (const r of rows) {
    if (!kinds.has(r.kind_id)) kinds.set(r.kind_id, await kindById(ctx.db, r.kind_id));
    const def = kinds.get(r.kind_id)?.definition;
    out.push({ key: r.key, title: r.title, state: r.state, stateText: (def && stateOf(def, r.state)?.text) ?? r.state, class: r.class, workspace: r.slug });
  }
  return out;
}
