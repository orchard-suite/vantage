/**
 * The two fuses on starting a builder (VAN-3200). Every start is a
 * person's: an order starts its items because a person gave it. The fuses
 * only hold a start, quiet until one trips:
 *
 * - Builders at once: `builders` on a steering scope's rules, the most
 *   builders at work under it across all its programs; on the root scope,
 *   the estate's. A walk-in counts, and is never held by it.
 * - Spend: the house's cap, or the order's person's limit for all their
 *   agents (VAN-3054), read live from each run's own spend reports.
 *
 * Past either, the order check starts nothing and the order is held, with
 * the line this answers; it starts by itself once the fuse lets go.
 */
import type { AppContext } from '../context.ts';
import type { Db } from '../db/db.ts';
import { seatsOf, steeringOf, treeOf, type Tree } from '../steering/rules.ts';
import { reached, reachedText, tellAtWork, tellReached, type Standing, type Whose } from './budget.ts';
import { AT_WORK, ORDER_ITEMS } from './order-items.ts';

/** An item a builder works now, as the builder limit counts it. */
export interface AtWork {
  readonly key: string;
  readonly title: string;
  /** Its scope, else its workspace's. */
  readonly scope: string | null;
  /** Its workspace, for its link. */
  readonly workspace: string;
}

/**
 * Every builder at work in the organization: an item of an open order,
 * planned or walk-in, that a builder is at (`AT_WORK`).
 */
export async function buildersAtWork(db: Db, orgId: string): Promise<AtWork[]> {
  return db.query<AtWork>(
    `select distinct on (g.id) g.key, g.title, coalesce(g.scope, w.scope) as scope, w.slug as workspace
       from items o join item_kinds k on k.id = o.kind_id and k.root = 'order'
       join ${ORDER_ITEMS} l on l.order_id = o.id
       join items g on g.id = l.item_id
       join workspaces w on w.id = g.workspace_id
      where o.org_id = $1 and o.class = 'in-progress' and g.class not in ('done', 'parked') and ${AT_WORK}
      order by g.id`,
    [orgId],
  );
}

/** Whether a scope sits at or under another; work in no scope sits under each root of the tree, so the estate's number counts it. */
function under(tree: Tree, scope: string | null, root: string): boolean {
  if (scope === null) return tree.parents.get(root) === null;
  const seen = new Set<string>();
  for (let at: string | null | undefined = scope; at && !seen.has(at); at = tree.parents.get(at)) {
    if (at === root) return true;
    seen.add(at);
  }
  return false;
}

/** A limit that holds a start: spend, or the builders at once of one steering scope. */
export type Limit = 'spend' | `builders/${string}`;

/** What holds one item: the limit, and the line on its order. */
export interface Hold {
  readonly limit: Limit;
  readonly line: string;
}

/** What may start, item by item, in the order asked. */
export interface Fuses {
  /** What keeps this item from starting now; undefined when it may. Each item that may start takes its room. */
  readonly hold: (item: { readonly id: string; readonly scope: string | null }) => Hold | undefined;
}

const named = (x: Pick<AtWork, 'key' | 'title'>): string => `${x.key} (${x.title})`;

/** The person's limit or the house's cap, tripped, as the line on a held order. */
function spendLine(whose: Whose, hit: Standing): string {
  return `Paused: ${whose === 'house' ? "the house's spend cap" : "your agents' limit"} is reached, ${reachedText(hit)}. It starts when that lifts (VAN-3200)`;
}

/**
 * Reads both fuses once for a pass over one order. The spend fuse holds
 * every item; when it trips, its person hears one line and every builder at
 * work is told, each once in the window. The builder fuse gives out the
 * room left under each steering scope that sets `builders`.
 */
export async function fusesFor(ctx: AppContext, orgId: string, person: string | null): Promise<Fuses> {
  const hit = await reached(ctx.db, orgId, { personId: person });
  if (hit && (hit.whose === 'house' || hit.whose === 'person')) {
    if (person) await tellReached(ctx, orgId, [person], hit.whose === 'house' ? 'Every agent in the house' : 'Your agents', hit.standing);
    await tellAtWork(ctx, orgId, hit.standing);
    const line = spendLine(hit.whose, hit.standing);
    return { hold: () => ({ limit: 'spend', line }) };
  }
  const steering = await steeringOf(ctx.db, orgId);
  if (![...steering.values()].some((s) => s.rules.builders !== undefined)) return { hold: () => undefined };
  const [tree, atWork] = await Promise.all([treeOf(ctx.db, orgId), buildersAtWork(ctx.db, orgId)]);
  const taken = new Map<string, number>();
  return {
    hold: (item) => {
      const depts = item.scope === null ? [...steering.keys()].filter((d) => tree.parents.get(d) === null) : seatsOf(item.scope, tree, steering).map((s) => s.dept);
      const seats = depts.filter((d) => steering.get(d)?.rules.builders !== undefined).map((dept) => ({ dept }));
      for (const s of seats) {
        const limit = steering.get(s.dept)!.rules.builders!;
        const busy = atWork.filter((w) => under(tree, w.scope, s.dept));
        if (busy.length + (taken.get(s.dept) ?? 0) < limit) continue;
        const list = busy.slice(0, 5).map(named).join(', ');
        return { limit: `builders/${s.dept}`, line: `Paused: ${s.dept} runs ${limit} builder${limit === 1 ? '' : 's'} at once${list ? `, and ${list}${busy.length > 5 ? `, and ${busy.length - 5} more` : ''} ${busy.length === 1 ? 'is' : 'are'} at work` : ''}. It starts when one finishes (VAN-3200)` };
      }
      for (const s of seats) taken.set(s.dept, (taken.get(s.dept) ?? 0) + 1);
      return undefined;
    },
  };
}

/** The most builders at once that work in a scope may take, the tightest seat over it; undefined when no seat sets one. */
export async function buildersLimit(db: Db, orgId: string, scope: string | null): Promise<number | undefined> {
  const steering = await steeringOf(db, orgId);
  const tree = await treeOf(db, orgId);
  const depts = scope === null ? [...steering.keys()].filter((d) => tree.parents.get(d) === null) : seatsOf(scope, tree, steering).map((s) => s.dept);
  const limits = depts.flatMap((d) => (steering.get(d)?.rules.builders !== undefined ? [steering.get(d)!.rules.builders!] : []));
  return limits.length ? Math.min(...limits) : undefined;
}

/** How full the builder limit over a scope is now: the builders at work under its tightest seat, and that seat's number; with no seat, every builder at work. */
export async function buildersStanding(db: Db, orgId: string, scope: string | null): Promise<{ readonly at: number; readonly of?: number; readonly work: readonly AtWork[] }> {
  const [steering, tree, atWork] = await Promise.all([steeringOf(db, orgId), treeOf(db, orgId), buildersAtWork(db, orgId)]);
  const depts = scope === null ? [...steering.keys()].filter((d) => tree.parents.get(d) === null) : seatsOf(scope, tree, steering).map((s) => s.dept);
  let best: { at: number; of: number; work: AtWork[] } | undefined;
  for (const d of depts) {
    const of = steering.get(d)?.rules.builders;
    if (of === undefined) continue;
    const work = atWork.filter((w) => under(tree, w.scope, d));
    if (!best || of - work.length < best.of - best.at) best = { at: work.length, of, work };
  }
  return best ?? { at: atWork.length, work: atWork };
}
