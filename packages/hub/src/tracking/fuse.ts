/**
 * The two fuses on starting a builder (VAN-3200). Every start is a
 * person's: the hub starts an item because a person gave it a go. The fuses
 * only hold a start, quiet until one trips:
 *
 * - Builders at once: `builders` on a steering scope's rules, the most
 *   builders at work under it across all its programs; on the root scope,
 *   the estate's. A walk-in counts, and is never held by it.
 * - Spend: the house's cap, or the limit of the person who started it, for all their
 *   agents (VAN-3054), read live from each run's own spend reports, or what
 *   agents may spend building in the item's workspace (space-budget.ts),
 *   which holds that workspace's items alone. A start is held too while an
 *   admin has the model turned off for its person. None of them asks which
 *   computer the builder runs on, and a person's allowance for chats holds
 *   no builder (sprout/purse.ts).
 *
 * Past either, the check starts nothing and the item's go is held, with
 * the line this answers; it starts by itself once the fuse lets go.
 */
import type { AppContext } from '../context.ts';
import type { Db } from '../db/db.ts';
import { purseOf } from '../sprout/purse.ts';
import { seatsOf, steeringOf, treeOf, type Tree } from '../steering/rules.ts';
import { reached, reachedText, tellAtWork, tellReached, type Standing, type Whose } from './budget.ts';
import { AT_WORK, GO_OPEN } from './go.ts';
import { runAsks } from './run-asks.ts';
import { spacesOver, tellSpaces } from './space-budget.ts';

/** An item a builder works now, as the builder limit counts it. */
export interface AtWork {
  readonly key: string;
  readonly title: string;
  /** Its scope, else its workspace's. */
  readonly scope: string | null;
  /** Its workspace, for its link. */
  readonly workspace: string;
  /** The item it is a part of, by id. */
  readonly parent: string | null;
}

/**
 * Every builder at work in the organization: an item with an open go,
 * planned or walk-in, that a builder is at (`AT_WORK`) and has not stopped
 * at to ask its person in the app it runs in.
 */
export async function buildersAtWork(db: Db, orgId: string): Promise<AtWork[]> {
  return db.query<AtWork>(
    `select g.key, g.title, coalesce(g.scope, w.scope) as scope, w.slug as workspace, g.parent_id as parent
       from items g join workspaces w on w.id = g.workspace_id
      where g.org_id = $1 and ${GO_OPEN} and ${AT_WORK} and not ${runAsks('g')}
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

/** Every builder limit of the organization by the scope that sets it, and the ones work in a scope takes a place under. */
export async function builderSeats(db: Db, orgId: string): Promise<{ readonly limits: ReadonlyMap<string, number>; readonly seats: (scope: string | null) => readonly string[] }> {
  const [steering, tree] = await Promise.all([steeringOf(db, orgId), treeOf(db, orgId)]);
  const limits = new Map([...steering].flatMap(([d, s]) => (s.rules.builders === undefined ? [] : [[d, s.rules.builders] as const])));
  return { limits, seats: (scope) => [...limits.keys()].filter((d) => under(tree, scope, d)) };
}

/** What holds a start: a yes from someone who may start builders in its space (VAN-2045), spend, the builders at once of one steering scope, the lock of an agent of the hub's at work on the item (lock.ts), or `review`, its person's answer to what its plan's check would change (plan-held.ts). */
export type Limit = 'right' | 'spend' | 'lock' | 'review' | `builders/${string}`;

/** What holds one item: the limit, and the line on its go. */
export interface Hold {
  readonly limit: Limit;
  readonly line: string;
}

/** What may start, item by item, in the order asked. */
export interface Fuses {
  /** What keeps this item from starting now; undefined when it may. Each item that may start takes its room. */
  readonly hold: (item: { readonly id: string; readonly scope: string | null; readonly space: string }) => Hold | undefined;
}

const named = (x: Pick<AtWork, 'key' | 'title'>): string => `${x.key} (${x.title})`;

/** The person's limit or the house's cap, tripped, as the line on a held start. */
function spendLine(whose: Whose, hit: Standing): string {
  return `Paused: ${whose === 'house' ? "the house's spend cap" : "your agents' limit"} is reached, ${reachedText(hit)}. It starts when that lifts (VAN-3200)`;
}

/**
 * Reads both fuses once for a pass over the work one person started. A limit on
 * every agent holds every item, and a workspace's its own; when it trips, its person hears one line and every builder at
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
  const over = await spacesOver(ctx.db, orgId);
  await tellSpaces(ctx, orgId, person, over);
  const spent = person ? (await purseOf(ctx, ctx.db, { org_id: orgId, user_id: person, works: 'start' })).refusal : undefined;
  const past = (space: string): Hold | undefined => {
    if (spent) return { limit: 'spend', line: `Paused: ${spent.message}. It starts when that lifts` };
    const at = over.get(space);
    return at ? { limit: 'spend', line: `Paused: its space's limit for builders is reached, ${reachedText(at)}. It starts when that resets, or when an admin raises it` } : undefined;
  };
  const steering = await steeringOf(ctx.db, orgId);
  if (![...steering.values()].some((s) => s.rules.builders !== undefined)) return { hold: (item) => past(item.space) };
  const [tree, atWork] = await Promise.all([treeOf(ctx.db, orgId), buildersAtWork(ctx.db, orgId)]);
  const taken = new Map<string, number>();
  return {
    hold: (item) => {
      const held = past(item.space);
      if (held) return held;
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
export async function buildersStanding(db: Db, orgId: string, scope: string | null, held: Promise<AtWork[]> = buildersAtWork(db, orgId)): Promise<{ readonly at: number; readonly of?: number; readonly work: readonly AtWork[] }> {
  const [steering, tree, atWork] = await Promise.all([steeringOf(db, orgId), treeOf(db, orgId), held]);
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
