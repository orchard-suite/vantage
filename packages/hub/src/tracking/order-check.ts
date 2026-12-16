/**
 * The check that carries every order (VAN-5049 points 10 to 15). It is
 * code, never a model. Each item write queues one pass in its own
 * transaction while an order is open; the pass reads the item events since
 * its bookmark, and works out again each open order they touch: the order
 * itself, or a goal it waits on. It has three rules.
 *
 * - Next: a goal that closes starts the order's next goal, in the order
 *   its goals were linked; with `together`, every goal that waits on
 *   nothing starts at once.
 * - Mend: a goal whose run went quiet is nudged: a note to the run, which
 *   it hears if it beats again, and one look back at the order after
 *   `NUDGE_MINUTES`, queued by that event. A goal whose run died, or did
 *   not come back from the nudge, starts again, once; a second stop since
 *   the last goal closed asks the person on the order.
 * - Ask: a goal's open question makes the order the person's move.
 *
 * The same pass reads who moves next on every open item its events touch
 * (ORC-4026), and mends or raises each one nobody moves (mover-mend.ts),
 * so it runs for every organization, with an order open or not.
 *
 * Every open goal says where it stands: who moves it next, or who moves
 * each item it waits on (order-stands.ts). One its person moves makes the
 * order theirs, so the order's card and its wake name the same mover.
 *
 * The hub starts the next goal itself, on the host it belongs to, so no
 * conversation has to stay open to open a worker (ORC-0077 point 14). An
 * order on a template delegates the goal to it. An order on its person's
 * machine starts the goal's conversation on a machine they named as a
 * host: the one the order was written on, else the first they named. Only
 * where they named none does the conversation that wrote the order open
 * the worker.
 *
 * Each pass that finds news wakes the conversation that wrote the order:
 * a Sprout conversation takes a message from the hub, and a session on a
 * person's machine is named by a `woke` event its listener answers. An
 * order written in a browser for the person's machine wakes the standing
 * conversation they named for its program (ORC-1025). A session that
 * works an order itself, its hand-out or a walk-in, is never woken with
 * it: that news is its own work.
 */
import type { AppContext } from '../context.ts';
import type { Db } from '../db/db.ts';
import { maybe } from '../db/db.ts';
import { hubSession, type Principal } from '../auth/principal.ts';
import { randomId } from '../crypto.ts';
import { enqueue, wakeWorkers } from '../worker/jobs.ts';
import { personPrincipal } from '../models/desk.ts';
import { conversationById, enqueue as sendToConversation } from '../sprout/store.ts';
import { sproutConfigured } from '../sprout/credential.ts';
import { dayOfPerson, today } from '../sprout/day.ts';
import { hostsOf } from '../sprout/hosts.ts';
import { startOnItem } from '../sprout/item-start.ts';
import { feedBound, itemTransaction } from './feed.ts';
import { append, HUB, stateById } from './store.ts';
import { kindById, type KindDef } from './kinds.ts';
import { startWait } from './streams.ts';
import { inOneOrder, placesIn, streamKinds, type Place } from './next.ts';
import { membersOf, namedBy } from './gate.ts';
import { hubAsksOf } from './questions.ts';
import { stoppedQuestion } from './hub-questions.ts';
import { stopsOf } from './stop-words.ts';
import { WAITS } from './facts.ts';
import { put } from './write.ts';
import { folds, noteWake } from './wake-outcome.ts';
import { fromOf, MACHINE, seatOf, TOGETHER, wakeWords, type OrderMove, type OrderNews } from './order.ts';
import { OPEN_ORDER } from './order-measures.ts';
import { mendMovers } from './mover-mend.ts';
import { standsOf, type Stand } from './order-stands.ts';
import { standingFor } from './standing-run.ts';
import { carryWalkIn, isWalkIn } from './walk-in.ts';
import { WAKE_HOLD_MINUTES, type Seat } from './wake-shape.ts';
import { WAKE_HELD } from './wake-hold.ts';
import { programAhead, type ProgramFacts } from '../program/facts.ts';
import type { EventData, ItemState, LabelValue } from './state.ts';

