/**
 * The order an item's page leads with (VANW-2145): the item itself when it
 * is an open order, else the open order that holds it, as an item or as a
 * part under one. It says whose move the order is, and, when nothing can
 * start its items, why and how its person mends it (order-reach.ts).
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { findItem, type Found } from '../tracking/access.ts';
import { isOrder, orderMoveOf } from '../tracking/order.ts';
import { OPEN_ORDER } from '../tracking/order-measures.ts';
import { orderReach, type Unreached } from '../tracking/order-reach.ts';
import { people } from '../tracking/read.ts';
import { itemUrl } from './work-page.ts';
import { ORDER_ITEMS } from '../tracking/order-items.ts';

/** How far up an item's parents the order is looked for. */
const DEPTH = 6;

export interface OrderLead {
  readonly key: string;
  readonly title: string;
  readonly url: string;
  /** The page is the order's own. */
  readonly self: boolean;
  /** Whose move the order is, in a sentence. */
  readonly says: string;
  /** Nothing can start its items: why, and the fix. */
  readonly stuck?: Unreached;
}

/** The open order the reader may see that holds this item, newest first; none when no order does. */
async function holding(ctx: AppContext, p: Principal, f: Found): Promise<Found | undefined> {
  const rows = await ctx.dbRead.query<{ key: string }>(
    `with recursive up(id, depth) as (
       select $2::text, 0
       union select l.target, up.depth + 1 from item_links l join up on l.item_id = up.id where l.rel = 'part-of' and up.depth < ${DEPTH}
     )
     select o.key from items o join item_kinds k on k.id = o.kind_id
      where o.org_id = $1 and ${OPEN_ORDER}
        and exists (select 1 from ${ORDER_ITEMS} l where l.order_id = o.id and l.item_id in (select id from up))
      order by o.created_at desc limit 3`,
    [p.orgId, f.item.id],
  );
  for (const r of rows) {
    const o = await findItem(ctx, p, r.key).catch(() => undefined);
    if (o) return o;
  }
  return undefined;
}

/** The order the page leads with, or none. */
export async function orderLeadOf(ctx: AppContext, p: Principal, f: Found): Promise<OrderLead | undefined> {
  const self = isOrder(f.kind.definition) && f.item.class === 'in-progress';
  const o = self ? f : await holding(ctx, p, f);
  if (!o) return undefined;
  const ownerId = o.item.owner?.kind === 'user' ? o.item.owner.id : null;
  const you = ownerId === p.userId;
  const name = you || !ownerId ? undefined : (await people(ctx, [ownerId])).get(ownerId);
  const n = you || !name ? { who: 'you', whose: 'your' } : { who: name, whose: `${name}'s` };
  const stuck = await orderReach(ctx.dbRead, o.item, n);
  const move = orderMoveOf(o.item);
  const says = stuck
    ? stuck.why
    : move === 'person'
      ? `It waits on ${n.who}.`
      : move === 'machine'
        ? `Its items run on ${n.whose} machine.`
        : move === 'run'
          ? 'Agents work its items.'
          : move === 'proof'
            ? 'Its items are built. Each finishes on its own once the hub sees it released.'
            : move === 'held'
              ? 'A limit holds its next item. The hub starts it once the limit lets go.'
            : 'It is about to start its first item.';
  // A plan's order is known by its plan (VAN-3211): an item it carries leads with the plan.
  const plan = self ? undefined : (await ctx.dbRead.query<{ key: string; title: string; slug: string }>(
    `select p.key, p.title, w.slug from item_links l join items p on p.id = l.target join item_kinds k on k.id = p.kind_id and k.root = 'plan' join workspaces w on w.id = p.workspace_id
      where l.item_id = $1 and l.rel = 'waits-on' order by l.ord limit 1`, [o.item.id]))[0];
  if (plan) return { key: plan.key, title: plan.title, url: itemUrl(plan.slug, plan.key), self, says, ...(stuck ? { stuck } : {}) };
  const slug = (await ctx.dbRead.query<{ slug: string }>('select slug from workspaces where id = $1', [o.item.workspaceId]))[0]?.slug ?? '';
  return { key: o.item.key, title: o.item.title, url: itemUrl(slug, o.item.key), self, says, ...(stuck ? { stuck } : {}) };
}
