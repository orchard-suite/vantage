/**
 * The items around one item, as one reader sees them, in one statement a
 * request (VAN-3123 point 6): its parent chain to the top, its parts, the
 * items that link to it, and the items it links to. Its card and its page
 * read every one of these (its related items, who asked for it, what it
 * waits on) from this one read.
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { once } from '../load/loader.ts';
import { reachOf, visibleWhere } from './access.ts';
import type { KindDef } from './kinds.ts';
import type { Grade } from './grade.ts';
import type { ItemState, LinkRel } from './state.ts';

/** How far up a parent chain is followed; a deeper one is cut at the top. */
export const CHAIN_MAX = 12;

/** One item near another, with what the reader may see of it. */
export interface Neighbour {
  readonly id: string;
  readonly key: string;
  readonly title: string;
  readonly state: string;
  readonly class: ItemState['class'];
  readonly workspace: string;
  readonly definition: KindDef;
  readonly root: string;
  readonly owner_kind: 'user' | 'team' | null;
  readonly owner_id: string | null;
  readonly holders: readonly string[];
  readonly grade: Grade | null;
  readonly state_since: Date;
  readonly created_at: Date;
  readonly asker_id: string | null;
  readonly askers: readonly string[];
  readonly workspace_id: string;
  readonly discarded: boolean;
  /** The reader may see it. */
  readonly seen: boolean;
  /** It sits in an area of a space nobody owns: a reader not cleared for it sees its state alone (VAN-2033). */
  readonly sealable: boolean;
}

export interface Neighbours {
  /** The parent chain, the item's own parent first; it stops at a discarded parent. */
  readonly above: readonly Neighbour[];
  /** Every item linked part-of this one, discarded ones too, by key. */
  readonly parts: readonly Neighbour[];
  /** Every item that links to this one by another relation, with the relation. */
  readonly into: readonly (Neighbour & { readonly rel: LinkRel })[];
  /** Each item this one links to, by its id. */
  readonly out: ReadonlyMap<string, Neighbour>;
}

type Row = Neighbour & { readonly side: 'above' | 'part' | 'in' | 'out'; readonly rel: LinkRel | null };

/** The items an item links to by id: a link to a record, a box, a view, or anything outside names no item. */
const linkedIds = (item: ItemState): string[] => [...new Set(item.links.filter((l) => !l.target.includes(':') && !l.target.includes('#') && l.rel !== 'decision').map((l) => l.target))];

/** The items around `item` as `p` sees them, read once a request. */
export function neighboursOf(ctx: AppContext, p: Principal, item: ItemState): Promise<Neighbours> {
  return once(`neighbours\n${item.id}\n${p.userId}`, ['item_rows', 'item_links', 'item_kinds', 'workspaces', 'grants', 'item_named', 'person_managers'], async () => {
    const vis = visibleWhere(await reachOf(ctx, p), 4);
    const rows = await ctx.dbRead.query<Row>(
      `with recursive up(id, depth) as (select parent_id, 1 from items where id = $2 and parent_id is not null
         union all select i.parent_id, up.depth + 1 from items i join up on i.id = up.id where i.parent_id is not null and up.depth < ${CHAIN_MAX}),
       near(id, side, rel, n) as (
         select id, 'above', null::text, depth from up
         union all select l.item_id, 'part', null, 0 from item_links l where l.rel = 'part-of' and l.target = $2
         union all select l.item_id, 'in', l.rel, 0 from item_links l where l.target = $2 and l.rel <> 'part-of'
         union all select t, 'out', null, 0 from unnest($3::text[]) t)
       select near.side, near.rel, i.id, i.key, i.title, i.state, i.class, w.slug as workspace, k.definition, k.root, i.owner_kind, i.owner_id, i.holders, i.grade, i.state_since, i.created_at, i.asker_id, i.askers, i.workspace_id,
              i.discarded is not null as discarded, (w.area_of is not null and w.owner_user_id is null) as sealable, (${vis.sql}) as seen
         from near join item_rows i on i.id = near.id join workspaces w on w.id = i.workspace_id join item_kinds k on k.id = i.kind_id
        where i.org_id = $1
        order by near.side, near.n, i.key`,
      [item.orgId, item.id, linkedIds(item), ...vis.params],
    );
    const of = (side: Row['side']) => rows.filter((r) => r.side === side);
    return {
      above: of('above'),
      parts: of('part'),
      into: of('in').map((r) => ({ ...r, rel: r.rel! })),
      out: new Map(of('out').map((r) => [r.id, r])),
    };
  });
}

/** Whether the reader may see a neighbour as an item: it is theirs to see, and not discarded. */
export const shown = (n: Neighbour): boolean => n.seen && !n.discarded;