/** How many item events one pass reads. */
const PASS_BATCH = 500;
/** A run that stops this many times since its order's last goal closed goes to the person. */
export const TRIES = 2;
/** How long a run that went quiet has to come back before its goal starts again. */
export const NUDGE_MINUTES = 10;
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
  // The first pass starts just before the oldest open order's first event, so the order that queued it is carried; with none open, at the newest event.
  const from =
    mark?.position ??
    (await maybe<{ p: string }>(
      ctx.db,
      `select coalesce(min(e.position) - 1, 0) as p from item_events e
        where e.item_id = (select o.id from items o join item_kinds k on k.id = o.kind_id where o.org_id = $1 and ${OPEN_ORDER} order by o.created_at limit 1)`,
      [orgId],
    ))?.p ??
    bound;
  const events = await ctx.db.query<PassEvent>(`select e.position, e.item_id, e.type, e.data, e.actor_kind from item_events e where e.org_id = $1 and e.position > $2 and e.position <= $3 order by e.position limit ${PASS_BATCH}`, [orgId, from, bound]);
  const ids = [...new Set(events.map((e) => e.item_id))];
  const news = [...new Set(events.filter((e) => !(e.actor_kind === 'system' && OWN_WRITES.has(e.type))).map((e) => e.item_id))];
  const touched = news.length
    ? await ctx.db.query<{ id: string }>(
        `select o.id from items o join item_kinds k on k.id = o.kind_id where o.org_id = $1 and ${OPEN_ORDER}
           and (o.id = any($2::text[]) or exists (select 1 from item_links l where l.item_id = o.id and l.rel = 'waits-on' and l.target = any($2::text[]))
                or exists (select 1 from item_links l join item_links pl on pl.target = l.target and pl.rel = 'part-of' where l.item_id = o.id and l.rel = 'waits-on' and pl.item_id = any($2::text[])))
         order by o.key`,
        [orgId, news],
      )
    : [];
  for (const o of touched) {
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
  const last = events.at(-1)?.position;
  if (last) await ctx.db.query('insert into order_cursors (org_id, position) values ($1, $2) on conflict (org_id) do update set position = greatest(order_cursors.position, excluded.position)', [orgId, last]);
  if (events.length === PASS_BATCH) await enqueue(ctx.db, { orgId, kind: 'order-pass', payload: {}, dedupeKey: passKey(orgId) });
  return { read: events.length, orders: touched.length };
}

/** A part of a goal, with its kind's states of class done. */
interface Part {
  readonly id: string;
  readonly key: string;
  readonly title: string;
  readonly doneStates: readonly string[];
  /** A run or a person holds it now. */
  readonly held: boolean;
  /** An open question on it waits on a person. */
  readonly asked: boolean;
}

/** A goal as the check reads it. */
export interface Goal {
  readonly id: string;
  readonly key: string;
  readonly title: string;
  readonly class: string;
  readonly held: boolean;
  /** It, or an open part of it, is held: someone works it now. */
  readonly busy: boolean;
  readonly asked: boolean;
  readonly waits: boolean;
  /** The run that last claimed it. */
  readonly run: string | null;
  /** The order started it after a person or an agent last moved it, and no run on it or a part of it let go since; its proof moving it says nothing of that. */
  readonly ordered: boolean;
  /** The order started it once, and a run on it or a part of it let go since. */
  readonly lapsed: boolean;
  /** The order started it, and a run on it or a part of it let go less than `NUDGE_MINUTES` ago: the next run may be taking it up. */
  readonly settling: boolean;
  /** The session that waited on it resumes it (ORC-1021): it is still its waiter, or a wake holds it for that session. */
  readonly resumes: boolean;
  /** Its parts, so a part that ships is the order's news. */
  readonly parts: readonly Part[];
  /** Its kind's states of class done: a move between two of them is no news. */
  readonly doneStates: readonly string[];
  /** Why it may not start now: its stream holds as many started items as it may (VAN-3165). */
  readonly full: string | null;
  /** Where it stands in its program's one order (VAN-5055); none for a goal in no stream. */
  readonly place?: Place;
  /** Who moves it next, or each item at the end of what it waits on (order-stands.ts); none for a goal closed. */
  readonly stands: readonly Stand[];
}

const closed = (g: Pick<Goal, 'class'>): boolean => g.class === 'done' || g.class === 'parked';
/**
 * Under way: someone holds it or a part of it, or the order started it and
 * no run let go since, or one let go a moment ago. Its state says nothing
 * of that: a goal its proof keeps in progress, or one handed to agents,
 * with nobody on it, is not under way, and the order starts it again. A
 * goal the session that waited on it resumes is under way: the order never
 * starts a second worker beside it.
 */
const started = (g: Goal): boolean => g.busy || g.ordered || g.settling || g.resumes;
const named = (g: Pick<Goal, 'key' | 'title'>): string => `${g.key} (${g.title})`;

/** A run that ended this way left its work undone. */
const STOPPED_RUN = new Set(['failed', 'aborted', 'budget']);
/** A claim that ended this way ended with its run gone; a run that went quiet (`lost`) is nudged first. */
const STOPPED_CLAIM = new Set(['lapsed']);

