/**
 * The check that carries every order (VAN-5049 points 10 to 15). It is
 * code, never a model. Each item write queues one pass in its own
 * transaction while an order is open; the pass reads the item events since
 * its bookmark, and works out again each open order they touch: the order
 * itself, or an item it waits on. It has three rules.
 *
 * - Next: every open item that waits on nothing starts, first in the order
 *   its items were linked first, inside the two fuses. An item that closes
 *   frees each item that waited only on it, in the same pass. Nothing on
 *   an order sets what runs together (VAN-3211 points 7 to 10).
 * - Mend: an item whose run went quiet is nudged: a note to the run, which
 *   it hears if it beats again, and one look back at the order after
 *   `NUDGE_MINUTES`, queued by that event. An item whose run died, or did
 *   not come back from the nudge, or whose builder's turn ended with the
 *   item neither done, waiting, nor asking (rest.ts), starts again. Its
 *   second stop with nothing gained between asks the person on that item,
 *   and holds that item alone: the order's other free items start
 *   (order-tries.ts). The answer starts it again, or
 *   takes it off the order.
 * - Ask: an item's open question makes the order the person's move.
 *
 * The same pass reads who moves next on every open item its events touch
 * (ORC-4026), and mends or raises each one nobody moves (mover-mend.ts),
 * so it runs for every organization, with an order open or not.
 *
 * Every open item says where it stands: who moves it next, or who moves
 * each item it waits on (order-stands.ts). One its person moves makes the
 * order theirs, so the order's card and its wake name the same mover.
 *
 * The hub starts the next item itself, on the host it belongs to, so no
 * conversation has to stay open to open a worker (ORC-0077 point 14). An
 * order on a template delegates the item to it. An order on its person's
 * machine starts the item's conversation on a machine they named as a
 * host: the one the order was written on, else the first they named. Only
 * where they named none does the conversation that wrote the order open
 * the worker.
 *
 * Each pass that finds news wakes the order's chief of staff
 * (order-wake.ts): the conversation that wrote it, else one that stands
 * in for it. A session that works an order itself is never woken.
 */
import type { AppContext } from '../context.ts';
import type { Db } from '../db/db.ts';
import { maybe } from '../db/db.ts';
import { hubSession, type Principal } from '../auth/principal.ts';
import { randomId } from '../crypto.ts';
import { enqueue, wakeWorkers } from '../worker/jobs.ts';
import { personPrincipal } from '../models/desk.ts';
import { startOnItem } from '../sprout/item-start.ts';
import { putAway } from '../sprout/put-away.ts';
import { feedBound, itemTransaction } from './feed.ts';
import { append, HUB, stateById } from './store.ts';
import { kindById } from './kinds.ts';
import { closed, goalsOf, named, onProof, started, type Goal } from './order-goals.ts';
import { inOneOrder } from './next.ts';
import { membersOf, namedBy } from './gate.ts';
import { LET_GO, TRY_AGAIN } from './hub-questions.ts';
import { TRIES, triesLabel, triesOf } from './order-tries.ts';
import { askStopped, finish, letGo, machineOf, NUDGE_MINUTES, nudge } from './order-acts.ts';
import { put } from './write.ts';
import { MACHINE, seatOf, type OrderMove, type OrderNews } from './order.ts';
import { aheadLines, wakeHub, wakeSession } from './order-wake.ts';
import { OPEN_ORDER } from './order-measures.ts';
import { mendMovers } from './mover-mend.ts';
import { carryWalkIn, isWalkIn } from './walk-in.ts';
import { fusesFor } from './fuse.ts';
import { failedStarts, heldLabel, LINE_ORDER, whyOf, type Held } from './starting.ts';
import { CARRIES_TOUCHED, carriedPlan, endCarried, finishPlans, plansMoved } from './plan-run.ts';
import { plansChanged } from './plan-graph.ts';
import { queuePlanLook, standstill } from '../jobs/plan-queue.ts';
import { ORDER_ITEMS } from './order-items.ts';
import { programAhead } from '../program/facts.ts';
import type { EventData, ItemState, LabelValue } from './state.ts';

/** How many item events one pass reads. */
const PASS_BATCH = 500;
export { NUDGE_MINUTES };
/** Who the check's starts name beside the order's person. */
export const ORDER_AGENT = { id: 'orders', label: 'Orders' } as const;

/** The key that keeps one order pass queued at a time for an organization. */
const passKey = (orgId: string): string => `order-pass:${orgId}`;

