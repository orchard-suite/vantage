/**
 * Running a plan (VAN-3211). Only a person runs a plan. When one does,
 * the hub opens one order that waits on the plan, in the plan's space or
 * its runner's own: the order check carries the plan's work that
 * builders take, and starts every item of it that waits on nothing,
 * first in the order the person gave as places open under the builder
 * limit (VAN-3200). People's own work in the plan
 * waits for them. An item that joins the running plan joins the order;
 * one that leaves, leaves it.
 *
 * A plan that stops stops its order. A plan that closes, by a person or
 * because its end day passed, finishes its order, and its unfinished
 * work moves to the next plan, first, in the order it had: the plan the
 * closed one's cadence makes, else the oldest draft in the same list. With
 * no next plan it leaves the plan.
 */
import type { AppContext } from '../context.ts';
import type { Db } from '../db/db.ts';
import { maybe } from '../db/db.ts';
import { personPrincipal } from '../models/desk.ts';
import { itemTransaction, lockItems } from './feed.ts';
import { kindById, type KindDef } from './kinds.ts';
import { membersOf, namedBy } from './gate.ts';
import { rankBetween } from './rank.ts';
import { append, HUB, stateById } from './store.ts';
import { OPEN_ORDER } from './order-measures.ts';
import { ORDER_ITEMS } from './order-items.ts';
import { put } from './write.ts';
import { fileOrder } from './order-file.ts';
import type { EventData, ItemState } from './state.ts';

/** An open order (aliased `o`) carries one of the items `$2` names, or an item one of them is a part of. */
export const CARRIES_TOUCHED = `exists (select 1 from ${ORDER_ITEMS} oi where oi.order_id = o.id
     and (oi.item_id = any($2::text[]) or exists (select 1 from item_links pl where pl.rel = 'part-of' and pl.target = oi.item_id and pl.item_id = any($2::text[]))))`;

/** The plan an order carries, with where it stands; none for an order of named items. */
export async function carriedPlan(db: Db, orderId: string): Promise<Pick<ItemState, 'id' | 'key' | 'title' | 'class'> | undefined> {
  return maybe(db, `select p.id, p.key, p.title, p.class from item_links l join items p on p.id = l.target join item_kinds k on k.id = p.kind_id where l.item_id = $1 and l.rel = 'waits-on' and k.root = 'plan' order by l.ord limit 1`, [orderId]);
}

/** Ends an order whose plan no longer runs: it finishes when the plan closed, and stops when the plan went back to a draft. */
export async function endCarried(ctx: AppContext, orgId: string, orderId: string, def: KindDef, plan: Pick<ItemState, 'key' | 'title' | 'class'>): Promise<void> {
  const closed = plan.class === 'done' || plan.class === 'parked';
  const cls = closed ? 'done' : 'parked';
  await itemTransaction(ctx.db, async (tx) => {
    const s = await stateById(tx, orderId, true);
    if (!s || s.class !== 'in-progress') return;
    const to = def.moves.find((m) => m.from === s.state && def.states.find((x) => x.id === m.to)?.class === cls)?.to;
    if (!to) return;
    const members = await membersOf(tx, orgId, def);
    const note = closed ? `Its plan ${plan.key} (${plan.title}) closed.` : `Its plan ${plan.key} (${plan.title}) was stopped.`;
    await append(tx, { orgId, itemId: s.id, before: s, data: { type: 'moved', from: s.state, to, class: cls, note }, actor: HUB, key: undefined, answer: `${s.key} moved ${s.state} → ${to}: ${note}`, named: (x) => namedBy(def, x, members) });
  });
}

/** The person a plan's acts are made as: who moved it when a person did, else its owner, else its maker. */
async function actorOf(ctx: AppContext, plan: ItemState, position: string): Promise<string | null> {
  const by = await maybe<{ actor_id: string | null; actor_kind: string }>(ctx.db, 'select actor_id, actor_kind from item_events where item_id = $1 and position = $2', [plan.id, position]);
  if (by?.actor_kind === 'person' && by.actor_id) return by.actor_id;
  return plan.owner?.kind === 'user' ? plan.owner.id : plan.askerId;
}

/** Acts on each move of a plan among a pass's events, in the order they came. */
export async function plansMoved(ctx: AppContext, orgId: string, events: readonly { readonly item_id: string; readonly type: string; readonly data: EventData; readonly position: string }[]): Promise<void> {
  const moves = events.filter((e) => e.type === 'moved');
  if (!moves.length) return;
  const plans = await ctx.db.query<{ id: string }>("select i.id from items i join item_kinds k on k.id = i.kind_id where i.id = any($1::text[]) and k.root = 'plan'", [[...new Set(moves.map((e) => e.item_id))]]);
  const ids = new Set(plans.map((p) => p.id));
  for (const e of moves) if (ids.has(e.item_id) && e.data.type === 'moved') await planMoved(ctx, orgId, e.item_id, e.data, e.position);
}

