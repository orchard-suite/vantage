/**
 * A plan's graph, as the hub works it out (VAN-3211). One thing sets build
 * order: the waits between items. When work joins a plan that is open, the
 * hub writes the waits the work's own links already show, with no model
 * call, and each wait's event says why:
 *
 * - an item that changes or retires a box waits on the open item that
 *   adds it;
 * - an item that names a feature waits on the open item that adds that
 *   feature (`adds: feature:<key>`), unless the catalog says the feature is
 *   past planned.
 *
 * Then it orders a draft: an item before everything that waits on it,
 * then the item more open work waits behind, then priority, then the
 * place it had.
 *
 * A person's hand stands over both. A wait anyone but the hub took away
 * is never written again, and an item a person placed keeps its place:
 * the hub orders the rest around it. The hub takes no wait away.
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import type { Db } from '../db/db.ts';
import { badRequest, HttpError } from '../http.ts';
import { factsOf, keysOf, lastPart } from '../catalog/features.ts';
import { personPrincipal } from '../models/desk.ts';
import { findItem } from './access.ts';
import { itemTransaction } from './feed.ts';
import { inPersonsConversation } from './filing.ts';
import { membersOf, namedBy } from './gate.ts';
import { kindById } from './kinds.ts';
import { featureTarget, linkText, waitsLoop } from './links.ts';
import { isPlan, planName } from './plans.ts';
import { rankBetween } from './rank.ts';
import type { EventData, ItemState } from './state.ts';
import { append, HUB, stateById } from './store.ts';
import { actorOf, repeat, type WriteAnswer } from './write.ts';
import { queuePlanLook } from '../jobs/plan-queue.ts';

const OPEN = "not in ('done', 'parked')";
const PRIORITIES = ['highest', 'high', 'medium', 'low', 'lowest'];
/** Where work with no priority sorts: with medium. */
const NO_PRIORITY = 2;

/** One item of a plan, as the ordering reads it, in the plan's order. */
export interface Ranked {
  readonly id: string;
  readonly rank: string;
  /** Not done and not set aside. */
  readonly open: boolean;
  /** A person gave it this place. */
  readonly pinned: boolean;
  /** Its place among the priorities, first the most pressing. */
  readonly priority: number;
  /** The items it waits on, by id. */
  readonly waits: readonly string[];
}

/**
 * The hub's order of a plan. A closed item and one a person placed keep
 * their places. The rest fill the places between, each before everything
 * that waits on it, then the one more open work waits behind, then
 * priority, then the place it had.
 */
export function hubOrder(items: readonly Ranked[]): string[] {
  const open = new Set(items.filter((x) => x.open).map((x) => x.id));
  const free = items.filter((x) => x.open && !x.pinned);
  const waiters = new Map<string, string[]>();
  for (const x of items) if (x.open) for (const on of x.waits) if (open.has(on)) waiters.set(on, [...(waiters.get(on) ?? []), x.id]);
  const behind = (id: string): number => {
    const seen = new Set<string>();
    const walk = [id];
    while (walk.length) for (const w of waiters.get(walk.pop()!) ?? []) if (!seen.has(w)) (seen.add(w), walk.push(w));
    return seen.size;
  };
  const place = new Map(items.map((x, i) => [x.id, i]));
  const weight = new Map(free.map((x) => [x.id, behind(x.id)]));
  const first = (a: Ranked, b: Ranked): number => weight.get(b.id)! - weight.get(a.id)! || a.priority - b.priority || place.get(a.id)! - place.get(b.id)!;
  const left = new Map(free.map((x) => [x.id, x]));
  const ordered: string[] = [];
  while (left.size) {
    const ready = [...left.values()].filter((x) => !x.waits.some((on) => left.has(on)));
    // Waits that loop are refused when written; data from before that still gets an order.
    const next = (ready.length ? ready : [...left.values()]).sort(first)[0]!;
    ordered.push(next.id);
    left.delete(next.id);
  }
  let n = 0;
  return items.map((x) => (x.open && !x.pinned ? ordered[n++]! : x.id));
}