/** Queues an order pass once this transaction commits. Call inside the transaction that appends the events. */
export async function queueOrderPass(tx: Db, orgId: string): Promise<void> {
  const rows = await tx.query<{ id: string }>(
    `insert into jobs (id, org_id, kind, payload, run_at, max_attempts, dedupe_key)
     values ($1, $2, 'order-pass', '{}'::jsonb, now(), 3, $3)
     on conflict do nothing returning id`,
    [randomId(), orgId, passKey(orgId)],
  );
  if (rows.length) await wakeWorkers(tx);
}

interface PassEvent {
  readonly position: string;
  readonly item_id: string;
  readonly type: EventData['type'];
  readonly data: EventData;
  readonly actor_kind: string;
}

/** What the check itself writes on an order: news of a pass is never news to the next one, or a start that fails would wake it forever. */
const OWN_WRITES = new Set<string>(['told', 'woke', 'changed']);

/** One pass over the item events since the bookmark: each open order they touch is worked out again. Answers how many events it read and orders it carried. */
export async function orderPass(ctx: AppContext, orgId: string): Promise<{ read: number; orders: number }> {
  const mark = await maybe<{ position: string }>(ctx.db, 'select position from order_cursors where org_id = $1', [orgId]);
  const bound = await feedBound(ctx.db);
  // The first pass starts just before the oldest open order's or open plan's first event, so the one that queued it is carried; with none, at the newest event.
  const from =
    mark?.position ??
    (await maybe<{ p: string }>(
      ctx.db,
      `select coalesce(min(e.position) - 1, 0) as p from item_events e
        where e.item_id = (select o.id from items o join item_kinds k on k.id = o.kind_id where o.org_id = $1 and (${OPEN_ORDER} or (k.root = 'plan' and o.class in ('not-started', 'in-progress'))) order by o.created_at limit 1)`,
      [orgId],
    ))?.p ??
    bound;
  const events = await ctx.db.query<PassEvent>(`select e.position, e.item_id, e.type, e.data, e.actor_kind from item_events e where e.org_id = $1 and e.position > $2 and e.position <= $3 order by e.position limit ${PASS_BATCH}`, [orgId, from, bound]);
  const ids = [...new Set(events.map((e) => e.item_id))];
  const news = [...new Set(events.filter((e) => !(e.actor_kind === 'system' && OWN_WRITES.has(e.type))).map((e) => e.item_id))];
  const touched = news.length
    ? await ctx.db.query<{ id: string }>(
        `select o.id from items o join item_kinds k on k.id = o.kind_id where o.org_id = $1 and ${OPEN_ORDER}
           and (o.id = any($2::text[]) or exists (select 1 from item_links l where l.item_id = o.id and l.rel = 'waits-on' and l.target = any($2::text[])) or ${CARRIES_TOUCHED})`,
        [orgId, news],
      )
    : [];
  // A plan that runs opens the order that carries it; one whose work all ended finishes, and one with a cadence hands on what is left (VAN-3211).
  try {
    await plansMoved(ctx, orgId, events);
    await finishPlans(ctx, orgId, events);
  } catch (err) {
    ctx.log.warn('plan.moved.failed', { error: err as Error });
  }
  // A plan that gained work has its waits and its order worked out before any of it starts (VAN-3211).
  await plansChanged(ctx, orgId, events);
  // An order with an item a fuse holds looks again on every pass: a builder that let go, a raised cap, or a new month may let it start (VAN-3200). They go in the order of the line, so the first in it takes the room that opened.
  const line = await ctx.db.query<{ id: string }>(`select o.id from items o join item_kinds k on k.id = o.kind_id where o.org_id = $1 and ${OPEN_ORDER} and (o.id = any($2::text[]) or o.labels ? 'held' or o.labels ->> 'move' = 'held') order by ${LINE_ORDER}`, [orgId, touched.map((o) => o.id)]);
  for (const o of line) {
    try {
      await carry(ctx, orgId, o.id, events);
    } catch (err) {
      ctx.log.warn('order.carry.failed', { order: o.id, error: err as Error });
    }
  }
  try {
    await mendMovers(ctx, orgId, ids);
  } catch (err) {
    ctx.log.warn('mover.mend.failed', { error: err as Error });
  }
  // A builder's chat leaves its person's list once its item closed, asks, or waits (sprout/put-away.ts).
  try {
    await putAway(ctx, orgId, news);
  } catch (err) {
    ctx.log.warn('sprout.put-away.failed', { error: err as Error });
  }
  const last = events.at(-1)?.position;
  if (last) await ctx.db.query('insert into order_cursors (org_id, position) values ($1, $2) on conflict (org_id) do update set position = greatest(order_cursors.position, excluded.position)', [orgId, last]);
  if (events.length === PASS_BATCH) await enqueue(ctx.db, { orgId, kind: 'order-pass', payload: {}, dedupeKey: passKey(orgId) });
  return { read: events.length, orders: touched.length };
}