type GoalRow = Omit<Goal, 'doneStates' | 'full' | 'place' | 'stands'> & { readonly kind_id: string; readonly state: string; readonly org_id: string };

/** The order's goals in the order they were linked, each with whether it rests, its kind's done states, whether its stream is full, and who moves it next as told to the order's person. */
async function goalsOf(ctx: AppContext, db: Db, orderId: string, person: string | null): Promise<Goal[]> {
  const rows = await db.query<GoalRow>(
    `select i.id, i.key, i.title, i.class, i.kind_id, i.state, i.org_id,
            coalesce(s.at > greatest(coalesce((select max(m.position) from item_events m where m.item_id = i.id and m.type = 'moved' and m.actor_kind <> 'system'), 0), coalesce(g.at, 0)), false) as ordered,
            coalesce(s.at < g.at, false) as lapsed,
            coalesce(s.at < g.at and g.time > now() - make_interval(mins => ${NUDGE_MINUTES}), false) as settling,
            (select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'key', p.key, 'title', p.title,
                       'held', p.class <> 'done' and (p.holders <> '[]'::jsonb or (p.claim_until is not null and p.claim_until > now())),
                       'asked', p.class not in ('done', 'parked') and jsonb_array_length(p.questions) > 0,
                       'doneStates', (select coalesce(jsonb_agg(st ->> 'id'), '[]'::jsonb) from item_kinds pk, jsonb_array_elements(pk.definition -> 'states') st where pk.id = p.kind_id and st ->> 'class' = 'done'))), '[]'::jsonb)
               from item_links pl join items p on p.id = pl.item_id where pl.rel = 'part-of' and pl.target = i.id) as parts,
            (i.holders <> '[]'::jsonb or (i.claim_until is not null and i.claim_until > now())) as held,
            (i.waiter is not null or ${WAKE_HELD}) as resumes,
            jsonb_array_length(i.questions) > 0 as asked,
            ${WAITS} as waits,
            (select c.data ->> 'run' from item_events c where c.item_id = i.id and c.type = 'claimed' order by c.position desc limit 1) as run
       from item_links l join items i on i.id = l.target
       left join lateral (select max(t.position) as at from item_events t where t.item_id = $1 and t.type = 'told' and t.data -> 'started' ? i.id) s on true
       -- The last time a run on the goal or a part of it let go.
       left join lateral (select r.position as at, r.at as time from item_events r
                           where (r.item_id = i.id or r.item_id in (select pl.item_id from item_links pl where pl.rel = 'part-of' and pl.target = i.id))
                             and r.type in ('released', 'run-ended')
                           order by r.position desc limit 1) g on true
      where l.item_id = $1 and l.rel = 'waits-on'
      order by l.ord`,
    [orderId],
  );
  const defs = new Map<string, KindDef | undefined>();
  const places = rows.length ? await placesIn(db, rows[0]!.org_id, await streamKinds(db, rows[0]!.org_id)) : new Map<string, Place>();
  const stands = rows.length ? await standsOf(ctx, rows[0]!.org_id, person, rows.filter((r) => !closed(r)).map((r) => r.id)) : new Map<string, Stand[]>();
  const goals: Goal[] = [];
  for (const r of rows) {
    if (!defs.has(r.kind_id)) defs.set(r.kind_id, (await kindById(db, r.kind_id))?.definition);
    const def = defs.get(r.kind_id);
    const full = def && !r.held && !closed(r) ? ((await startWait(db, ctx, def, { id: r.id, orgId: r.org_id, kindId: r.kind_id, key: r.key, class: r.class as ItemState['class'] })) ?? null) : null;
    const busy = r.held || r.parts.some((x) => x.held);
    goals.push({ id: r.id, key: r.key, title: r.title, class: r.class, held: r.held, busy, asked: r.asked, waits: r.waits, run: r.run, ordered: r.ordered, lapsed: r.lapsed, settling: r.settling, resumes: r.resumes, parts: r.parts, doneStates: def ? def.states.filter((x) => x.class === 'done').map((x) => x.id) : [], full, stands: stands.get(r.id) ?? [], ...(places.get(r.id) ? { place: places.get(r.id)! } : {}) });
  }
  return goals;
}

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
  /** Goals whose run went quiet, each with the event that said so. */
  readonly nudge: { readonly goal: Goal; readonly position: string }[];
  /** Goals a run let go of with nobody on them, each with the event: the order looks at them again once `NUDGE_MINUTES` pass. */
  readonly look: { readonly goal: Goal; readonly position: string }[];
  readonly askTwice: Goal | undefined;
  readonly move: OrderMove;
  readonly tries: number;
  readonly done: boolean;
  /** It has no goals yet, and nothing changes. */
  readonly none?: true;
}

