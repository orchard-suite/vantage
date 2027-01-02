/**
 * Running a plan (VAN-3211). Only a person runs a plan. When one does,
 * the hub gives a go to each piece of its work that builders take, written
 * as the person who ran it (go.ts): the check carries that work, and
 * starts every item of it that waits on nothing, first in the order the
 * person gave, as places open under the builder limit (VAN-3200).
 * People's own work in the plan waits for them. An item that joins the
 * running plan gets its go as it joins, as the person who put it there: a
 * plan that runs never lends the right of whoever ran it (VAN-2045).
 * One that leaves, and that no builder has started, loses it. Work the
 * giver may not start waits for a yes, and work they only read gets no go.
 *
 * A plan stopped back to a draft, or put away, takes the go from its work
 * no builder has started, and leaves its work in it. A plan finishes by
 * itself when all its work has shipped or was dropped, as the hub. Its
 * finish opens its review for its owner (VAN-3211), when it ran. A plan
 * never loses work: an end day that passes finishes nothing, and what a
 * plan holds stays in it. Only a plan its person gave a cadence hands work
 * on: on its end day it finishes, and what is left goes first, in its
 * order, to the plan the cadence makes.
 */
import type { AppContext } from '../context.ts';
import type { Db } from '../db/db.ts';
import { maybe } from '../db/db.ts';
import { startReach } from '../starters.ts';
import { personPrincipal } from '../models/desk.ts';
import { itemTransaction, lockItems } from './feed.ts';
import { kindById } from './kinds.ts';
import { membersOf, namedBy } from './gate.ts';
import { rankBetween } from './rank.ts';
import { append, HUB, stateById } from './store.ts';
import { put } from './write.ts';
import { OPEN_WORK } from './plans.ts';
import { giveGo, takeGo } from './go-give.ts';
import { fromLabel, NOT_BUILDERS } from './go.ts';
import { queueChecks } from '../review/queue-checks.ts';
import { noticeWrite, type Appended } from './notify-items.ts';
import { asksReview } from './ask-rules.ts';
import type { EventData, ItemState } from './state.ts';

/** SQL: the item aliased `x` is open builder work no builder holds now. */
const UNSTARTED = `x.class in ('not-started', 'in-progress') and not (x.claim_until is not null and x.claim_until > now() and x.claim_agent is not null)`;

/** The person a plan's acts are made as: who moved it when a person did, whose word it starts by itself on when the hub did, else its owner, else its maker. */
async function actorOf(ctx: AppContext, plan: ItemState, position: string): Promise<string | null> {
  const by = await maybe<{ actor_id: string | null; actor_kind: string }>(ctx.db, 'select actor_id, actor_kind from item_events where item_id = $1 and position = $2', [plan.id, position]);
  if (by?.actor_kind === 'person' && by.actor_id) return by.actor_id;
  return plan.auto?.ran ? plan.auto.by : plan.owner?.kind === 'user' ? plan.owner.id : plan.askerId;
}

/** Acts on each move of a plan among a pass's events, in the order they came, and gives or takes the go of each item that joined or left a running plan. */
export async function plansMoved(ctx: AppContext, orgId: string, events: readonly { readonly item_id: string; readonly type: string; readonly data: EventData; readonly position: string; readonly actor_id: string | null }[]): Promise<void> {
  const moves = events.filter((e) => e.type === 'moved');
  if (moves.length) {
    const plans = await ctx.db.query<{ id: string }>("select i.id from items i join item_kinds k on k.id = i.kind_id where i.id = any($1::text[]) and k.root = 'plan'", [[...new Set(moves.map((e) => e.item_id))]]);
    const ids = new Set(plans.map((p) => p.id));
    for (const e of moves) if (ids.has(e.item_id) && e.data.type === 'moved') await planMoved(ctx, orgId, e.item_id, e.data, e.position);
  }
  // The last to put each item where it is, when a person or their agent did.
  const planned = new Map(events.filter((e) => e.type === 'planned').map((e) => [e.item_id, e.actor_id] as const));
  if (planned.size) await replanned(ctx, orgId, planned);
}

/** What a plan's move asks of the hub, read by the check's pass from the move's event. */
async function planMoved(ctx: AppContext, orgId: string, planId: string, d: Extract<EventData, { type: 'moved' }>, position: string): Promise<void> {
  const plan = await stateById(ctx.db, planId);
  if (!plan) return;
  if (d.class === 'in-progress' && plan.class === 'in-progress') return runPlan(ctx, plan, position);
  if (d.class === 'not-started' || d.class === 'parked') return unrun(ctx, orgId, plan, d.class === 'parked' ? 'Its plan was put away.' : 'Its plan went back to a draft.');
  if (d.class !== 'done') return;
  await openReview(ctx, orgId, planId);
  await handOn(ctx, orgId, plan, position);
}