/** What the order says of an item its builder did not open for. */
const failedLine = (g: Pick<Goal, 'key' | 'title'>, why: string): string => `${named(g)} could not start: ${why}. Press Start to try it again.`;
/** A run that ended this way left its work undone. */
const STOPPED_RUN = new Set(['failed', 'aborted', 'budget']);
/** A claim that ended this way left its work undone: its run is gone, its builder's turn ended, or its machine cut it off by starting again (rest.ts). A run that went quiet (`lost`) is nudged first, and one its person's own session let go of settles for `NUDGE_MINUTES`. */
const STOPPED_CLAIM = new Set(['lapsed', 'rested', 'restarted']);

/** What the check found on one order in one pass. */
interface Carried {
  /** What the pass did and why, one line each: the order's log. */
  readonly log: string[];
  /** The same lines in the three parts a woken turn tells. */
  readonly parts: OrderNews;
  /** Whether the conversation that wrote it hears the log. */
  readonly speaks: boolean;
  readonly start: Goal[];
  readonly restart: Goal[];
  /** Items whose run went quiet, each with the event that said so. */
  readonly nudge: { readonly goal: Goal; readonly position: string }[];
  /** Items a run let go of with nobody on them, each with the event: the order looks at them again once `NUDGE_MINUTES` pass. */
  readonly look: { readonly goal: Goal; readonly position: string }[];
  /** Items that stopped `TRIES` times in this pass: each is asked of the person, on the item. */
  readonly ask: readonly Goal[];
  /** Items the person let go, in answer to that question: each leaves the order. */
  readonly drop: readonly Goal[];
  readonly move: OrderMove;
  /** The items a full limit holds, in the order they start. */
  readonly held?: readonly Held[];
  /** Each item's stops, by key (order-tries.ts). */
  readonly tries: ReadonlyMap<string, number>;
  readonly done: boolean;
  /** The order stopped moving: every open item waits, on work nobody moves, and nothing is asked. Each line is an item and what holds it. */
  readonly stalled?: readonly string[];
  /** It has no items yet, and nothing changes. */
  readonly none?: true;
}

/**
 * Works out what one order needs from the events that touch it, with no
 * write: the news for its conversation, the items to start or start
 * again, the items that stopped twice, whose move it is, each item's
 * tries, and whether it is done. `machine` is the host the hub starts an item on for
 * an order on its person's machine; with none, the conversation that wrote
 * it opens the worker.
 */