/**
 * Works out what one order needs from the events that touch it, with no
 * write: the news for its conversation, the goals to start or start
 * again, whether a goal stopped twice, whose move it is, its tries, and
 * whether it is done. `machine` is the host the hub starts a goal on for
 * an order on its person's machine; with none, the conversation that wrote
 * it opens the worker.
 */
export function workOut(order: Pick<ItemState, 'id' | 'labels'>, goals: readonly Goal[], events: readonly Pick<PassEvent, 'item_id' | 'data' | 'position'>[], ranOut: ReadonlySet<string> = new Set(), machine?: string, said: ReadonlySet<string> = new Set()): Carried {
  const byId = new Map(goals.map((g) => [g.id, g]));
  const partOf = new Map(goals.flatMap((g) => g.parts.map((x) => [x.id, { part: x, goal: g }] as const)));
  const news: string[] = [];
  const parts = { shipped: [] as string[], next: [] as string[], waits: [] as string[] };
  // Each line goes to the log in the order it happened, and to the part of the wake it belongs in; a line about a goal says where that goal stands.
  const told = new Set<string>();
  const say = (part: keyof OrderNews, line: string, about?: Pick<Goal, 'id'>): void => {
    news.push(line);
    parts[part].push(line);
    if (about) told.add(about.id);
  };
  // One of the four events the conversation that wrote it hears of (VAN-5049 point 15): a goal shipped, a run stopped for good, a question waits, the order is done.
  let heard = false;
  const stopped = new Map<string, Goal>();
  const quiet = new Map<string, { goal: Goal; position: string }>();
  // A goal held again, by its run come back or another, is not stopped.
  const down = (g: Goal): boolean => !closed(g) && !g.busy;
  const letGo = new Map<string, { goal: Goal; position: string }>();
  let tries = Number(order.labels['tries'] ?? 0) || 0;
  for (const e of events) {
    const d = e.data;
    // A part that ships is the goal moving, and news the conversation hears, said once as a goal is.
    const pt = partOf.get(e.item_id);
    if (pt && d.type === 'moved' && d.class === 'done' && !pt.part.doneStates.includes(d.from)) {
      say('shipped', `${named(pt.part)}, a part of ${pt.goal.key}, is done.`);
      heard = true;
    }
    // A question on a part waits on the person as one on the goal does.
    if (pt && d.type === 'asked') {
      say('waits', `${named(pt.part)}, a part of ${pt.goal.key}, asks you: ${d.text}`, pt.part);
      heard = true;
    }
    // A run on a part that lets go, with nobody left on the goal, leaves it to the order.
    if (pt && (d.type === 'released' || d.type === 'run-ended') && down(pt.goal)) letGo.set(pt.goal.id, { goal: pt.goal, position: e.position });
    const g = byId.get(e.item_id);
    if (!g) continue;
    // A goal says it is done once: a move from one done state to another, reported to shipped, is no news.
    if (d.type === 'moved' && d.class === 'done' && !g.doneStates.includes(d.from)) {
      say('shipped', `${named(g)} is done.`);
      heard = true;
      tries = 0;
    } else if (d.type === 'moved' && d.class === 'parked') {
      say('next', `${named(g)} was dropped.`);
      tries = 0;
    } else if (d.type === 'asked') {
      say('waits', `${named(g)} asks you: ${d.text}`, g);
      heard = true;
    }
    else if (d.type === 'released' && d.how === 'lost' && down(g)) quiet.set(g.id, { goal: g, position: e.position });
    else if (d.type === 'released' && d.how && STOPPED_CLAIM.has(d.how) && down(g)) stopped.set(g.id, g);
    else if (d.type === 'run-ended' && STOPPED_RUN.has(d.outcome) && down(g)) stopped.set(g.id, g);
    else if ((d.type === 'released' || d.type === 'run-ended') && down(g)) letGo.set(g.id, { goal: g, position: e.position });
  }
  // A nudge that ran out with its goal still down is a stop.
  for (const id of ranOut) {
    const g = byId.get(id);
    if (g && down(g)) stopped.set(g.id, g);
  }
  for (const id of stopped.keys()) quiet.delete(id);
  for (const id of [...stopped.keys(), ...quiet.keys()]) letGo.delete(id);
  const look = [...letGo.values()];
  const nudge = [...quiet.values()];
  for (const n of nudge) say('next', `The run on ${named(n.goal)} went quiet. It is nudged, and starts again in ${NUDGE_MINUTES} minutes unless it comes back.`, n.goal);
  // An order is written before its goals are linked: with none yet, it waits for them.
  if (!goals.length) return { log: [], parts, speaks: false, start: [], restart: [], nudge: [], look: [], askTwice: undefined, move: 'run', tries, done: false, none: true };
  const open = goals.filter((g) => !closed(g));
  if (!open.length) {
    say('shipped', 'Every goal of the order is done.');
    return { log: news, parts, speaks: true, start: [], restart: [], nudge: [], look: [], askTwice: undefined, move: 'person', tries: 0, done: true };
  }
  const seat = seatOf(order);
  // Where the hub starts a goal: the template, or the person's machine it names; none when only the conversation that wrote the order can.
  const where = seat === MACHINE ? machine : seat;
  const restart: Goal[] = [];
  // With no machine to start on, a run on a person's machine starts again only through the conversation that wrote the order, which must hear of it.
  const waking: Goal[] = [];
  let askTwice: Goal | undefined;
  for (const g of stopped.values()) {
    tries++;
    if (tries >= TRIES) {
      askTwice = g;
      heard = true;
      say('waits', `${named(g)} stopped ${tries} times. It waits on you: look at it, then say to try again or let it go.`, g);
    } else if (where === undefined) {
      waking.push(g);
      say('waits', `The run on ${named(g)} stopped. Wake the session that held it, or open a new worker on it.`, g);
    } else {
      restart.push(g);
      say('next', `The run on ${named(g)} stopped, so it starts again on ${where}.`, g);
    }
  }
  // A goal that waits moves only as what it waits on moves, read from the one fold (ORC-4026), whoever holds it: the session on it is its waiter.
  const working = open.filter((g) => !stopped.has(g.id) && !quiet.has(g.id) && (g.waits ? g.stands.some((x) => x.working) : started(g)));
  // Goals take their turns in their program's one order, so a move on the roadmap steers the order (VAN-5055).
  const ready = inOneOrder(open.filter((g) => !started(g) && !g.waits && !g.asked), (g) => g.place);
  const idle = !askTwice && !(working.length || restart.length || waking.length || nudge.length);
  // A goal whose stream is full is skipped, and the order says what fills the stream (VAN-3165); with none left to start, it asks its person.
  const together = order.labels['together'] === TOGETHER;
  const first = ready.findIndex((g) => !g.full);
  const turn = askTwice ? [] : together ? ready : idle ? ready.slice(0, first < 0 ? ready.length : first + 1) : [];
  const full = turn.filter((g) => g.full);
  const start = turn.filter((g) => !g.full);
  for (const g of full) say('waits', `${g.full}.`, g);
  if (full.length && !start.length && order.labels['move'] !== 'person') heard = true;
  for (const g of start) {
    const lead = g.lapsed ? `Nobody works on ${named(g)} since its last run let go, so it starts again` : `${named(g)} is next`;
    say('next', where === undefined ? `${lead}. Open a worker on it on this machine.` : `${lead}, and it starts on ${where}.`, g);
  }
  // Every open goal the pass said nothing of says where it stands: who moves it, or who moves each item it waits on.
  const placed: { readonly whose: 'yours' | 'under-way' | 'others'; readonly line: string }[] = [];
  for (const g of open) {
    for (const x of g.parts) if (x.asked && !told.has(x.id)) placed.push({ whose: 'yours', line: `${named(x)}, a part of ${g.key}, waits on you: its page has the card.` });
    if (told.has(g.id)) continue;
    if (g.asked) placed.push({ whose: 'yours', line: `${named(g)} waits on you: its page has the card.` });
    else if (!working.includes(g) && !g.waits) placed.push({ whose: 'under-way', line: `${named(g)} waits its turn.` });
    else if (!g.stands.length) placed.push({ whose: 'others', line: `${named(g)} waits on work outside this order.` });
    else for (const s of g.stands) placed.push({ whose: s.mine ? 'yours' : s.working ? 'under-way' : 'others', line: `${named(g)} ${s.self ? s.said.self : `waits on ${s.link}, ${s.said.item}`}.` });
  }
  // A goal that waits on its person makes the order theirs, as a question does (VAN-5049 point 12), so its card and its wake name the same mover.
  const asking = askTwice !== undefined || (full.length > 0 && !start.length) || open.some((g) => g.asked) || placed.some((x) => x.whose === 'yours');
  const moving = working.length + start.length + restart.length + waking.length + nudge.length > 0;
  // With nothing under it moving, the order is its person's (VAN-5049 point 8), so what holds it is theirs to see.
  const stuck = !asking && !moving;
  // The log says where goals stand only when nothing new happened, so a change of whose move it is reads with its why.
  const nothingNew = !news.length;
  for (const x of placed) {
    parts[x.whose === 'yours' || (x.whose === 'others' && stuck) ? 'waits' : 'next'].push(x.line);
    if (nothingNew) news.push(x.line);
  }
  // While a goal is open, Next says what it waits for, never that nothing starts.
  if (!parts.next.length) parts.next.push(`No new goal starts until ${open.map(named).join(' and ')} ${open.length > 1 ? 'ship' : 'ships'}.`);
  const move: OrderMove = asking || !moving ? 'person' : seat === MACHINE ? 'machine' : 'run';
  // A step that is its person's, which the last wake did not say, is news they hear, as a question is; what others move is never theirs to hear.
  if (placed.some((x) => x.whose === 'yours' && !said.has(x.line))) heard = true;
  // The conversation hears only of the four events, and of a worker on its own machine only it can open or wake.
  const speaks = heard || (where === undefined && (start.length > 0 || waking.length > 0));
  return { log: news, parts, speaks, start, restart, nudge, look, askTwice, move, tries, done: false };
}

