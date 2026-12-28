/**
 * A plan read again against what is true (VAN-3211). An agent reads every
 * open item of the plan and the code it is about, and answers with one
 * proposal: what is already done, what to take out, what to add, what is
 * one piece of work under two names, and the order. Its block says which
 * plan it read and which items, so a read that skipped one is refused.
 * Nothing moves until a person applies it, and either answer stamps the
 * day the plan was last checked. The order comes as one change, `arrange`,
 * worked out against the plan as the rest of the proposal leaves it.
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import type { Db } from '../db/db.ts';
import { dayOf } from '../day.ts';
import { badRequest, HttpError } from '../http.ts';
import { findItem, reachOf, visibleWhere, type Found } from './access.ts';
import { membersOf, namedBy } from './gate.ts';
import { kindById } from './kinds.ts';
import { ranksFor, type Ranked } from './plan-graph.ts';
import { isPlan, planName, planNamed } from './plans.ts';
import { blockIn, makerOf, type Block, type Resolved } from './proposal.ts';
import { stateById } from './store.ts';
import type { Pending } from './write.ts';

const keyOf = (k: string): string => k.trim().toUpperCase();

/** The plan a refresh or an arrange names, while it still takes changes. */
export async function planToArrange(ctx: AppContext, p: Principal, ref: string): Promise<Found> {
  const plan = await planNamed(ctx, p, ref);
  if (plan.item.class === 'done' || plan.item.class === 'parked') throw badRequest(`${planName(plan.item)} is finished; a finished plan keeps its order`);
  return plan;
}

/** The keys of a plan's open work the caller may see, in its order. */
export async function openKeys(ctx: AppContext, p: Principal, planId: string): Promise<string[]> {
  const vis = visibleWhere(await reachOf(ctx, p), 3);
  const rows = await ctx.db.query<{ key: string }>(`select i.key from items i where i.org_id = $1 and i.plan_id = $2 and i.class not in ('done', 'parked') and ${vis.sql} order by i.plan_rank collate "C", i.key`, [p.orgId, planId, ...vis.params]);
  return rows.map((r) => r.key);
}

/** Refuses a refresh that did not read every open item of its plan, and an order that names work the plan does not hold or gain. */
export async function checkRefresh(ctx: AppContext, p: Principal, block: Block, resolved: readonly Resolved[]): Promise<void> {
  if (block.refresh) {
    const plan = await planToArrange(ctx, p, block.refresh.plan);
    const read = new Set(block.refresh.read.map(keyOf));
    const missed = (await openKeys(ctx, p, plan.item.id)).filter((k) => !read.has(k));
    if (missed.length) throw badRequest(`refresh.read leaves out ${missed.join(', ')}: a refresh reads every open item of ${planName(plan.item)} before it proposes (guide#refreshing-a-plan)`);
    const gains = resolved.flatMap((x) => (x.change.do === 'plan' && x.planning?.to?.key === plan.item.key ? [x.target!.item.key] : []));
    for (const c of block.refresh.causes) {
      const strange = c.behind.map(keyOf).filter((k) => !read.has(k) && !gains.includes(k));
      if (strange.length) throw badRequest(`the cause "${c.cause}" is behind ${strange.join(', ')}, which refresh.read does not name; a cause is behind items you read`);
      if (makerOf(block, c.fix)) continue;
      const fix = await findItem(ctx, p, c.fix).catch((err: unknown) => Promise.reject(err instanceof HttpError && err.status < 500 ? badRequest(`the cause "${c.cause}" is fixed by ${c.fix}, which names no item you may see and no item this proposal makes: a key, the id of a create, or <id>.<n> for a split's piece`) : err));
      if (fix.item.class === 'done' || fix.item.class === 'parked') throw badRequest(`the cause "${c.cause}" is fixed by ${fix.item.key}, which is ${fix.item.state}; a cause is one still to fix, so report what that work finished instead`);
    }
  }
  for (const r of resolved) {
    const c = r.change;
    if (c.do !== 'arrange') continue;
    const joins = resolved.flatMap((x) => (x.change.do === 'plan' && x.planning?.to?.key === r.target!.item.key ? [x.target!.item.key] : []));
    const held = new Set([...(await openKeys(ctx, p, r.target!.item.id)), ...joins]);
    // An item this proposal makes is named as the proposal names it: a create that joins this plan, or a piece of work the plan holds.
    const made = (k: string): boolean => {
      const m = makerOf(block, k);
      const by = m && resolved.find((x) => x.change.id === m.change);
      return !!by && (by.joins?.key === r.target!.item.key || (by.change.do === 'split' && held.has(by.target!.item.key)));
    };
    const keys = c.items.map((k) => (made(k) ? k.trim() : keyOf(k)));
    const strange = keys.filter((k) => !held.has(k) && !made(k));
    if (strange.length) throw badRequest(`change ${c.id}: ${strange.join(', ')} ${strange.length === 1 ? 'is' : 'are'} no open work of ${planName(r.target!.item)}; its items are the ones the plan holds, and the ones this proposal adds to it`);
    const twice = keys.find((k, i) => keys.indexOf(k) !== i);
    if (twice) throw badRequest(`change ${c.id} names ${twice} twice; each item has one place`);
  }
}