export function workOut(order: Pick<ItemState, 'id' | 'labels'> & { readonly carries?: string }, goals: readonly Goal[], events: readonly Pick<PassEvent, 'item_id' | 'data' | 'position'>[], ranOut: ReadonlySet<string> = new Set(), machine?: string, said: ReadonlySet<string> = new Set()): Carried {
  const byId = new Map(goals.map((g) => [g.id, g]));
  const partOf = new Map(goals.flatMap((g) => g.parts.map((x) => [x.id, { part: x, goal: g }] as const)));
  const news: string[] = [];
  const parts = { shipped: [] as string[], next: [] as string[], waits: [] as string[] };
  // Each line goes to the log in the order it happened, and to the part of the wake it belongs in; a line about an item says where that item stands.
  const told = new Set<string>();
  const say = (part: keyof OrderNews, line: string, about?: Pick<Goal, 'id'>): void => {
    news.push(line);
    parts[part].push(line);
    if (about) told.add(about.id);
  };
  // One of the four events the conversation that wrote it hears of (VAN-5049 point 15): an item shipped, a run stopped for good, a question waits, the order is done.
  let heard = false;
  const stopped = new Map<string, Goal>();
  const quiet = new Map<string, { goal: Goal; position: string }>();
  // An item held again, by its run come back or another, is not stopped; one its person paused is theirs to start again.
  const down = (g: Goal): boolean => !closed(g) && !g.busy && !g.paused;
  const letGo = new Map<string, { goal: Goal; position: string }>();
  const tries = triesOf(order.labels);
  // What the person answered on an item that stopped twice: one starts it again, the other drops it.
  const drop = new Map<string, Goal>();
  const retry = new Map<string, Goal>();
  for (const e of events) {
    const d = e.data;
    // A part that ships is the item moving, and news the conversation hears, said once as an item is.
    const pt = partOf.get(e.item_id);
    if (pt && d.type === 'moved' && d.class === 'done' && !pt.part.doneStates.includes(d.from)) {
      say('shipped', `${named(pt.part)}, a part of ${pt.goal.key}, is done.`);
      heard = true;
    }
    // A question on a part waits on the person as one on the item does.
    if (pt && d.type === 'asked') {
      say('waits', `${named(pt.part)}, a part of ${pt.goal.key}, asks you: ${d.text}`, pt.part);
      heard = true;
    }
    // A run on a part that lets go, with nobody left on the item, leaves it to the order.
    if (pt && (d.type === 'released' || d.type === 'run-ended') && down(pt.goal)) letGo.set(pt.goal.id, { goal: pt.goal, position: e.position });
    const g = byId.get(e.item_id);
    if (!g) continue;
    // An item says it is done once: a move from one done state to another, reported to shipped, is no news.
    if (d.type === 'moved' && d.class === 'done' && !g.doneStates.includes(d.from)) {
      say('shipped', `${named(g)} is done.`);
      heard = true;
      tries.delete(g.key);
    } else if (d.type === 'moved' && d.class === 'parked') {
      say('next', `${named(g)} was dropped.`);
      tries.delete(g.key);
    } else if (d.type === 'answered' && (tries.get(g.key) ?? 0) >= TRIES && (d.answer === TRY_AGAIN || d.answer === LET_GO)) {
      tries.delete(g.key);
      if (d.answer === LET_GO && !closed(g)) drop.set(g.id, g);
      else if (down(g)) retry.set(g.id, g);
    } else if (d.type === 'asked') {
      say('waits', `${named(g)} asks you: ${d.text}`, g);
      heard = true;
    }
    else if (d.type === 'released' && d.how === 'lost' && down(g)) quiet.set(g.id, { goal: g, position: e.position });
    else if (d.type === 'released' && d.how && STOPPED_CLAIM.has(d.how) && down(g)) stopped.set(g.id, g);
    else if (d.type === 'run-ended' && STOPPED_RUN.has(d.outcome) && down(g)) stopped.set(g.id, g);
    else if ((d.type === 'released' || d.type === 'run-ended') && down(g)) letGo.set(g.id, { goal: g, position: e.position });
  }
  // A nudge that ran out with its item still down is a stop.
  for (const id of ranOut) {
    const g = byId.get(id);
    if (g && down(g)) stopped.set(g.id, g);
  }
  // A builder that stopped where someone else moves the item next ended its part: it asked its person, it waits on a thing the hub sees, or only proof is left. One the order started again since is under way.
  for (const g of [...stopped.values()]) if (g.asked || g.waits || g.resumes || g.ordered || onProof(g)) stopped.delete(g.id);
  // An item that gained something since its last start counts its stops from none.
  for (const g of goals) if (!g.asked && !g.tries && !stopped.has(g.id)) tries.delete(g.key);
  for (const id of stopped.keys()) quiet.delete(id);
  for (const id of [...stopped.keys(), ...quiet.keys()]) letGo.delete(id);
  const look = [...letGo.values()];
  const nudge = [...quiet.values()];
  for (const n of nudge) say('next', `The run on ${named(n.goal)} went quiet. It is nudged, and starts again in ${NUDGE_MINUTES} minutes unless it comes back.`, n.goal);
  // An order is written before its items are linked: with none yet, it waits for them.
  if (!goals.length) return { log: [], parts, speaks: false, start: [], restart: [], nudge: [], look: [], ask: [], drop: [], move: 'run', tries, done: false, none: true };
  // An item its person let go leaves the order in this pass: nothing starts on it.
  const open = goals.filter((g) => !closed(g) && !drop.has(g.id));
  for (const g of drop.values()) say('next', `You let ${named(g)} go, so it leaves the order.`, g);
  // An order that carries a running plan stays open while the plan runs: work that joins it starts (VAN-3211).
  if (!open.length && order.carries) return { log: news, parts, speaks: news.length > 0, start: [], restart: [], nudge: [], look: [], ask: [], drop: [...drop.values()], move: 'run', tries, done: false };
  if (!open.length && drop.size) return { log: news, parts, speaks: false, start: [], restart: [], nudge: [], look: [], ask: [], drop: [...drop.values()], move: 'run', tries, done: false };
  if (!open.length) {
    say('shipped', 'Every item of the order is done.');
    return { log: news, parts, speaks: true, start: [], restart: [], nudge: [], look: [], ask: [], drop: [], move: 'person', tries, done: true };
  }
  const seat = seatOf(order);
  // Where the hub starts an item: the template, or the person's machine it names; none when only the conversation that wrote the order can.
  const where = seat === MACHINE ? machine : seat;
  const restart: Goal[] = [];
  // An item a fuse holds starts nothing: the hub starts it once the fuse lets go (VAN-3200).
  const holding: Goal[] = [];
  // With no machine to start on, a run on a person's machine starts again only through the conversation that wrote the order, which must hear of it.
  const waking: Goal[] = [];
  const ask: Goal[] = [];
  // An item starts again where the hub can start it; a fuse holds it, and with no machine only the conversation that wrote the order can.
  const again = (g: Goal, lead: string): void => {
    if (g.fused) {
      holding.push(g);
      say('next', `${lead}. ${g.fused}.`, g);
    } else if (where === undefined) {
      waking.push(g);
      say('waits', `${lead}. Wake the session that held it, or open a new worker on it.`, g);
    } else {
      restart.push(g);
      say('next', `${lead}, so it starts again on ${where}.`, g);
    }
  };
  const give = (g: Goal, n: number): void => {
    ask.push(g);
    heard = true;
    say('waits', `${named(g)} stopped ${n} times with nothing gained. It waits on you: look at it, then say to try again or let it go.`, g);
  };
  for (const g of stopped.values()) {
    if (drop.has(g.id)) continue;
    // Each start the hub made since the work last gained something is a try; with no machine to start on, the conversation makes them, and the stops are counted.
    const n = where === undefined ? (tries.get(g.key) ?? 0) + 1 : Math.max(1, g.tries);
    tries.set(g.key, n);
    if (n >= TRIES) give(g, n);
    else again(g, `The run on ${named(g)} stopped`);
  }
  for (const g of retry.values()) if (!stopped.has(g.id)) again(g, `You said to try ${named(g)} again`);
  // An item that waits moves only as what it waits on moves, read from the one fold (ORC-4026), whoever holds it: the session on it is its waiter.
  const working = open.filter((g) => !g.paused && !stopped.has(g.id) && !quiet.has(g.id) && (g.waits ? g.stands.some((x) => x.working) : started(g)));
  // Items take their turns in their program's lineup, so a move on the roadmap steers the order (VAN-5055).
  const ready = inOneOrder(open.filter((g) => !g.paused && !started(g) && !g.waits && !g.asked && !g.broke && !onProof(g) && !retry.has(g.id) && !stopped.has(g.id)), (g) => g.place);
  // One the hub started `TRIES` times with nothing gained, however each start ended, goes to its person.
  const spent = new Set(where === undefined ? [] : ready.filter((g) => g.tries >= TRIES).map((g) => g.id));
  for (const g of ready) {
    if (!spent.has(g.id)) continue;
    tries.set(g.key, g.tries);
    give(g, g.tries);
  }
  // Every free item starts (VAN-3211 point 10). Only the two fuses hold a start: an item that stopped holds itself and no other, and another builder on the same epic is a warning when its person starts it, never a wall here.
  const start = ready.filter((g) => !g.fused && !spent.has(g.id));
  for (const g of ready.filter((x) => x.fused && !spent.has(x.id))) {
    holding.push(g);
    say('next', `${named(g)} is free to start. ${g.fused}.`, g);
  }
  for (const g of start) {
    const lead = g.lapsed ? `Nobody works on ${named(g)} since its last run let go, so it starts again` : `${named(g)} starts`;
    say('next', where === undefined ? `${lead}. Open a worker on it on this machine.` : `${lead} on ${where}.`, g);
  }
  // Every open item the pass said nothing of says where it stands: who moves it, or who moves each item it waits on.
  const placed: { readonly whose: 'yours' | 'under-way' | 'others'; readonly line: string }[] = [];
  const starting = new Set([...start, ...restart].map((g) => g.key));
  for (const g of open) {
    for (const x of g.parts) if (x.asked && !told.has(x.id)) placed.push({ whose: 'yours', line: `${named(x)}, a part of ${g.key}, waits on you: its page has the card.` });
    if (told.has(g.id)) continue;
    if (g.asked) placed.push({ whose: 'yours', line: `${named(g)} waits on you: its page has the card.` });
    else if (g.paused) placed.push({ whose: 'under-way', line: `${named(g)} is paused, and starts when you start it.` });
    else if (g.broke && !working.includes(g)) placed.push({ whose: 'yours', line: failedLine(g, g.broke) });
    else if (!working.includes(g) && !g.waits && !onProof(g)) placed.push({ whose: 'under-way', line: `${named(g)} waits its turn.` });
    else if (!g.stands.length) placed.push({ whose: 'others', line: `${named(g)} waits on work outside this order.` });
    else
      for (const s of g.stands) {
        // An item this pass starts is under way, whoever moved it before.
        if (!s.self && starting.has(s.key)) placed.push({ whose: 'under-way', line: `${named(g)} waits on ${s.link}, which starts now.` });
        else placed.push({ whose: s.mine ? 'yours' : s.working || s.hub ? 'under-way' : 'others', line: `${named(g)} ${s.self ? s.said.self : `waits on ${s.link}, ${s.said.item}`}.` });
      }
  }
  // An item that waits on its person makes the order theirs, as a question does (VAN-5049 point 12), so its card and its wake name the same mover.
  const asking = ask.length > 0 || open.some((g) => g.asked) || placed.some((x) => x.whose === 'yours');
  const moving = working.length + start.length + restart.length + waking.length + nudge.length > 0;
  // With nothing under it moving, the order is its person's (VAN-5049 point 8), so what holds it is theirs to see.
  const stuck = !asking && !moving && !holding.length;
  // The log says where items stand only when nothing new happened, so a change of whose move it is reads with its why.
  const nothingNew = !news.length;
  for (const x of placed) {
    parts[x.whose === 'yours' || (x.whose === 'others' && stuck) ? 'waits' : 'next'].push(x.line);
    if (nothingNew) news.push(x.line);
  }
  // While an item is open, Next says what it waits for, never that nothing starts.
  if (!parts.next.length) parts.next.push(`No new item starts until ${open.map(named).join(' and ')} ${open.length > 1 ? 'ship' : 'ships'}.`);
  // With only proof left to arrive, the hub carries the order: nobody is asked, and nothing is started.
  const move: OrderMove = asking ? 'person' : moving ? (seat === MACHINE ? 'machine' : 'run') : holding.length ? 'held' : open.every(onProof) ? 'proof' : 'person';
  // A step that is its person's, which the last wake did not say, is news they hear, as a question is; what others move is never theirs to hear.
  if (placed.some((x) => x.whose === 'yours' && !said.has(x.line))) heard = true;
  // The conversation hears only of the four events, and of a worker on its own machine only it can open or wake.
  const speaks = heard || (where === undefined && (start.length > 0 || waking.length > 0));
  const stalled = stuck && open.every((g) => g.waits) && !open.every(onProof) ? open.map((g) => `${g.key}>${g.stands.map((s) => s.key).sort().join(',')}`) : undefined;
  return { log: news, parts, speaks, start, restart, nudge, look, ask, drop: [...drop.values()], move, held: holding.flatMap((g) => (g.limit ? [{ key: g.key, limit: g.limit }] : [])), tries, done: false, ...(stalled ? { stalled } : {}) };
}