/** The ranks an order needs: only for an item whose rank no longer fits its place. An item that keeps its place keeps its rank. */
export function ranksFor(items: readonly Ranked[], order: readonly string[]): { id: string; rank: string }[] {
  const by = new Map(items.map((x) => [x.id, x]));
  const fixed = (id: string): boolean => !by.get(id)!.open || by.get(id)!.pinned;
  const out: { id: string; rank: string }[] = [];
  let prev = '';
  for (let i = 0; i < order.length; i++) {
    const x = by.get(order[i]!)!;
    if (fixed(x.id)) {
      // Two fixed items that share a rank cannot be ordered around; the plan keeps the order it has.
      if (x.rank <= prev) return [];
      prev = x.rank;
      continue;
    }
    const wall = order.slice(i + 1).find(fixed);
    const next = wall ? by.get(wall)!.rank : null;
    if (x.rank > prev && (next === null || x.rank < next)) prev = x.rank;
    else {
      if (next !== null && prev >= next) return [];
      prev = rankBetween(prev, next);
      out.push({ id: x.id, rank: prev });
    }
  }
  return out;
}

/** A wait the model shows: the item, what it waits on, and why in one line. */
interface Shown {
  readonly item: string;
  readonly on: string;
  readonly why: string;
}

/** An item that changes or retires a box waits on the open item that adds it, in its plan or its space. */
async function boxWaits(ctx: AppContext, orgId: string, planId: string): Promise<Shown[]> {
  const rows = await ctx.db.query<{ item: string; on_id: string; on_key: string; rel: 'changes' | 'retires'; target: string }>(
    `select a.id as item, b.id as on_id, b.key as on_key, la.rel, la.target
       from items a join item_links la on la.item_id = a.id and la.rel in ('changes', 'retires')
       join item_links lb on lb.rel = 'adds' and lb.target = la.target and lb.item_id <> a.id
       join items b on b.id = lb.item_id
      where a.org_id = $1 and a.plan_id = $2 and a.class ${OPEN} and b.org_id = $1 and b.class ${OPEN}
        and (b.plan_id = a.plan_id or b.workspace_id = a.workspace_id)
        and not exists (select 1 from item_links x where x.item_id = a.id and x.rel = 'adds' and x.target = la.target)
      order by a.key, b.key`,
    [orgId, planId],
  );
  return Promise.all(rows.map(async (r) => ({ item: r.item, on: r.on_id, why: `It ${r.rel} ${await linkText(ctx, r.rel, r.target)}, which ${r.on_key} adds.` })));
}

/** An item that names a feature waits on the open item that adds that feature, while the catalog does not say the feature is past planned. */
async function featureWaits(ctx: AppContext, orgId: string, plan: ItemState): Promise<Shown[]> {
  const items = await ctx.db.query<{ id: string; workspace_id: string; feature: string }>(
    `select id, workspace_id, labels ->> 'feature' as feature from items where org_id = $1 and plan_id = $2 and class ${OPEN} and coalesce(labels ->> 'feature', '') <> '' order by key`,
    [orgId, plan.id],
  );
  const named = new Map(items.map((i) => [i.id, keysOf(i.feature)]));
  const targets = [...new Set([...named.values()].flat().map(featureTarget))];
  if (!targets.length) return [];
  const adders = await ctx.db.query<{ id: string; key: string; workspace_id: string; plan_id: string | null; target: string }>(
    `select b.id, b.key, b.workspace_id, b.plan_id, l.target from item_links l join items b on b.id = l.item_id
      where l.rel = 'adds' and l.target = any($2::text[]) and b.org_id = $1 and b.class ${OPEN} order by b.key`,
    [orgId, targets],
  );
  if (!adders.length) return [];
  // Read as the plan's owner, as a page that shows the feature would; with no catalog, or no answer, the open item that adds it is the word.
  const owner = plan.owner?.kind === 'user' ? await personPrincipal(ctx.db, plan.owner.id) : undefined;
  const facts = owner ? await factsOf(ctx, owner, [...new Set(adders.map((a) => a.target.slice('feature:'.length)))]) : undefined;
  const out: Shown[] = [];
  for (const i of items) {
    for (const key of named.get(i.id)!) {
      const fact = facts?.features.get(key);
      if (fact?.status && fact.status !== 'planned') continue;
      const adds = adders.filter((a) => a.target === featureTarget(key));
      if (adds.some((a) => a.id === i.id)) continue;
      for (const a of adds) if (a.plan_id === plan.id || a.workspace_id === i.workspace_id) out.push({ item: i.id, on: a.id, why: `It names the feature ${fact?.title ?? lastPart(key)}, which ${a.key} adds.` });
    }
  }
  return out;
}

/** A wait anyone but the hub took away, on the events `e`. */
const TAKEN = "e.type = 'unlinked' and e.data ->> 'rel' = 'waits-on' and e.actor_kind <> 'system'";