/** What a program holds once an order closes: its next goal, and each open item no stream reaches; or that it holds nothing. */
export function aheadLines(a: Pick<ProgramFacts, 'goal' | 'stray'>): string[] {
  const out: string[] = [];
  if (a.goal) out.push(`${named(a.goal)} is the roadmap's next item.`);
  if (a.stray.total) {
    const more = a.stray.total - a.stray.rows.length;
    out.push(`${a.stray.total === 1 ? 'One open item sits' : `${a.stray.total} open items sit`} off the roadmap, where no initiative reaches: ${a.stray.rows.map(named).join(', ')}${more > 0 ? `, and ${more} more` : ''}. Sort each under an initiative, close it, or name it as your person's to do.`);
  }
  if (!out.length) out.push('The roadmap holds no open goal, and no open work sits off it.');
  return out;
}

/** Works one order out again and acts on it. */
/** What the last wake of the order told its person waits on them. */
async function saidOf(db: Db, orderId: string): Promise<Set<string>> {
  const row = await maybe<{ waits: string[] | null }>(db, "select e.data -> 'parts' -> 'waits' as waits from item_events e where e.item_id = $1 and e.type = 'told' and not (e.data ? 'quiet') order by e.position desc limit 1", [orderId]);
  return new Set(row?.waits ?? []);
}