/** What the last wake of the order told its person waits on them. */
async function saidOf(db: Db, orderId: string): Promise<Set<string>> {
  const row = await maybe<{ waits: string[] | null }>(db, "select e.data -> 'parts' -> 'waits' as waits from item_events e where e.item_id = $1 and e.type = 'told' and not (e.data ? 'quiet') order by e.position desc limit 1", [orderId]);
  return new Set(row?.waits ?? []);
}

/** Works one order out again and acts on it. */
async function carry(ctx: AppContext, orgId: string, orderId: string, all: readonly PassEvent[], ranOut?: ReadonlySet<string>): Promise<void> {
  const order = await stateById(ctx.db, orderId);
  if (!order || order.class !== 'in-progress') return;
  const kind = await kindById(ctx.db, order.kindId);
  if (!kind) return;
  // An order that carries a plan ends with it: done when it closed, stopped when it went back to a draft.
  const plan = await carriedPlan(ctx.db, orderId);
  if (plan && plan.class !== 'in-progress') return endCarried(ctx, orgId, orderId, kind.definition, plan);
  // The builder's conversation of each of these failed before a run took the item up: no mark on the order says so yet.
  const fell = await failedStarts(ctx.db, orderId);
  const owner = order.owner?.kind === 'user' ? await personPrincipal(ctx.db, order.owner.id) : undefined;
  const seat = seatOf(order);
  const machine = seat === MACHINE && owner ? await machineOf(ctx, order, owner) : undefined;
  const goals = await goalsOf(ctx, ctx.db, order, order.owner?.kind === 'user' ? order.owner.id : null, fell, machine !== undefined);
  // A walk-in's items are its session's to work, never the check's to start; it finishes like any order once they close.
  const open = goals.filter((g) => !closed(g));
  if (isWalkIn(order.labels) && open.length) return carryWalkIn(ctx, orgId, orderId, open.some((g) => g.held));
  const ids = new Set([orderId, ...goals.flatMap((g) => [g.id, ...g.parts.map((x) => x.id)])]);
  const c = workOut(plan ? { ...order, carries: `${plan.key} (${plan.title})` } : order, await fused(ctx, orgId, order, goals), all.filter((e) => ids.has(e.item_id)), ranOut, machine, await saidOf(ctx.db, orderId));
  if (c.none) return;
  const as: Principal | undefined = owner ? { ...owner, surface: 'mcp', agent: ORDER_AGENT, session: hubSession(ORDER_AGENT.id, orderId) } : undefined;
  // A start acts as the order's person: it delegates the item to the template it runs on, or to their own agents and starts its conversation on their machine; with no machine to start on, the conversation that wrote the order opens the worker.
  // An item that could not start waits on its person, who hears why.
  const failed: string[] = [];
  const broke: Record<string, string> = Object.fromEntries(fell);
  for (const g of [...c.start, ...c.restart]) {
    if (!as || !owner) break;
    try {
      await put(ctx, as, { item: g.key, delegate: seat === MACHINE ? true : seat }, undefined);
      if (machine) await startOnItem(ctx, owner, g.key, { host: machine });
    } catch (err) {
      broke[g.id] = whyOf((err as Error).message);
      const line = failedLine(g, broke[g.id]!);
      c.log.push(line);
      failed.push(line);
      ctx.log.warn('order.start.failed', { order: order.key, goal: g.key, error: err as Error });
    }
  }
  // An order that closes says what its program holds next, so the turn it wakes answers from the hub, never from its own items.
  const speaks = c.speaks || failed.length > 0;
  const move: OrderMove = failed.length ? 'person' : c.move;
  const begun = [...c.start, ...c.restart].filter((g) => !broke[g.id]);
  const told: OrderNews = failed.length ? { ...c.parts, waits: [...c.parts.waits, ...failed] } : c.parts;
  const parts = c.done && speaks && owner && order.scope ? { ...told, next: [...told.next, ...aheadLines(await programAhead(ctx, owner, order.scope))] } : told;
  await itemTransaction(ctx.db, async (tx) => {
    let s = await stateById(tx, orderId, true);
    if (!s || s.class !== 'in-progress') return;
    const members = await membersOf(tx, orgId, kind.definition);
    const name = (x: ItemState) => namedBy(kind.definition, x, members);
    const labels: Record<string, LabelValue | null> = {};
    if (s.labels['move'] !== move) labels['move'] = move;
    const held = heldLabel(c.held ?? []);
    if ((s.labels['held'] ?? null) !== held) labels['held'] = held;
    const tries = triesLabel(c.tries);
    if ((typeof s.labels['tries'] === 'string' ? s.labels['tries'] : null) !== tries && !(tries === null && s.labels['tries'] === undefined)) labels['tries'] = tries;
    if (Object.keys(labels).length) s = await append(tx, { orgId, itemId: s.id, before: s, data: { type: 'changed', labels }, actor: HUB, key: undefined, answer: `${s.key}: its move is ${move}'s`, named: name });
    for (const g of c.ask) await askStopped(tx, orgId, s, g, c.tries.get(g.key) ?? TRIES, seat !== MACHINE || machine !== undefined);
    // A pass logs what it did: a line for each act, and none when it only found the order as it was.
    const acted = speaks || c.start.length + c.restart.length + c.nudge.length > 0 || Object.keys(labels).length > 0;
    if (c.log.length && acted) s = await append(tx, { orgId, itemId: s.id, before: s, data: { type: 'told', news: c.log.join(' '), parts, ...(speaks ? {} : { quiet: true as const }), ...(begun.length ? { started: begun.map((g) => g.id) } : {}), ...(Object.keys(broke).length ? { failed: broke } : {}) }, actor: HUB, key: undefined, answer: speaks ? `${s.key}: told the conversation that wrote it what moved` : `${s.key}: carried`, named: name });
    if (c.log.length && speaks) s = await wakeSession(ctx, tx, s, name);
    if (c.done) await finish(tx, orgId, s, kind.definition, name);
    for (const n of c.nudge) await nudge(tx, orgId, s, n.goal, n.position);
    for (const l of c.look) await enqueue(tx, { orgId, kind: 'order-pass', payload: { order: s.id, look: l.goal.id }, runAt: new Date(Date.now() + NUDGE_MINUTES * 60_000), dedupeKey: `order-look:${l.goal.id}:${l.position}` });
  });
  for (const g of c.drop) if (owner) await letGo(ctx, owner, order, g, Boolean(plan));
  // A running plan that stopped moving gets a look from its space's planner (VAN-3211), once for this standstill.
  if (plan && c.stalled) await queuePlanLook(ctx.db, orgId, { plan: plan.id, look: 'stalled', shape: standstill(c.stalled) });
  if (c.log.length && speaks) await wakeHub(ctx, order, parts);
  ctx.log.info('order.carried', { order: order.key, move, failed: failed.length, started: c.start.map((g) => g.key), restarted: c.restart.map((g) => g.key), nudged: c.nudge.map((n) => n.goal.key), log: c.log.length, speaks, done: c.done });
}