/** Whether anyone but the hub took this wait away: the hub, and a run working by itself, never write it again. */
export async function takenAway(db: Db, itemId: string, onId: string): Promise<boolean> {
  return (await db.query(`select 1 from item_events e where e.item_id = $1 and e.data ->> 'target' = $2 and ${TAKEN} limit 1`, [itemId, onId])).length > 0;
}

/** Writes the waits the model shows among a plan's open work, as the hub. Answers how many it wrote. */
async function deriveWaits(ctx: AppContext, orgId: string, plan: ItemState): Promise<number> {
  const shown = [...(await boxWaits(ctx, orgId, plan.id)), ...(await featureWaits(ctx, orgId, plan))];
  if (!shown.length) return 0;
  // A wait a person, or an agent of theirs, took away stays away (VAN-3006): the item's history says who did.
  const taken = new Set((await ctx.db.query<{ item_id: string; target: string }>(`select e.item_id, e.data ->> 'target' as target from item_events e where e.item_id = any($1::text[]) and ${TAKEN}`, [[...new Set(shown.map((s) => s.item))]])).map((r) => `${r.item_id}\n${r.target}`));
  let wrote = 0;
  for (const w of shown) {
    if (taken.has(`${w.item}\n${w.on}`)) continue;
    wrote += await itemTransaction(ctx.db, async (tx) => {
      const s = await stateById(tx, w.item, true);
      if (!s || s.plan?.id !== plan.id || s.links.some((l) => l.rel === 'waits-on' && l.target === w.on)) return 0;
      if (await waitsLoop(tx, s.id, w.on)) return 0;
      const kind = await kindById(tx, s.kindId);
      const on = await stateById(tx, w.on);
      if (!kind || !on) return 0;
      const members = await membersOf(tx, orgId, kind.definition);
      await append(tx, { orgId, itemId: s.id, before: s, data: { type: 'linked', rel: 'waits-on', target: w.on, why: w.why }, actor: HUB, key: undefined, answer: `${s.key} waits-on ${on.key}: ${w.why}`, named: (x) => namedBy(kind.definition, x, members) });
      return 1;
    });
  }
  return wrote;
}

/** A plan's items as the ordering reads them, in the plan's order. */
async function rankedOf(db: Db, planId: string): Promise<Ranked[]> {
  const rows = await db.query<{ id: string; rank: string; class: string; priority: string | null; waits: string[]; by: string | null; moved: boolean | null; placed: boolean | null }>(
    `select i.id, i.plan_rank as rank, i.class, i.labels ->> 'priority' as priority,
            coalesce((select array_agg(l.target) from item_links l where l.item_id = i.id and l.rel = 'waits-on'), '{}') as waits,
            e.actor_kind as by, (e.data ->> 'moved')::boolean as moved, (e.data ->> 'placed')::boolean as placed
       from items i left join lateral (select actor_kind, data from item_events e where e.item_id = i.id and e.type = 'planned' order by e.position desc limit 1) e on true
      where i.plan_id = $1 order by i.plan_rank collate "C", i.key`,
    [planId],
  );
  return rows.map((r) => ({
    id: r.id,
    rank: r.rank,
    open: r.class !== 'done' && r.class !== 'parked',
    pinned: r.by !== null && r.by !== 'system' && (r.moved === true || r.placed === true),
    priority: r.priority && PRIORITIES.includes(r.priority) ? PRIORITIES.indexOf(r.priority) : NO_PRIORITY,
    waits: r.waits,
  }));
}

/** Orders a draft plan as the hub would, moving only the items whose place changes. Answers how many it moved. */
async function orderPlan(ctx: AppContext, orgId: string, plan: ItemState): Promise<number> {
  const named = planName(plan);
  return itemTransaction(ctx.db, async (tx) => {
    // One writer places in a plan at a time, as a person's own placing does.
    await tx.query('select 1 from item_rows where id = $1 for update', [plan.id]);
    const items = await rankedOf(tx, plan.id);
    const moves = ranksFor(items, hubOrder(items));
    for (const m of moves) {
      const s = await stateById(tx, m.id, true);
      const kind = s && (await kindById(tx, s.kindId));
      if (!s || !kind || s.plan?.id !== plan.id) continue;
      const members = await membersOf(tx, orgId, kind.definition);
      const data: EventData = { type: 'planned', plan: { id: plan.id, rank: m.rank }, named, moved: true };
      await append(tx, { orgId, itemId: s.id, before: s, data, actor: HUB, key: undefined, answer: `${s.key} moved in ${named}: the hub ordered the plan by what waits on what`, named: (x) => namedBy(kind.definition, x, members) });
    }
    return moves.length;
  });
}

