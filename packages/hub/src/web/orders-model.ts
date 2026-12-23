/**
 * One log of orders at three heights (VAN-5049 points 16 and 17). The
 * order's own page reads its events whole; a space and a person read the
 * same events, one row per order: whose move it is, its items so far, and
 * the newest line its log holds. No second log is kept.
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { FIND_LIMIT, find, type Row } from '../tracking/read.ts';
import type { FindQuery } from '../tracking/where.ts';
import { itemHref } from './item-href.ts';
import { orderMoveOf, type OrderMove } from '../tracking/order.ts';
import { ORDER_ITEMS } from '../tracking/order-items.ts';

/** How many orders a space or a person lists: every open one, and the newest that closed. */
export const ORDERS_SHOWN = 20;
const CLOSED_SHOWN = 5;

/** One order as a space or a person reads it. */
export interface OrderRow {
  readonly key: string;
  readonly title: string;
  readonly href: string;
  /** Whose move it is while it is open. */
  readonly move: OrderMove | null;
  readonly class: Row['class'];
  /** Its items, and how many of them closed. */
  readonly goals: { readonly done: number; readonly total: number };
  /** The newest line of its log, and when it was written. */
  readonly line: { readonly text: string; readonly at: string } | null;
}

/** The orders a reader sees, newest log first among the open, then the newest closed. */
export interface OrdersView {
  readonly rows: readonly OrderRow[];
  /** How many open orders wait on each move. */
  readonly moves: Readonly<Record<OrderMove, number>>;
}

/** Where to read orders from: the reader's own, or every order that waits on a space's work or lives in it. */
export type OrdersOf = { readonly person: true } | { readonly workspace: string };

/** The orders of a person, or of a space, as rows the reader may see. */
export async function ordersView(ctx: AppContext, p: Principal, of: OrdersOf): Promise<OrdersView> {
  if ('workspace' in of) return (await ordersOf(ctx, p, [of.workspace])).get(of.workspace)!;
  return (await viewsOf(ctx, p.orgId, new Map([['', await listed(ctx, p, { bases: ['order'], owner: 'me' }, ORDERS_SHOWN, CLOSED_SHOWN)]]))).get('')!;
}

interface Listed {
  readonly open: readonly Row[];
  readonly closed: readonly Row[];
}

/** Every open order, up to `open`, and the newest closed, up to `closed`, of a query. */
async function listed(ctx: AppContext, p: Principal, base: FindQuery, open: number, closed: number): Promise<Listed> {
  const [o, c] = await Promise.all([find(ctx, p, { ...base, open: true, limit: open }), find(ctx, p, { ...base, classes: ['done', 'parked'], limit: closed })]);
  return { open: o.rows, closed: c.rows };
}

/**
 * The orders of several spaces, each as its own view, read together: every
 * order that waits on a space's work or lives in it. While they fit in one
 * page they are listed once and shared out, in the order the list keeps.
 */
export async function ordersOf(ctx: AppContext, p: Principal, workspaces: readonly string[]): Promise<Map<string, OrdersView>> {
  const pairs = workspaces.length
    ? await ctx.dbRead.query<{ ws: string; id: string; key: string }>(
        `select distinct w.ws, o.id, o.key from unnest($2::text[]) as w(ws) join items o on o.org_id = $1 join item_kinds k on k.id = o.kind_id
          where k.root = 'order' and (o.workspace_id = w.ws or exists (select 1 from ${ORDER_ITEMS} l join items g on g.id = l.item_id where l.order_id = o.id and g.workspace_id = w.ws))`,
        [p.orgId, [...new Set(workspaces)]],
      )
    : [];
  const of = new Map(workspaces.map((w) => [w, [] as { id: string; key: string }[]]));
  for (const r of pairs) of.get(r.ws)!.push(r);
  const ids = [...new Set(pairs.map((r) => r.id))];
  const lists = new Map<string, Listed>();
  if (ids.length && ids.length <= FIND_LIMIT) {
    const all = await listed(ctx, p, { bases: ['order'], ids }, FIND_LIMIT, FIND_LIMIT);
    for (const [w, mine] of of) {
      const keys = new Set(mine.map((m) => m.key));
      lists.set(w, { open: all.open.filter((r) => keys.has(r.key)).slice(0, ORDERS_SHOWN), closed: all.closed.filter((r) => keys.has(r.key)).slice(0, CLOSED_SHOWN) });
    }
  } else {
    await Promise.all([...of].map(async ([w, mine]) => lists.set(w, mine.length ? await listed(ctx, p, { bases: ['order'], ids: mine.map((m) => m.id) }, ORDERS_SHOWN, CLOSED_SHOWN) : { open: [], closed: [] })));
  }
  return viewsOf(ctx, p.orgId, lists);
}

/** Each list's rows as a view, with what every order's log and items say, read once for them all. */
async function viewsOf(ctx: AppContext, orgId: string, lists: ReadonlyMap<string, Listed>): Promise<Map<string, OrdersView>> {
  const keys = [...new Set([...lists.values()].flatMap((l) => [...l.open, ...l.closed].map((r) => r.key)))];
  const facts = keys.length
    ? await ctx.dbRead.query<{ key: string; done: number; total: number; line: string | null; at: Date | null }>(
        `select o.key,
                (select count(*)::int from ${ORDER_ITEMS} l join items g on g.id = l.item_id where l.order_id = o.id and g.class in ('done', 'parked')) as done,
                (select count(*)::int from ${ORDER_ITEMS} l where l.order_id = o.id) as total,
                t.data ->> 'news' as line, t.at
           from items o left join lateral (select e.data, e.at from item_events e where e.item_id = o.id and e.type = 'told' order by e.position desc limit 1) t on true
          where o.org_id = $1 and o.key = any($2::text[])`,
        [orgId, keys],
      )
    : [];
  const by = new Map(facts.map((f) => [f.key, f]));
  return new Map(
    [...lists].map(([w, l]) => {
      const view = [...l.open, ...l.closed].map((r): OrderRow => {
        const f = by.get(r.key);
        return { key: r.key, title: r.title, href: itemHref(r.workspace, r.key), move: orderMoveOf(r) ?? null, class: r.class, goals: { done: f?.done ?? 0, total: f?.total ?? 0 }, line: f?.line && f.at ? { text: f.line, at: f.at.toISOString() } : null };
      });
      const at = (o: OrderRow): number => (o.line ? Date.parse(o.line.at) : 0);
      const sorted = [...view.filter((o) => o.class === 'in-progress').sort((a, b) => at(b) - at(a)), ...view.filter((o) => o.class !== 'in-progress')];
      const moves = { run: 0, machine: 0, person: 0, proof: 0, held: 0 };
      for (const o of sorted) if (o.move) moves[o.move]++;
      return [w, { rows: sorted, moves }];
    }),
  );
}