/**
 * The order's items with what a fuse holds (VAN-3200): each item it could
 * start, in its program's lineup, takes the room left under the builder
 * limit, or the line that holds it. The fuses are read only when an item
 * could start.
 */
async function fused(ctx: AppContext, orgId: string, order: ItemState, goals: readonly Goal[]): Promise<Goal[]> {
  const could = inOneOrder(goals.filter((g) => !closed(g) && !g.paused && !started(g) && !g.asked && !g.broke && !g.waits && !onProof(g)), (g) => g.place);
  if (!could.length) return [...goals];
  const fuses = await fusesFor(ctx, orgId, order.owner?.kind === 'user' ? order.owner.id : null);
  const why = new Map(could.map((g) => [g.id, fuses.hold(g)] as const));
  return goals.map((g) => (why.get(g.id) ? { ...g, fused: why.get(g.id)!.line, limit: why.get(g.id)!.limit } : g));
}

/** A run let go of an item a while ago: the order is worked out again, and starts it unless someone took it up. */
export async function lookAgain(ctx: AppContext, orgId: string, orderId: string): Promise<void> {
  await carry(ctx, orgId, orderId, []);
}

/**
 * The net under the check: every open order of the organization is worked
 * out again. It starts what a start nothing took up left behind, which no
 * event tells of.
 */