/** Works a plan's graph out again: the waits its work shows, while it is open, and its order, while it is a draft. What a person set stays. */
export async function workOut(ctx: AppContext, orgId: string, planId: string): Promise<{ waits: number; moved: number }> {
  const plan = await stateById(ctx.db, planId);
  if (!plan || plan.class === 'done' || plan.class === 'parked') return { waits: 0, moved: 0 };
  const waits = await deriveWaits(ctx, orgId, plan);
  const moved = plan.class === 'not-started' ? await orderPlan(ctx, orgId, plan) : 0;
  return { waits, moved };
}

/** What a run working by itself is told when it asks for a plan to be worked out again. */
export const AGAIN_IS_A_PERSONS = "an agent working by itself never has a plan worked out again (VAN-3211): the hub does it as work joins, and a person asks for it on the plan's page";

/**
 * A person's Work it out again (VAN-3211): the hub's own pass now, and one
 * more look by the space's planner job, on a draft or a running plan.
 * Whoever may fill the plan may ask. Nothing a person set changes: a wait
 * they took away stays away, and an item they placed keeps its place.
 */
export async function workOutAgain(ctx: AppContext, p: Principal, ref: string, key: string | undefined): Promise<WriteAnswer> {
  const again = await repeat(ctx, p, key);
  if (again) return again;
  const f = await findItem(ctx, p, ref);
  const s = f.item;
  if (!isPlan(f.kind.definition)) throw badRequest(`${s.key} is a ${f.kind.definition.name} item, not a plan: only a plan is worked out again`);
  if (f.caller.role !== 'author' || f.locked) throw new HttpError(403, `only someone who writes ${s.key}'s space has it worked out again`);
  if (!(await inPersonsConversation(ctx.db, p.orgId, actorOf(p)))) throw new HttpError(403, AGAIN_IS_A_PERSONS);
  if (s.class === 'done' || s.class === 'parked') return { status: 'unchanged', line: `unchanged: ${s.key} is closed, and a closed plan is not worked out`, key: s.key };
  const did = await workOut(ctx, p.orgId, s.id);
  const reads = await queuePlanLook(ctx.db, p.orgId, { plan: s.id, look: 'waits', again: key ?? `${Date.now()}` });
  const n = (count: number, one: string, many: string): string => `${count} ${count === 1 ? one : many}`;
  const hub = did.waits || did.moved ? [did.waits ? `the hub added ${n(did.waits, 'wait', 'waits')}` : '', did.moved ? `moved ${n(did.moved, 'item', 'items')}` : ''].filter(Boolean).join(' and ') : 'the hub found nothing to change';
  return { status: 'done', line: `${s.key} worked out again: ${hub}${reads ? ', and the planner job reads it now' : ''}. What a person set stays; ${s.key}#frontier reads the graph`, key: s.key };
}

/** Works out each plan a pass's events changed: one that gained work, and a draft whose work a person made wait or freed. */
export async function plansChanged(ctx: AppContext, orgId: string, events: readonly { readonly item_id: string; readonly data: EventData; readonly actor_kind: string }[]): Promise<void> {
  const joined = new Set<string>();
  const rewired = new Set<string>();
  for (const e of events) {
    if (e.data.type === 'planned' && e.data.plan && !e.data.moved) joined.add(e.data.plan.id);
    else if ((e.data.type === 'linked' || e.data.type === 'unlinked') && e.data.rel === 'waits-on' && e.actor_kind !== 'system') rewired.add(e.item_id);
  }
  const drafts = rewired.size
    ? await ctx.db.query<{ id: string }>("select distinct p.id from items i join items p on p.id = i.plan_id where i.id = any($1::text[]) and p.class = 'not-started'", [[...rewired]])
    : [];
  for (const id of new Set([...joined, ...drafts.map((d) => d.id)])) {
    try {
      await workOut(ctx, orgId, id);
      // What the model does not show is the planner's to read, once the draft has been quiet.
      if (joined.has(id)) await queuePlanLook(ctx.db, orgId, { plan: id, look: 'waits' });
    } catch (err) {
      ctx.log.warn('plan.graph.failed', { plan: id, error: err as Error });
    }
  }
}