/** Opens a finished plan's review for its owner, once a finish; a plan that never ran, or shipped nothing, opens none. */
async function openReview(ctx: AppContext, orgId: string, planId: string): Promise<void> {
  await itemTransaction(ctx.db, async (tx) => {
    await lockItems(tx, [planId]);
    const s = await stateById(tx, planId, true);
    const kind = s && (await kindById(tx, s.kindId));
    if (!s || !kind || s.review || !asksReview(s)) return;
    if (!(await tx.query("select 1 from items where org_id = $1 and plan_id = $2 and class = 'done' limit 1", [orgId, planId])).length) return;
    const members = await membersOf(tx, orgId, kind.definition);
    await append(tx, { orgId, itemId: s.id, before: s, data: { type: 'review', act: 'open' }, actor: HUB, key: undefined, answer: `${s.key}: waits for its review`, named: (x) => namedBy(kind.definition, x, members) });
    await queueChecks(tx, orgId, s.id);
  });
}

/** Gives each piece of builder work in a plan that just started running its go, as the person who ran it, from where they ran it. */
async function runPlan(ctx: AppContext, plan: ItemState, position: string): Promise<void> {
  const who = await actorOf(ctx, plan, position);
  if (!who) return;
  const run = (await maybe<{ run: string | null }>(ctx.db, 'select run from item_events where item_id = $1 and position = $2', [plan.id, position]))?.run;
  const from = run ? fromLabel({ run }) : undefined;
  await giveAll(ctx, plan, who, from);
}

/** Gives a go to each piece of builder work in a running plan that has none, as `by`. */
async function giveAll(ctx: AppContext, plan: ItemState, by: string, from: string | undefined, only?: readonly string[]): Promise<void> {
  const work = await ctx.db.query<{ id: string; stands: boolean; seat: string | null }>(
    `select x.id, (x.go is not null and not coalesce((x.go ->> 'paused')::boolean, false) and x.go ->> 'held' is distinct from 'right') as stands, x.auto -> 'from' ->> 'seat' as seat from items x join item_kinds xk on xk.id = x.kind_id
      where x.plan_id = $1 and x.class in ('not-started', 'in-progress') and coalesce(xk.root, '') <> all($2::text[])
        and (x.go is null or x.go ->> 'plan' is distinct from $1) and ($3::text[] is null or x.id = any($3::text[]))
      order by x.plan_rank collate "C", x.key`,
    [plan.id, [...NOT_BUILDERS], only ? [...only] : null],
  );
  if (!work.length) return;
  // A start that stands is never swapped for an ask: whoever may start builders there gave it.
  const reach = await startReach(ctx.db, by, work.flatMap((w) => (w.stands ? [w.id] : [])));
  const gives = work.filter((w) => !w.stands || reach.get(w.id) === 'starts');
  try {
    await itemTransaction(ctx.db, async (tx) => {
      for (const w of gives) await giveGo(tx, plan.orgId, w.id, { by, ...(from ? { from } : {}), plan: plan.id, ...(w.seat ? { seat: w.seat } : {}) }, HUB);
    });
  } catch (err) {
    ctx.log.warn('plan.run.failed', { plan: plan.key, error: err as Error });
  }
}

/** Takes the go from a plan's work that no builder has started, as the hub, with why; the work stays in the plan. */
async function unrun(ctx: AppContext, orgId: string, plan: ItemState, note: string): Promise<void> {
  const work = await ctx.db.query<{ id: string }>(`select x.id from items x where x.plan_id = $1 and x.go ->> 'plan' = $1 and ${UNSTARTED}`, [plan.id]);
  if (!work.length) return;
  await itemTransaction(ctx.db, async (tx) => {
    for (const w of work) await takeGo(tx, orgId, w.id, note, HUB);
  });
}

/**
 * Items that joined or left a plan: one that left the running plan whose
 * go it holds, and that no builder has started, loses it; one that joined
 * a running plan gets its go, as the person who put it there, by item id
 * in `movers`. One the hub put there, as a cadence hands work on, goes in
 * the name of whose go the plan's work holds, else of who ran the plan.
 */
