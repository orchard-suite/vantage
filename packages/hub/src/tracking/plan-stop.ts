/**
 * Stop and Start again on a running sprint (VAN-3211). Only a person
 * does either. A Stop pauses every open item of the sprint in each open
 * order that carries it, so nothing in it starts again, and abort.ts
 * stops each builder at work on it at a safe point; its work so far is
 * kept, and the sprint stays running with nobody on it. Start again takes
 * the pause away, and the order starts what is free in the sprint's order.
 * Swap is a Stop of one sprint and a run of another, in one batch.
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { badRequest, HttpError } from '../http.ts';
import type { Found } from './access.ts';
import { itemTransaction } from './feed.ts';
import { inPersonsConversation } from './filing.ts';
import { sayAgain, setList } from './order-lists.ts';
import { ORDER_ITEMS } from './order-items.ts';
import { OPEN_ORDER } from './order-measures.ts';
import { actorOf } from './write.ts';

/** What an agent working by itself is told when it tries to stop or start a sprint again. */
export const A_PERSONS_SPRINT = "only a person stops a sprint or starts it again (VAN-3211): say what you would change in a note on the sprint";

interface Carried {
  readonly id: string;
  readonly key: string;
  readonly title: string;
  readonly claimed: boolean;
  readonly orders: string[];
}

/** The open items of a running plan, each with the open orders that carry it. */
async function carried(ctx: AppContext, planId: string): Promise<Carried[]> {
  const rows = await ctx.db.query<{ id: string; key: string; title: string; claimed: boolean; order_id: string | null }>(
    `select i.id, i.key, i.title, (i.claim_until is not null and i.claim_until > now() and i.claim_agent is not null) as claimed, oi.order_id
       from items i left join ${ORDER_ITEMS} oi on oi.item_id = i.id and exists (select 1 from items o join item_kinds k on k.id = o.kind_id where o.id = oi.order_id and ${OPEN_ORDER})
      where i.plan_id = $1 and i.class not in ('done', 'parked') order by i.plan_rank collate "C", i.key`,
    [planId],
  );
  const out = new Map<string, Carried>();
  for (const r of rows) {
    const x = out.get(r.id) ?? { key: r.key, id: r.id, title: r.title, claimed: r.claimed, orders: [] };
    if (r.order_id) x.orders.push(r.order_id);
    out.set(r.id, x);
  }
  return [...out.values()];
}

/** Refuses a Stop or a Start again that no person asked for, or of a plan that does not run. */
async function refuse(ctx: AppContext, p: Principal, f: Found): Promise<void> {
  if (!(await inPersonsConversation(ctx.db, p.orgId, actorOf(p)))) throw new HttpError(403, A_PERSONS_SPRINT);
  if (f.item.class !== 'in-progress') throw badRequest(`${f.item.key} (${f.item.title}) is not running; only a running sprint stops or starts again. A draft starts with a move to running`);
}

/** Pauses, or takes the pause from, every open item of a running plan in the orders that carry it, as the person. Answers the items and which of them a builder holds. */
export async function pausePlan(ctx: AppContext, p: Principal, f: Found, pause: boolean): Promise<{ open: number; claimed: string[]; ids: string[] }> {
  await refuse(ctx, p, f);
  const items = await carried(ctx, f.item.id);
  const orders = new Map<string, Carried[]>();
  for (const x of items) for (const o of x.orders) orders.set(o, [...(orders.get(o) ?? []), x]);
  const actor = actorOf(p);
  await itemTransaction(ctx.db, async (tx) => {
    for (const [o, its] of orders) {
      const keys = its.map((x) => x.key);
      await setList(tx, p.orgId, o, 'paused', pause ? { add: keys } : { drop: keys }, actor);
      if (!pause) await sayAgain(tx, p.orgId, o, its.filter((x) => !x.claimed), actor);
    }
  });
  return { open: items.length, claimed: items.filter((x) => x.claimed).map((x) => x.key), ids: items.map((x) => x.id) };
}
