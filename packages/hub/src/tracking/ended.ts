/**
 * How work that was dropped ended, for whoever waited on it: its last
 * state and the day, the reason written on the move, and the work that
 * took its place. An item here is read from its own events, and a ticket
 * from what its connector last read of it, so both say the same things.
 */
import type { Ended, NextWork } from '@vantage/connectors';
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { dayOf } from '../day.ts';
import type { Db } from '../db/db.ts';
import { itemLink } from '../text/links.ts';
import { reachOf, visibleWhere, type Found } from './access.ts';
import { stateOf, type KindDef } from './kinds.ts';
import { EDITED, UNRETRACTED } from './note-sql.ts';
import type { ItemState } from './state.ts';

/** The most of a reason one ending carries, and the most work that took its place. */
const WHY_MAX = 1_000;
const NEXT_MAX = 5;

/** Which of the items that took its place a reader may be told of, as SQL on the item `i`, with its parameters numbered from `next`. */
export type Sees = (next: number) => { readonly sql: string; readonly params: readonly unknown[] };

/** An item that was dropped: which one it is, and how it ended. */
export interface EndedItem extends Ended {
  readonly key: string;
  readonly title: string;
  readonly workspace: string;
  /** The space of each item that took its place, by its key. */
  readonly spaces: Readonly<Record<string, string>>;
}

/** How each of these items ended, by id; one that is not dropped is left out. A retracted reason is never told. */
export async function endedItems(db: Db, ids: readonly string[], sees: Sees): Promise<Map<string, EndedItem>> {
  if (!ids.length) return new Map();
  const rows = await db.query<{ id: string; key: string; title: string; state: string; state_since: Date; definition: KindDef; workspace: string; why: string | null }>(
    `select i.id, i.key, i.title, i.state, i.state_since, k.definition, w.slug as workspace,
            (select case when ${UNRETRACTED('e')} then coalesce(${EDITED('e')}, e.data ->> 'note') end from item_events e where e.item_id = i.id and e.type = 'moved' order by e.position desc limit 1) as why
       from items i join item_kinds k on k.id = i.kind_id join workspaces w on w.id = i.workspace_id where i.id = any($1::text[]) and i.class = 'parked'`,
    [[...ids]],
  );
  if (!rows.length) return new Map();
  const may = sees(2);
  const next = await db.query<{ of: string; key: string; title: string; state: string; class: ItemState['class']; definition: KindDef; workspace: string }>(
    `select distinct n.of, i.key, i.title, i.state, i.class, k.definition, w.slug as workspace
       from (select target as of, item_id as id from item_links where rel in ('came-from', 'follows') and target = any($1::text[])
             union select item_id, target from item_links where rel = 'duplicates' and item_id = any($1::text[])) n
       join items i on i.id = n.id join item_kinds k on k.id = i.kind_id join workspaces w on w.id = i.workspace_id
      where i.class <> 'parked' and ${may.sql} order by i.key`,
    [rows.map((r) => r.id), ...may.params],
  );
  return new Map(
    rows.map((r) => {
      const took = next.filter((n) => n.of === r.id).slice(0, NEXT_MAX);
      const why = r.why?.trim().slice(0, WHY_MAX);
      return [
        r.id,
        {
          key: r.key,
          title: r.title,
          workspace: r.workspace,
          state: stateOf(r.definition, r.state)?.text ?? r.state,
          on: dayOf(r.state_since),
          ...(why ? { why } : {}),
          next: took.map((n): NextWork => ({ key: n.key, title: n.title, class: n.class })),
          spaces: Object.fromEntries(took.map((n) => [n.key, n.workspace])),
        },
      ];
    }),
  );
}

/** What this reader may see of the items that took another's place. */
export async function readerSees(ctx: AppContext, p: Principal): Promise<Sees> {
  const reach = await reachOf(ctx, p);
  return (next) => visibleWhere(reach, next);
}

/** How one dropped item ended, as another hub's connector reads it; null while it is not dropped. */
export async function endedOf(ctx: AppContext, p: Principal, f: Found): Promise<Ended | null> {
  const e = (await endedItems(ctx.dbRead, [f.item.id], await readerSees(ctx, p))).get(f.item.id);
  if (!e) return null;
  return { state: e.state, on: e.on, ...(e.why ? { why: e.why } : {}), next: e.next.map((n) => ({ ...n, url: itemLink(ctx, e.spaces[n.key]!, n.key) })) };
}