export async function orderNet(ctx: AppContext, orgId: string): Promise<void> {
  const rows = await ctx.db.query<{ id: string }>(`select o.id from items o join item_kinds k on k.id = o.kind_id where o.org_id = $1 and ${OPEN_ORDER} order by ${LINE_ORDER}`, [orgId]);
  for (const r of rows) {
    try {
      await carry(ctx, orgId, r.id, []);
    } catch (err) {
      ctx.log.warn('order.carry.failed', { order: r.id, error: err as Error });
    }
  }
}

/** The organizations with an order open. */
export async function orderOrgs(db: Db): Promise<string[]> {
  return (await db.query<{ org_id: string }>(`select distinct o.org_id from items o join item_kinds k on k.id = o.kind_id where ${OPEN_ORDER}`)).map((r) => r.org_id);
}

/** The conversation a start opened failed: each order that carries its item is worked out again, and says so. */
export async function startFailed(ctx: AppContext, orgId: string, conversationId: string): Promise<void> {
  const rows = await ctx.db.query<{ id: string }>(`select distinct o.id from sprout_conversations c join ${ORDER_ITEMS} oi on oi.item_id = c.item_id join items o on o.id = oi.order_id join item_kinds k on k.id = o.kind_id where c.id = $2 and o.org_id = $1 and ${OPEN_ORDER}`, [orgId, conversationId]);
  for (const r of rows) await carry(ctx, orgId, r.id, []);
}

/** A nudge ran out: the order is worked out again, and its item is stopped unless something holds it again. */
export async function nudgeRanOut(ctx: AppContext, orgId: string, orderId: string, goalId: string): Promise<void> {
  await carry(ctx, orgId, orderId, [], new Set([goalId]));
}