/**
 * The events that put a plan in the order a change names, after the rest
 * of the act: `pending` are the events the act already makes, so work it
 * adds is placed and work it takes out or closes is not. Work the change
 * does not name keeps its order, after what it names, and a piece of work
 * the act splits stands where the order puts the work it came from.
 */
export async function arrangeEvents(tx: Db, plan: Found, order: readonly string[], pending: readonly Pending[], proposal: string): Promise<Pending[]> {
  await tx.query('select 1 from item_rows where id = $1 for update', [plan.item.id]);
  const rows = new Map((await tx.query<{ id: string; key: string; rank: string; open: boolean }>("select id, key, plan_rank as rank, class not in ('done', 'parked') as open from items where plan_id = $1 order by plan_rank collate \"C\", key", [plan.item.id])).map((r) => [r.id, r]));
  const born = new Map(pending.flatMap(({ id, data }) => (data.type === 'created' ? [[id, data] as const] : [])));
  for (const { id, data } of pending) {
    const at = rows.get(id);
    if (data.type === 'planned' && data.plan?.id === plan.item.id) rows.set(id, { id, key: at?.key ?? born.get(id)?.key ?? (await stateById(tx, id))!.key, rank: data.plan.rank, open: true });
    else if (data.type === 'planned') rows.delete(id);
    else if (data.type === 'moved' && at && (data.class === 'done' || data.class === 'parked')) rows.set(id, { ...at, open: false });
  }
  const now = [...rows.values()].sort((a, b) => (a.rank < b.rank ? -1 : a.rank > b.rank ? 1 : a.key < b.key ? -1 : 1));
  const place = new Map(order.map((k, i) => [keyOf(k), i]));
  for (const { id, data } of pending) {
    const key = data.type === 'split' ? rows.get(id)?.key : undefined;
    if (key && data.type === 'split' && place.has(data.key) && !place.has(key)) place.set(key, place.get(data.key)!);
  }
  const open = now.filter((r) => r.open).sort((a, b) => (place.get(a.key) ?? order.length) - (place.get(b.key) ?? order.length));
  let n = 0;
  const wanted = now.map((r) => (r.open ? open[n++]!.id : r.id));
  const ranked = now.map((r): Ranked => ({ id: r.id, rank: r.rank, open: r.open, pinned: false, priority: 0, waits: [] }));
  const named = planName(plan.item);
  const out: Pending[] = [];
  for (const m of ranksFor(ranked, wanted)) {
    const kindId = born.get(m.id)?.kindId ?? (await stateById(tx, m.id, true))!.kindId;
    const def = (await kindById(tx, kindId))!.definition;
    const members = await membersOf(tx, plan.item.orgId, def);
    out.push({ id: m.id, data: { type: 'planned', plan: { id: plan.item.id, rank: m.rank }, named, moved: true }, proposal, named: (x) => namedBy(def, x, members) });
  }
  return out;
}

/** The event that says a plan was read against what is true today, once a person answered the refresh; none for one that names no plan the person may write. */
export async function checkedEvent(ctx: AppContext, p: Principal, block: Block | undefined, proposal: string): Promise<Pending[]> {
  if (!block?.refresh) return [];
  const plan = await findItem(ctx, p, block.refresh.plan).catch((err: unknown) => {
    if (err instanceof HttpError && err.status < 500) return undefined;
    throw err;
  });
  if (!plan || !isPlan(plan.kind.definition) || plan.caller.role !== 'author' || plan.item.class === 'done') return [];
  const def = plan.kind.definition;
  const members = await membersOf(ctx.db, p.orgId, def);
  return [{ id: plan.item.id, data: { type: 'changed', labels: { checked: dayOf() } }, proposal, named: (x) => namedBy(def, x, members) }];
}

/** The newest open proposal that reads this plan again, with its changes; none when no read waits on an answer. */
export async function openRefresh(db: Db, orgId: string, planKey: string): Promise<{ readonly id: string; readonly key: string; readonly at: Date; readonly block: Block } | undefined> {
  const rows = await db.query<{ id: string; key: string; at: Date; text: string }>(
    `select i.id, i.key, i.updated_at as at, b.text from items i join item_kinds k on k.id = i.kind_id join item_bodies b on b.id = i.body_id
      where i.org_id = $1 and k.root = 'proposal' and i.class = 'not-started' and b.text ilike $2 order by i.updated_at desc`,
    [orgId, `%refresh:%${planKey}%`],
  );
  for (const r of rows) {
    const block = blockIn(r.text);
    if (block?.refresh && keyOf(block.refresh.plan) === planKey) return { id: r.id, key: r.key, at: r.at, block };
  }
  return undefined;
}