async function replanned(ctx: AppContext, orgId: string, movers: ReadonlyMap<string, string | null>): Promise<void> {
  const ids = [...movers.keys()];
  const left = await ctx.db.query<{ id: string }>(`select x.id from items x where x.id = any($1::text[]) and x.go ? 'plan' and x.plan_id is distinct from x.go ->> 'plan' and ${UNSTARTED}`, [[...ids]]);
  if (left.length)
    await itemTransaction(ctx.db, async (tx) => {
      for (const l of left) await takeGo(tx, orgId, l.id, 'It left its plan.', HUB);
    });
  const joined = await ctx.db.query<{ id: string; plan_id: string }>(
    `select x.id, x.plan_id from items x join items p on p.id = x.plan_id where x.id = any($1::text[]) and p.class = 'in-progress' and (x.go is null or x.go ->> 'plan' is distinct from x.plan_id)`,
    [[...ids]],
  );
  const byPlan = new Map<string, string[]>();
  for (const j of joined) byPlan.set(j.plan_id, [...(byPlan.get(j.plan_id) ?? []), j.id]);
  for (const [planId, items] of byPlan) {
    const plan = await stateById(ctx.db, planId);
    if (!plan) continue;
    const giver = await maybe<{ by: string; from: string | null }>(ctx.db, `select go ->> 'by' as by, go ->> 'from' as from from items where plan_id = $1 and go ->> 'plan' = $1 order by go ->> 'at' desc limit 1`, [planId]);
    const planBy = giver?.by ?? (plan.owner?.kind === 'user' ? plan.owner.id : plan.askerId);
    const byGiver = new Map<string, string[]>();
    for (const id of items) {
      const by = movers.get(id) ?? planBy;
      if (by) byGiver.set(by, [...(byGiver.get(by) ?? []), id]);
    }
    for (const [by, theirs] of byGiver) await giveAll(ctx, plan, by, by === giver?.by ? (giver.from ?? undefined) : undefined, theirs);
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

/** Makes the plan a cadence asks for after one that finished, and moves what is left there, first and in its order. A plan with no cadence keeps what it holds. */
async function handOn(ctx: AppContext, orgId: string, plan: ItemState, position: string): Promise<void> {
  const cadence = plan.labels['cadence'];
  if (typeof cadence !== 'string' || !cadence) return;
  const next = await nextPlan(ctx, plan, cadence, position);
  const nextState = next ? await stateById(ctx.db, next) : undefined;
  if (!nextState) return;
  const left = await ctx.db.query<{ id: string }>("select id from items where plan_id = $1 and class not in ('done', 'parked') order by plan_rank, key", [plan.id]);
  if (!left.length) return;
  const named = `${plan.key} (${plan.title})`;
  const to = `${nextState.key} (${nextState.title})`;
  await itemTransaction(ctx.db, async (tx) => {
    await lockItems(tx, [plan.id, nextState.id, ...left.map((r) => r.id)]);
    const first = await maybe<{ rank: string }>(tx, 'select plan_rank as rank from items where plan_id = $1 order by plan_rank limit 1', [nextState.id]);
    let rank = '';
    for (const r of left) {
      const s = await stateById(tx, r.id, true);
      if (!s || s.plan?.id !== plan.id) continue;
      const kind = await kindById(tx, s.kindId);
      if (!kind) continue;
      const members = await membersOf(tx, orgId, kind.definition);
      const data: EventData = { type: 'planned', plan: { id: nextState.id, rank: (rank = rankBetween(rank, first?.rank ?? null)) }, named: to, was: named };
      await append(tx, { orgId, itemId: s.id, before: s, data, actor: HUB, key: undefined, answer: `${s.key}: moved from ${named} to ${to}, unfinished when it ended`, named: (x) => namedBy(kind.definition, x, members) });
    }
  });
}

/** The plan a cadence makes: its owner makes it, and owns it; a team's plan is made by who closed it, and theirs to hand on. */
async function nextPlan(ctx: AppContext, plan: ItemState, cadence: string, position: string): Promise<string | undefined> {
  const who = plan.owner?.kind === 'user' ? plan.owner.id : await actorOf(ctx, plan, position);
  const p = who ? await personPrincipal(ctx.db, who) : undefined;
  const kind = await kindById(ctx.db, plan.kindId);
  if (!p || !kind) return undefined;
  const dates = nextDates(plan.labels, new Date().toISOString().slice(0, 10));
  const goal = plan.labels['goal'];
  const made = await put(ctx, p, { kind: kind.address, title: nextName(plan.title), labels: { ...dates, cadence, ...(typeof goal === 'string' ? { goal } : {}) }, owner: 'me' }, `plan-next:${plan.id}:${position}`).catch((err: Error) => {
    ctx.log.warn('plan.next.failed', { plan: plan.key, error: err });
    return undefined;
  });
  if (!made) return undefined;
  return (await maybe<{ id: string }>(ctx.db, 'select id from items where org_id = $1 and key = $2', [plan.orgId, made.key]))?.id;
}

/** Moves one plan as the hub, to its first state of `to` a move leads to, with the note that says why, and answers what it wrote; nothing when it moved on meanwhile or `still` no longer holds. */
async function moveAsHub(ctx: AppContext, orgId: string, id: string, to: 'in-progress' | 'done', note: string, still?: (tx: Db, s: ItemState) => Promise<boolean>): Promise<Appended | undefined> {
  return itemTransaction(ctx.db, async (tx) => {
    await lockItems(tx, [id]);
    const s = await stateById(tx, id, true);
    const kind = s && (await kindById(tx, s.kindId));
    const state = kind?.definition.moves.find((m) => m.from === s?.state && kind.definition.states.find((x) => x.id === m.to)?.class === to)?.to;
    if (!s || !kind || !state || (still && !(await still(tx, s)))) return undefined;
    const members = await membersOf(tx, orgId, kind.definition);
    const data: EventData = { type: 'moved', from: s.state, to: state, class: to, note };
    const after = await append(tx, { orgId, itemId: s.id, before: s, data, actor: HUB, key: undefined, answer: `${s.key} ${to === 'done' ? 'finished' : 'runs'}: ${note}`, named: (x) => namedBy(kind.definition, x, members) });
    return { before: s, after, data };
  });
}

/** Finishes one plan, as `moveAsHub` does. */
const finish = async (ctx: AppContext, orgId: string, id: string, note: string, still?: (tx: Db) => Promise<boolean>): Promise<boolean> => !!(await moveAsHub(ctx, orgId, id, 'done', note, still));

/** Starts a plan by itself on its day (plan-auto.ts), and tells its person; false when they settled it by hand since the pass read it. */
export async function startByItself(ctx: AppContext, orgId: string, id: string, note: string): Promise<boolean> {
  const ran = await moveAsHub(ctx, orgId, id, 'in-progress', note, async (_tx, s) => s.class === 'not-started' && !!s.auto && !s.auto.ran);
  if (ran) await Promise.all(await noticeWrite(ctx, HUB, [ran]));
  return !!ran;
}

/**
 * Finishes each plan whose last open work just ended or left, when something in it shipped.
 * Only news about its work asks: a plan a person brought back, or a draft given finished work, stays open.
 */
export async function finishPlans(ctx: AppContext, orgId: string, events: readonly { readonly item_id: string; readonly data: EventData }[]): Promise<number> {
  const ended: string[] = [];
  const left: string[] = [];
  for (const { item_id, data: d } of events) {
    if (d.type === 'moved' && (d.class === 'done' || d.class === 'parked')) ended.push(item_id);
    // What left names the plan it was in: `was` when it joined another, `named` when it joined none.
    if (d.type === 'planned') {
      const from = d.was ?? (d.plan ? undefined : d.named);
      if (from) left.push(from.split(' ')[0]!);
    }
  }
  if (!ended.length && !left.length) return 0;
  const rows = await ctx.db.query<{ id: string }>(
    `select p.id from items p join item_kinds k on k.id = p.kind_id
      where p.org_id = $1 and k.root = 'plan' and p.class in ('not-started', 'in-progress')
        and (p.key = any($2::text[]) or exists (select 1 from items w where w.plan_id = p.id and w.id = any($3::text[])))
        and exists (select 1 from items w where w.plan_id = p.id and w.class = 'done')
        and not exists (select 1 from items w where w.plan_id = p.id and w.class not in ('done', 'parked'))
      order by p.key`,
    [orgId, left, ended],
  );
  let done = 0;
  for (const r of rows) if (await finish(ctx, orgId, r.id, 'Finished: all its work is done.', async (tx) => !(await maybe(tx, OPEN_WORK, [r.id])))) done++;
  return done;
}

/** Finishes each running plan with a cadence whose end day passed before `day`; the order pass hands on what is left. A plan with no cadence runs until its work ships. */
export async function endPlans(ctx: AppContext, orgId: string, day: string): Promise<number> {
  const rows = await ctx.db.query<{ id: string; end: string }>(
    `select i.id, i.labels ->> 'end' as end from items i join item_kinds k on k.id = i.kind_id
      where i.org_id = $1 and k.root = 'plan' and i.class = 'in-progress' and coalesce(i.labels ->> 'cadence', '') <> ''
        and i.labels ->> 'end' ~ '^\\d{4}-\\d{2}-\\d{2}$' and (i.labels ->> 'end')::date < $2::date order by i.key`,
    [orgId, day],
  );
  let ended = 0;
  for (const r of rows) if (await finish(ctx, orgId, r.id, `Finished: its last day, ${r.end}, passed. The next plan takes what is left.`)) ended++;
  return ended;
}