async function carry(ctx: AppContext, orgId: string, orderId: string, all: readonly PassEvent[], ranOut?: ReadonlySet<string>): Promise<void> {
  const order = await stateById(ctx.db, orderId);
  if (!order || order.class !== 'in-progress') return;
  const kind = await kindById(ctx.db, order.kindId);
  if (!kind) return;
  const goals = await goalsOf(ctx, ctx.db, orderId, order.owner?.kind === 'user' ? order.owner.id : null);
  // A walk-in's goals are its session's to work, never the check's to start; it finishes like any order once they close.
  const open = goals.filter((g) => !closed(g));
  if (isWalkIn(order.labels) && open.length) return carryWalkIn(ctx, orgId, orderId, open.some((g) => g.held));
  const ids = new Set([orderId, ...goals.flatMap((g) => [g.id, ...g.parts.map((x) => x.id)])]);
  const owner = order.owner?.kind === 'user' ? await personPrincipal(ctx.db, order.owner.id) : undefined;
  const seat = seatOf(order);
  const machine = seat === MACHINE && owner ? await machineOf(ctx, order, owner) : undefined;
  const c = workOut(order, goals, all.filter((e) => ids.has(e.item_id)), ranOut, machine, await saidOf(ctx.db, orderId));
  if (c.none) return;
  const as: Principal | undefined = owner ? { ...owner, surface: 'mcp', agent: ORDER_AGENT, session: hubSession(ORDER_AGENT.id, orderId) } : undefined;
  // A start acts as the order's person: it delegates the goal to the template it runs on, or to their own agents and starts its conversation on their machine; with no machine to start on, the conversation that wrote the order opens the worker.
  // A goal that could not start waits on its person, who hears why.
  const failed: string[] = [];
  for (const g of [...c.start, ...c.restart]) {
    if (!as || !owner) break;
    try {
      await put(ctx, as, { item: g.key, delegate: seat === MACHINE ? true : seat }, undefined);
      if (machine) await startOnItem(ctx, owner, g.key, { host: machine });
    } catch (err) {
      const line = `${named(g)} could not start: ${(err as Error).message}`;
      c.log.push(line);
      failed.push(line);
      ctx.log.warn('order.start.failed', { order: order.key, goal: g.key, error: err as Error });
    }
  }
  // An order that closes says what its program holds next, so the turn it wakes answers from the hub, never from its own goals.
  const speaks = c.speaks || failed.length > 0;
  const told: OrderNews = failed.length ? { ...c.parts, waits: [...c.parts.waits, ...failed] } : c.parts;
  const parts = c.done && speaks && owner && order.scope ? { ...told, next: [...told.next, ...aheadLines(await programAhead(ctx, owner, order.scope))] } : told;
  await itemTransaction(ctx.db, async (tx) => {
    let s = await stateById(tx, orderId, true);
    if (!s || s.class !== 'in-progress') return;
    const members = await membersOf(tx, orgId, kind.definition);
    const name = (x: ItemState) => namedBy(kind.definition, x, members);
    const labels: Record<string, LabelValue | null> = {};
    if (s.labels['move'] !== c.move) labels['move'] = c.move;
    if (Number(s.labels['tries'] ?? 0) !== c.tries) labels['tries'] = c.tries;
    if (Object.keys(labels).length) s = await append(tx, { orgId, itemId: s.id, before: s, data: { type: 'changed', labels }, actor: HUB, key: undefined, answer: `${s.key}: its move is ${c.move}'s`, named: name });
    if (c.askTwice) s = await hubAsksOf(tx, orgId, s, s.owner ? [s.owner] : [], stoppedQuestion(named(s), named(c.askTwice), c.tries, await stopsOf(tx, c.askTwice.id, c.tries), seat !== MACHINE || machine !== undefined), name);
    // A pass logs what it did: a line for each act, and none when it only found the order as it was.
    const acted = speaks || c.start.length + c.restart.length + c.nudge.length > 0 || Object.keys(labels).length > 0;
    if (c.log.length && acted) s = await append(tx, { orgId, itemId: s.id, before: s, data: { type: 'told', news: c.log.join(' '), parts, ...(speaks ? {} : { quiet: true as const }), ...(c.start.length + c.restart.length ? { started: [...c.start, ...c.restart].map((g) => g.id) } : {}) }, actor: HUB, key: undefined, answer: speaks ? `${s.key}: told the conversation that wrote it what moved` : `${s.key}: carried`, named: name });
    if (c.log.length && speaks) s = await wakeSession(ctx, tx, s, name);
    if (c.done) await finish(tx, orgId, s, kind.definition, name);
    for (const n of c.nudge) await nudge(tx, orgId, s, n.goal, n.position);
    for (const l of c.look) await enqueue(tx, { orgId, kind: 'order-pass', payload: { order: s.id, look: l.goal.id }, runAt: new Date(Date.now() + NUDGE_MINUTES * 60_000), dedupeKey: `order-look:${l.goal.id}:${l.position}` });
  });
  if (c.log.length && speaks) await wakeSprout(ctx, order, parts);
  ctx.log.info('order.carried', { order: order.key, move: c.move, started: c.start.map((g) => g.key), restarted: c.restart.map((g) => g.key), nudged: c.nudge.map((n) => n.goal.key), log: c.log.length, speaks, done: c.done });
}