/** What a plan's move asks of the hub, read by the order pass from the move's event. */
async function planMoved(ctx: AppContext, orgId: string, planId: string, d: Extract<EventData, { type: 'moved' }>, position: string): Promise<void> {
  const plan = await stateById(ctx.db, planId);
  if (!plan) return;
  if (d.class === 'in-progress' && plan.class === 'in-progress') return runPlan(ctx, plan, position);
  if (d.class === 'done' || d.class === 'parked') return carryOver(ctx, orgId, plan, position);
}

/** Opens the order that carries a plan that just started running, unless one is open already. */
async function runPlan(ctx: AppContext, plan: ItemState, position: string): Promise<void> {
  const open = await maybe(ctx.db, `select 1 as x from item_links l join items o on o.id = l.item_id join item_kinds k on k.id = o.kind_id where l.target = $1 and l.rel = 'waits-on' and ${OPEN_ORDER}`, [plan.id]);
  if (open) return;
  const who = await actorOf(ctx, plan, position);
  const p = who ? await personPrincipal(ctx.db, who) : undefined;
  if (!p) return;
  try {
    await fileOrder(ctx, p, plan.workspaceId, { title: plan.title, scope: plan.scope, waits: [plan.key] }, `plan-run:${plan.id}:${position}`);
  } catch (err) {
    ctx.log.warn('plan.run.failed', { plan: plan.key, error: err as Error });
  }
}

/** The days a cadence spans, for a plan that has no dates of its own. */
const CADENCE_DAYS: Readonly<Record<string, number>> = { weekly: 7, 'every two weeks': 14, monthly: 30 };

