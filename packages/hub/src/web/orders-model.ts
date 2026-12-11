/**
 * One log of orders at three heights (VAN-5049 points 16 and 17). The
 * order's own page reads its events whole; a space and a person read the
 * same events, one row per order: whose move it is, its goals so far, and
 * the newest line its log holds. No second log is kept.
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { find, type Row } from '../tracking/read.ts';
import type { FindQuery } from '../tracking/where.ts';
import { itemHref } from './item-href.ts';
import { MOVES, type OrderMove } from '../tracking/order.ts';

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
  /** Its goals, and how many of them closed. */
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
  const ids =
    'person' in of
      ? undefined
      : (
          await ctx.dbRead.query<{ id: string }>(
            `select distinct o.id from items o join item_kinds k on k.id = o.kind_id
              where o.org_id = $1 and coalesce(k.definition ->> 'root', k.definition ->> 'base') = 'order'
                and (o.workspace_id = $2 or exists (select 1 from item_links l join items g on g.id = l.target where l.item_id = o.id and l.rel = 'waits-on' and g.workspace_id = $2))`,
            [p.orgId, of.workspace],
          )
        ).map((r) => r.id);
  if (ids && !ids.length) return { rows: [], moves: { run: 0, machine: 0, person: 0 } };
  const base: FindQuery = { bases: ['order'], ...(ids ? { ids } : { owner: 'me' }) };
  const [open, closed] = await Promise.all([find(ctx, p, { ...base, open: true, limit: ORDERS_SHOWN }), find(ctx, p, { ...base, classes: ['done', 'parked'], limit: CLOSED_SHOWN })]);
  const rows = [...open.rows, ...closed.rows];
  const facts = rows.length
    ? await ctx.dbRead.query<{ key: string; done: number; total: number; line: string | null; at: Date | null }>(
        `select o.key,
                (select count(*)::int from item_links l join items g on g.id = l.target where l.item_id = o.id and l.rel = 'waits-on' and g.class in ('done', 'parked')) as done,
                (select count(*)::int from item_links l where l.item_id = o.id and l.rel = 'waits-on') as total,
                t.data ->> 'news' as line, t.at
           from items o left join lateral (select e.data, e.at from item_events e where e.item_id = o.id and e.type = 'told' order by e.position desc limit 1) t on true
          where o.org_id = $1 and o.key = any($2::text[])`,
        [p.orgId, rows.map((r) => r.key)],
      )
    : [];
  const by = new Map(facts.map((f) => [f.key, f]));
  const moveOf = (r: Row): OrderMove | null => (r.class === 'in-progress' ? (MOVES.find((m) => m === r.labels['move']) ?? null) : null);
  const view = rows.map((r): OrderRow => {
    const f = by.get(r.key);
    return { key: r.key, title: r.title, href: itemHref(r.workspace, r.key), move: moveOf(r), class: r.class, goals: { done: f?.done ?? 0, total: f?.total ?? 0 }, line: f?.line && f.at ? { text: f.line, at: f.at.toISOString() } : null };
  });
  const at = (o: OrderRow): number => (o.line ? Date.parse(o.line.at) : 0);
  const sorted = [...view.filter((o) => o.class === 'in-progress').sort((a, b) => at(b) - at(a)), ...view.filter((o) => o.class !== 'in-progress')];
  const moves = { run: 0, machine: 0, person: 0 };
  for (const o of sorted) if (o.move) moves[o.move]++;
  return { rows: sorted, moves };
}