/**
 * Nudges the run of a goal that went quiet: a note addressed to that run,
 * which it hears on its next beat, and one look back at the order once
 * `NUDGE_MINUTES` pass, queued by the event that said it went quiet.
 */
async function nudge(tx: Db, orgId: string, order: ItemState, g: Goal, position: string): Promise<void> {
  if (g.run) {
    const goal = await stateById(tx, g.id, true);
    const kind = goal && (await kindById(tx, goal.kindId));
    if (goal && kind) {
      const members = await membersOf(tx, orgId, kind.definition);
      await append(tx, { orgId, itemId: goal.id, before: goal, data: { type: 'noted', text: `The order ${order.key} (${order.title}) waits on this. Carry on, or say what stops you.`, to: g.run }, actor: HUB, key: undefined, answer: `${goal.key}: nudged its run`, named: (x) => namedBy(kind.definition, x, members) });
    }
  }
  await enqueue(tx, { orgId, kind: 'order-pass', payload: { order: order.id, goal: g.id }, runAt: new Date(Date.now() + NUDGE_MINUTES * 60_000), dedupeKey: `order-nudge:${g.id}:${position}` });
}

/** A run let go of a goal a while ago: the order is worked out again, and starts it unless someone took it up. */
export async function lookAgain(ctx: AppContext, orgId: string, orderId: string): Promise<void> {
  await carry(ctx, orgId, orderId, []);
}

/** A nudge ran out: the order is worked out again, and its goal is stopped unless something holds it again. */
export async function nudgeRanOut(ctx: AppContext, orgId: string, orderId: string, goalId: string): Promise<void> {
  await carry(ctx, orgId, orderId, [], new Set([goalId]));
}