export const addDays = (day: string, n: number): string => new Date(Date.parse(`${day}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
const DAY = /^\d{4}-\d{2}-\d{2}$/;

/** The next plan's name: the number at its end one more, else the name with 2. */
export function nextName(title: string): string {
  const m = /^(.*?)(\d+)$/.exec(title.trim());
  return m ? `${m[1]}${Number(m[2]) + 1}` : `${title.trim()} 2`;
}

/** The dates of the plan a cadence makes after `plan`: the day after its end, for as long as it ran, or as long as its cadence. */
export function nextDates(labels: Readonly<Record<string, unknown>>, today: string): { start: string; end: string } {
  const start = typeof labels['start'] === 'string' && DAY.test(labels['start']) ? labels['start'] : undefined;
  const end = typeof labels['end'] === 'string' && DAY.test(labels['end']) ? labels['end'] : undefined;
  const span = start && end ? Math.round((Date.parse(end) - Date.parse(start)) / 86_400_000) : (CADENCE_DAYS[String(labels['cadence'])] ?? 14) - 1;
  const from = end ? addDays(end, 1) : today;
  return { start: from, end: addDays(from, span) };
}

/**
 * Moves a closed plan's unfinished work to the next plan, first and in its order, or out of plans when there is none.
 * A plan that never ran started none of its work: what is in progress was started by hand outside it, on its own go,
 * so it leaves plans and stays in progress, never carried into a sprint it was not started in.
 */
async function carryOver(ctx: AppContext, orgId: string, plan: ItemState, position: string): Promise<void> {
  const ran = await maybe(ctx.db, "select 1 as x from item_events where item_id = $1 and type = 'moved' and data ->> 'class' = 'in-progress' limit 1", [plan.id]);
  const all = await ctx.db.query<{ id: string; class: string }>("select id, class from items where plan_id = $1 and class not in ('done', 'parked') order by plan_rank, key", [plan.id]);
  const own = ran ? [] : all.filter((r) => r.class === 'in-progress');
  const left = all.filter((r) => !own.includes(r));
  const next = await nextPlan(ctx, plan, position, left.length > 0);
  const named = `${plan.key} (${plan.title})`;
  if (own.length)
    await itemTransaction(ctx.db, async (tx) => {
      await lockItems(tx, [plan.id, ...own.map((r) => r.id)]);
      for (const r of own) {
        const s = await stateById(tx, r.id, true);
        if (!s || s.plan?.id !== plan.id) continue;
        const kind = await kindById(tx, s.kindId);
        if (!kind) continue;
        const members = await membersOf(tx, orgId, kind.definition);
        await append(tx, { orgId, itemId: s.id, before: s, data: { type: 'planned', plan: null, named }, actor: HUB, key: undefined, answer: `${s.key}: out of ${named}, which closed without running; it stays in progress outside any sprint`, named: (x) => namedBy(kind.definition, x, members) });
      }
    });
  if (!left.length) return;
  const nextState = next ? await stateById(ctx.db, next) : undefined;
  const to = nextState ? `${nextState.key} (${nextState.title})` : undefined;
  await itemTransaction(ctx.db, async (tx) => {
    await lockItems(tx, [plan.id, ...(next ? [next] : []), ...left.map((r) => r.id)]);
    const first = next ? await maybe<{ rank: string }>(tx, 'select plan_rank as rank from items where plan_id = $1 order by plan_rank limit 1', [next]) : undefined;
    let rank = '';
    for (const r of left) {
      const s = await stateById(tx, r.id, true);
      if (!s || s.plan?.id !== plan.id) continue;
      const kind = await kindById(tx, s.kindId);
      if (!kind) continue;
      const members = await membersOf(tx, orgId, kind.definition);
      const data: EventData = next && to ? { type: 'planned', plan: { id: next, rank: (rank = rankBetween(rank, first?.rank ?? null)) }, named: to, was: named } : { type: 'planned', plan: null, named };
      await append(tx, { orgId, itemId: s.id, before: s, data, actor: HUB, key: undefined, answer: `${s.key}: ${to ? `moved from ${named} to ${to}` : `out of ${named}`}, unfinished when it closed`, named: (x) => namedBy(kind.definition, x, members) });
    }
  });
}

/** The plan a closed plan's work goes to: the one its cadence makes now, else the oldest draft in the same list. */
async function nextPlan(ctx: AppContext, plan: ItemState, position: string, needed: boolean): Promise<string | undefined> {
  const cadence = plan.labels['cadence'];
  if (typeof cadence === 'string' && cadence) {
    // Its owner makes it, and owns it; a team's plan is made by who closed it, and theirs to hand on.
    const who = plan.owner?.kind === 'user' ? plan.owner.id : await actorOf(ctx, plan, position);
    const p = who ? await personPrincipal(ctx.db, who) : undefined;
    const kind = await kindById(ctx.db, plan.kindId);
    if (p && kind) {
      const dates = nextDates(plan.labels, new Date().toISOString().slice(0, 10));
      const goal = plan.labels['goal'];
      const made = await put(ctx, p, { kind: kind.address, title: nextName(plan.title), labels: { ...dates, cadence, ...(typeof goal === 'string' ? { goal } : {}) }, owner: 'me' }, `plan-next:${plan.id}:${position}`).catch((err: Error) => {
        ctx.log.warn('plan.next.failed', { plan: plan.key, error: err });
        return undefined;
      });
      if (made) return (await maybe<{ id: string }>(ctx.db, 'select id from items where org_id = $1 and key = $2', [plan.orgId, made.key]))?.id;
    }
  }
  if (!needed) return undefined;
  const draft = await maybe<{ id: string }>(ctx.db, "select id from items where kind_id = $1 and id <> $2 and class = 'not-started' order by labels ->> 'start' nulls last, created_at limit 1", [plan.kindId, plan.id]);
  return draft?.id;
}

/** Closes each running plan whose end day passed before `day`, as the hub, with the note that says why; the order pass carries what follows. */
export async function endPlans(ctx: AppContext, orgId: string, day: string): Promise<number> {
  const rows = await ctx.db.query<{ id: string; end: string }>(
    `select i.id, i.labels ->> 'end' as end from items i join item_kinds k on k.id = i.kind_id
      where i.org_id = $1 and k.root = 'plan' and i.class = 'in-progress' and i.labels ->> 'end' ~ '^\\d{4}-\\d{2}-\\d{2}$' and (i.labels ->> 'end')::date < $2::date order by i.key`,
    [orgId, day],
  );
  let ended = 0;
  for (const r of rows) {
    const done = await itemTransaction(ctx.db, async (tx) => {
      const s = await stateById(tx, r.id, true);
      const kind = s && (await kindById(tx, s.kindId));
      const to = kind?.definition.moves.find((m) => m.from === s?.state && kind.definition.states.find((x) => x.id === m.to)?.class === 'done')?.to;
      if (!s || !kind || !to || s.class !== 'in-progress') return false;
      const members = await membersOf(tx, orgId, kind.definition);
      const note = `Closed by the hub: its end day, ${r.end}, passed.`;
      await append(tx, { orgId, itemId: s.id, before: s, data: { type: 'moved', from: s.state, to, class: 'done', note }, actor: HUB, key: undefined, answer: `${s.key} closed: its end day passed`, named: (x) => namedBy(kind.definition, x, members) });
      return true;
    });
    if (done) ended++;
  }
  return ended;
}