/** Moves an order whose goals all closed to its done state. */
async function finish(tx: Db, orgId: string, s: ItemState, def: KindDef, name: (x: ItemState) => ReturnType<typeof namedBy>): Promise<void> {
  const to = def.moves.find((m) => m.from === s.state && def.states.find((x) => x.id === m.to)?.class === 'done')?.to;
  if (!to) return;
  await append(tx, { orgId, itemId: s.id, before: s, data: { type: 'moved', from: s.state, to, class: 'done', note: 'Every goal it waits on closed.' }, actor: HUB, key: undefined, answer: `${s.key} moved ${s.state} → ${to}: every goal closed`, named: name });
}

/** The machine the hub starts an order's goals on: the one its person wrote it on when they named that a host, else the first they named; none when they named none. */
async function machineOf(ctx: AppContext, s: ItemState, p: Principal): Promise<string | undefined> {
  const hosts = await hostsOf(ctx.db, { orgId: p.orgId, userId: p.userId });
  if (!hosts.length) return undefined;
  const from = fromOf(s.labels['from']);
  const run = from && 'run' in from ? await maybe<{ seat: Seat | null }>(ctx.db, 'select seat from runs where org_id = $1 and id = $2', [s.orgId, from.run]) : undefined;
  return (hosts.find((h) => h.machine === run?.seat?.machine) ?? hosts[0])!.machine;
}

/** Wakes a Sprout conversation that wrote the order: the news goes to it as a message from the hub, or to the person's conversation of the day once that one rolled into history. */
async function wakeSprout(ctx: AppContext, s: ItemState, news: OrderNews): Promise<void> {
  const from = fromOf(s.labels['from']);
  if (!from || !('conversation' in from) || !sproutConfigured(ctx.config)) return;
  const row = await conversationById(ctx.db, from.conversation);
  if (!row) return;
  const rolled = row.day !== null && row.day !== (await dayOfPerson(ctx, row.user_id, undefined));
  const to = rolled ? (await today(ctx, { orgId: row.org_id, userId: row.user_id }, row.model, undefined)).row : row;
  await sendToConversation(ctx.db, to.id, wakeWords(s, news), { scheduled: true });
  ctx.log.info('order.woke', { order: s.key, conversation: to.id });
}

/**
 * Wakes a session on a person's machine: the one that wrote the order, or,
 * for an order written in a browser for their machine, the standing
 * conversation they named for its program (ORC-1025). A `woke` event names
 * its run and seat, and that machine's listener resumes it with the news
 * the order was just told. An order its own session works (a walk-in, or
 * the order the hub wrote for that run's hand-out) wakes nobody: the
 * session made the news. Answers the order's state after.
 */
async function wakeSession(ctx: AppContext, tx: Db, s: ItemState, name: (x: ItemState) => ReturnType<typeof namedBy>): Promise<ItemState> {
  const from = fromOf(s.labels['from']);
  const standing = !from && seatOf(s) === MACHINE && s.owner?.kind === 'user' ? await standingFor(tx, s.orgId, s.owner.id, s.scope) : undefined;
  const runId = from && 'run' in from ? from.run : standing?.run;
  if (!runId || isWalkIn(s.labels)) return s;
  const run = await maybe<{ agent_id: string | null; user_id: string | null; seat: Seat | null; own: boolean }>(tx, `select agent_id, user_id, seat, coalesce(handout ->> 'order' = $3, false) as own from runs where org_id = $1 and id = $2`, [s.orgId, runId, s.key]);
  if (!run?.agent_id || !run.user_id || run.own) return s;
  const until = new Date(Date.now() + WAKE_HOLD_MINUTES * 60_000).toISOString();
  const session = run.seat?.session ?? runId;
  if (await folds(tx, { orgId: s.orgId, itemId: s.id, run: runId })) {
    ctx.log.info('order.wake-folded', { order: s.key, run: runId });
    return s;
  }
  ctx.log.info('order.woke', { order: s.key, run: runId, standing: !!standing, machine: run.seat?.machine, app: run.seat?.app });
  const woke = await append(tx, { orgId: s.orgId, itemId: s.id, before: s, data: { type: 'woke', run: runId, agentId: run.agent_id, userId: run.user_id, session, ...(run.seat ? { seat: run.seat } : {}), until }, actor: HUB, key: undefined, answer: standing ? `${s.key}: its news woke the conversation that stands for its program` : `${s.key}: its news woke the session that wrote it`, named: name });
  await noteWake(tx, { orgId: s.orgId, itemId: s.id, key: s.key, run: runId, userId: run.user_id, seat: run.seat ?? undefined, until });
  return woke;
}

