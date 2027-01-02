/**
 * The check that carries every item with a go (VAN-5041 points 10 to 15,
 * VAN-3211 point 12). It is code, never a model. Each item write queues
 * one pass in its own transaction; the pass reads the item events since
 * its bookmark, and works out again each group of started work they touch
 * (go.ts `groupKey`): the work of one running plan, a session's walk-in,
 * or one person's starts from one place. It has three rules
 * (go-work.ts):
 *
 * - Next: every open item that waits on nothing starts, first in its
 *   program's lineup, inside the two fuses. An item that closes frees each
 *   item that waited only on it, in the same pass.
 * - Mend: an item whose run went quiet is nudged, and looked at again after
 *   `NUDGE_MINUTES`. One whose run died, or did not come back, or whose
 *   builder's turn ended with the item neither done, waiting, nor asking
 *   (rest.ts), starts again. Its second stop with nothing gained between
 *   asks its person on that item, and holds that item alone. The answer
 *   starts it again, or takes its go back.
 * - Ask: an item's open question makes it its person's move.
 *
 * Whose move each item is, and its tries, are kept on its go; a plan sums
 * them. The same pass reads who moves next on every open item its events
 * touch (ORC-4026), and mends or raises each one nobody moves
 * (mover-mend.ts), so it runs for every organization.
 *
 * The hub starts the next item itself, on the host it belongs to, so no
 * conversation has to stay open to open a worker (ORC-0077 point 14).
 * A pass that finds a stop, a question, or the work done wakes the
 * conversation that gave the go (go-wake.ts). One that finds only an item
 * that shipped shows it there and starts no turn: the agent is told with
 * its next one. A session that works the item itself is never woken.
 */
import type { AppContext } from '../context.ts';
import type { Db } from '../db/db.ts';
import { maybe } from '../db/db.ts';
import { hubSession, type Principal } from '../auth/principal.ts';
import { enqueue } from '../worker/jobs.ts';
import { personPrincipal } from '../models/desk.ts';
import { startOnItem } from '../sprout/item-start.ts';
import { putAway } from '../sprout/put-away.ts';
import { feedBound, itemTransaction } from './feed.ts';
import { append, HUB, stateById } from './store.ts';
import type { EventData } from './state.ts';
import { kindById } from './kinds.ts';
import { membersOf, namedBy } from './gate.ts';
import { closed, goalsOf, named, onProof, started, type Goal } from './go-goals.ts';
import { inOneOrder } from './next.ts';
import { askStopped, letGo, machineOf, nudge } from './go-acts.ts';
import { keepGo, takeGo } from './go-give.ts';
import { put } from './write.ts';
import { GO_OPEN, groupOf, MACHINE, NUDGE_MINUTES, seatOf, TRIES, type Go, type GoMove, type GoNews } from './go.ts';
import { brokeId, failedLine, workOut, type PassEvent } from './go-work.ts';
import { couldNotStart, type NewsLine } from './wake-words.ts';
import { aheadLines, showHub, wakeHub, wakeSession, type Starter } from './go-wake.ts';
import { mendMovers } from './mover-mend.ts';
import { fusesFor } from './fuse.ts';
import { failedStarts, whyOf } from './starting.ts';
import { finishPlans, plansMoved } from './plan-run.ts';
import { plansChanged } from './plan-graph.ts';
import { queuePlanLook, standstill } from '../jobs/plan-queue.ts';
import { programAhead } from '../program/facts.ts';
import { moveOrders } from './go-move.ts';
import { moveHorizons } from './horizon-move.ts';
import { locksOf } from './lock.ts';
import { reviewHolds } from './plan-held.ts';
import { passKey } from './go-queue.ts';
import { startReach, whoStarts, type Yes } from '../starters.ts';
import { syncGates } from './start-asks.ts';

/** How many item events one pass reads. */
const PASS_BATCH = 500;
/** Who the check's starts name beside the person who started the work. */
export const GO_AGENT = { id: 'starts', label: 'Starts' } as const;

/** What the check writes itself: news of a pass is never news to the next one, or a start that fails would wake it forever. */
const OWN_WRITES = new Set<string>(['told', 'woke', 'changed', 'go-kept']);
const OPEN = "('not-started', 'in-progress')";

/** One pass over the item events since the bookmark: each group of started work they touch is worked out again. Answers how many events it read and groups it carried. */
export async function goPass(ctx: AppContext, orgId: string): Promise<{ read: number; groups: number }> {
  const mark = await maybe<{ position: string }>(ctx.db, 'select position from go_cursors where org_id = $1', [orgId]);
  const bound = await feedBound(ctx.db);
  // The first pass starts just before the oldest open go, or the oldest open plan's first event, so the one that queued it is carried; with neither, at the first event.
  const from =
    mark?.position ??
    (await maybe<{ p: string }>(
      ctx.db,
      `select coalesce(least((select min((g.go ->> 'position')::bigint) from items g where g.org_id = $1 and ${GO_OPEN}),
                    (select min(e.position) from item_events e where e.item_id = (select p.id from items p join item_kinds k on k.id = p.kind_id where p.org_id = $1 and k.root = 'plan' and p.class in ${OPEN} order by p.created_at limit 1))) - 1, 0) as p`,
      [orgId],
    ))?.p ??
    bound;
  const events = await ctx.db.query<PassEvent>(`select e.position, e.item_id, e.type, e.data, e.actor_kind, e.actor_id from item_events e where e.org_id = $1 and e.position > $2 and e.position <= $3 order by e.position limit ${PASS_BATCH}`, [orgId, from, bound]);
  const ids = [...new Set(events.map((e) => e.item_id))];
  const news = [...new Set(events.filter((e) => !(e.actor_kind === 'system' && OWN_WRITES.has(e.type))).map((e) => e.item_id))];
  // A plan that runs gives its work a go; one whose work all ended finishes, and one with a cadence hands on what is left (VAN-3211).
  try {
    await plansMoved(ctx, orgId, events);
    await finishPlans(ctx, orgId, events);
  } catch (err) {
    ctx.log.warn('plan.moved.failed', { error: err as Error });
  }
  // A plan that gained work has its waits and its order worked out before any of it starts (VAN-3211).
  await plansChanged(ctx, orgId, events);
  // A group with an item a fuse holds looks again on every pass: a builder that let go, a raised cap, or a new month may let it start (VAN-3200). They go in the order of the line, so the first in it takes the room that opened.
  const groups = await ctx.db.query<{ grp: string }>(
    `select ${groupOf('g')} as grp from items g
      where g.org_id = $1 and g.go is not null
        and ((g.class in ${OPEN} and (g.go ? 'held' or g.go ->> 'move' = 'held' or g.go ->> 'plan' = any($2::text[])
              or exists (select 1 from item_links pl where pl.rel = 'part-of' and pl.target = g.id and pl.item_id = any($2::text[]))
              or exists (select 1 from item_links l where l.item_id = g.id and l.rel = 'waits-on' and l.target = any($2::text[]))))
             or g.id = any($2::text[]))
      group by 1 order by max(g.go ->> 'at') desc`,
    [orgId, news],
  );
  for (const g of groups) {
    try {
      await carry(ctx, orgId, g.grp, events, ids);
    } catch (err) {
      ctx.log.warn('go.carry.failed', { group: g.grp, error: err as Error });
    }
  }
  try {
    await mendMovers(ctx, orgId, ids);
  } catch (err) {
    ctx.log.warn('mover.mend.failed', { error: err as Error });
  }
  // A builder's chat leaves its person's list once its item closed, asks, or waits (sprout/put-away.ts).
  try {
    await putAway(ctx, orgId, { items: news });
  } catch (err) {
    ctx.log.warn('sprout.put-away.failed', { error: err as Error });
  }
  const last = events.at(-1)?.position;
  if (last) await ctx.db.query('insert into go_cursors (org_id, position) values ($1, $2) on conflict (org_id) do update set position = greatest(go_cursors.position, excluded.position)', [orgId, last]);
  if (events.length === PASS_BATCH) await enqueue(ctx.db, { orgId, kind: 'go-pass', payload: {}, dedupeKey: passKey(orgId) });
  return { read: events.length, groups: groups.length };
}

/** SQL: an event that told (aliased `e`) told the person `$2`: a plan can carry the work of several. */
const TOLD_TO = "coalesce(e.data ->> 'by', $2) = $2";

/** What the last wake of the work told its person waits on them: each thing by its id, and by its words. Every item of the work is read, a closed one too: the wake is kept on the item that was first then. */
async function saidOf(db: Db, orgId: string, by: string, grp: string, plan: string | undefined): Promise<Set<string>> {
  const row = await maybe<{ waits: string[] | null; ids: string[] | null }>(
    db,
    `select e.data -> 'parts' -> 'waits' as waits, e.data -> 'parts' -> 'ids' as ids from item_events e
      where e.type = 'told' and e.data ? 'parts' and not (e.data ? 'quiet')
        and ${TOLD_TO}
        and (e.item_id = $4 or e.item_id in (select g.id from items g where g.org_id = $1 and g.go is not null and ${groupOf('g')} = $3))
      order by e.position desc limit 1`,
    [orgId, by, grp, plan ?? null],
  );
  return new Set([...(row?.waits ?? []), ...(row?.ids ?? [])]);
}

/** What shipped since the conversation that started the work was last woken, which the passes between only showed. */
async function shippedSince(db: Db, orgId: string, by: string, grp: string, plan: string | undefined): Promise<string[]> {
  const rows = await db.query<{ shipped: string[] }>(
    `with told as (
       select e.position, e.data from item_events e
        where e.type = 'told' and e.data ? 'parts' and ${TOLD_TO}
          and (e.item_id = $4 or e.item_id in (select g.id from items g where g.org_id = $1 and g.go is not null and ${groupOf('g')} = $3)))
     select t.data -> 'parts' -> 'shipped' as shipped from told t
      where t.data ? 'quiet' and t.position > coalesce((select max(w.position) from told w where not (w.data ? 'quiet')), 0)
      order by t.position`,
    [orgId, by, grp, plan ?? null],
  );
  return rows.flatMap((r) => r.shipped ?? []);
}

interface Member {
  readonly id: string;
  readonly key: string;
  readonly title: string;
  readonly class: string;
  readonly go: Go;
  readonly scope: string | null;
}

/** Works one group out again and acts on it. `touched` are the items the pass's events name: an item of the group that closed in them is read with it. */
async function carry(ctx: AppContext, orgId: string, grp: string, all: readonly PassEvent[], touched: readonly string[], ranOut?: ReadonlySet<string>): Promise<void> {
  const members = await ctx.db.query<Member>(
    `select g.id, g.key, g.title, g.class, g.go, coalesce(g.scope, (select w.scope from workspaces w where w.id = g.workspace_id)) as scope
       from items g where g.org_id = $1 and g.go is not null and ${groupOf('g')} = $2 and (g.class in ${OPEN} or g.id = any($3::text[]))
      order by g.plan_rank collate "C" nulls last, g.key`,
    [orgId, grp, [...touched]],
  );
  const lead = members.find((m) => !closed(m)) ?? members[0];
  if (!lead) return;
  const go = lead.go;
  const plan = go.plan ? await stateById(ctx.db, go.plan) : undefined;
  const running = plan?.class === 'in-progress';
  const within = plan ? `${plan.key} (${plan.title})` : undefined;
  const ids = members.map((m) => m.id);
  const fell = await failedStarts(ctx.db, ids);
  const owner = await personPrincipal(ctx.db, go.by);
  const seat = seatOf(go);
  const machine = owner && members.some((m) => seatOf(m.go) === MACHINE) ? await machineOf(ctx, orgId, go.from, owner) : undefined;
  const goals = await goalsOf(ctx, ctx.db, ids, go.by, fell, machine !== undefined);
  // A walk-in's items are its session's to work, never the check's to start; once nobody holds any, its session left it, and it no longer counts against the walk-in limit.
  if (go.walkIn) return endWalkIn(ctx, orgId, goals);
  const near = new Set(goals.flatMap((g) => [g.id, ...g.parts.map((x) => x.id)]));
  const { goals: holds, yes } = await fused(ctx, orgId, go.by, goals, await reviewHolds(ctx.db, plan));
  const c = workOut({ ...(running && within ? { carries: within } : {}), ...(within ? { within } : {}) }, holds, all.filter((e) => near.has(e.item_id)), ranOut, machine, await saidOf(ctx.db, orgId, go.by, grp, plan?.id));
  const as: Principal | undefined = owner ? { ...owner, surface: 'mcp', agent: GO_AGENT, session: hubSession(GO_AGENT.id, grp) } : undefined;
  // A start acts as the person who gave the go: it gives the item to their own agents and starts its conversation on the template it runs on, or on their machine; with no machine to start on, the conversation that started it opens the worker.
  const failed: string[] = [];
  const lines: NewsLine[] = [...c.lines];
  const waiting = [...c.ids];
  const broke: Record<string, string> = Object.fromEntries(fell);
  for (const g of [...c.start, ...c.restart]) {
    if (!as || !owner) break;
    try {
      await put(ctx, as, { item: g.key, delegate: true }, undefined);
      const on = seatOf(g.go);
      const it = { ...(g.go.builder ? { builder: g.go.builder } : {}), checked: true as const };
      if (on !== MACHINE) await startOnItem(ctx, owner, g.key, { template: on, ...it });
      else if (machine) await startOnItem(ctx, owner, g.key, { host: machine, ...it });
    } catch (err) {
      broke[g.id] = whyOf((err as Error).message);
      const line = failedLine(g, broke[g.id]!);
      c.log.push(line);
      failed.push(line);
      lines.push({ what: 'stopped', key: g.key, title: g.title, says: couldNotStart(broke[g.id]!) });
      waiting.push(brokeId(g, broke[g.id]!));
      ctx.log.warn('go.start.failed', { item: g.key, error: err as Error });
    }
  }
  const speaks = c.speaks || failed.length > 0;
  // News with nothing to do or to answer is shown, and starts no turn.
  const shows = !speaks && c.lines.length > 0;
  const begun = [...c.start, ...c.restart].filter((g) => !broke[g.id]);
  const told = failed.length ? { ...c.parts, waits: [...c.parts.waits, ...failed] } : c.parts;
  // Work that closes says what its program holds next, so the turn it wakes answers from the hub, never from its own items.
  const said = c.done && speaks && owner && lead.scope ? { ...told, next: [...told.next, ...aheadLines(await programAhead(ctx, owner, lead.scope))] } : told;
  const carrier = plan ?? goals.find((g) => !closed(g)) ?? goals[0]!;
  const starter: Starter = { orgId, by: go.by, ...(go.from ? { from: go.from } : {}), seat, scope: lead.scope, builder: !!go.handed, about: within ?? `${named(lead)}${members.length > 1 ? ` and the rest you started with it` : ''}`, carrier: { id: carrier.id, key: carrier.key } };
  const news = await itemTransaction(ctx.db, async (tx): Promise<GoNews | undefined> => {
    let acted = false;
    // Two passes at once (the net beside a pass over new events) find the same item to start. Whichever writes first tells of it: the other finds its mark here, says nothing of that item, and keeps nothing it worked out from before that start.
    const raced = await markedSince(tx, goals.filter((g) => !closed(g)));
    const mine = begun.filter((g) => !raced.has(g.id));
    const stale = new Set([...raced].flatMap((id) => c.about.get(id) ?? []));
    const log = c.log.filter((l) => !stale.has(l));
    for (const g of goals) {
      if (closed(g) || (raced.has(g.id) && !broke[g.id])) continue;
      const move: GoMove | null = broke[g.id] && !begun.includes(g) ? 'person' : (c.moves.get(g.id) ?? null);
      if (await keepGo(tx, orgId, g.id, { move, tries: c.tries.get(g.id) ?? null, held: c.held.get(g.id) ?? null }, HUB)) acted = true;
    }
    // Whoever may start builders in an item's space is asked for the yes its start waits on, once for all the work that waits on them.
    await syncGates(tx, go.by, goals, new Set([...c.held].flatMap(([id, limit]) => (limit === 'right' ? [id] : []))), yes, plan ? { name: named(plan), workspaceId: plan.workspaceId } : undefined);
    // An item that stopped is asked about here, and its line names the question, so the card shows under it and no later pass tells of it again.
    const asked = new Map<string, string>();
    for (const g of c.ask) {
      const q = await askStopped(tx, orgId, go.by, within, g, c.tries.get(g.id) ?? TRIES, seatOf(g.go) !== MACHINE || machine !== undefined);
      if (q) asked.set(g.key, q);
    }
    const parts: GoNews = { ...said, lines: lines.map((l) => (l.what === 'stopped' && asked.has(l.key) ? { ...l, question: asked.get(l.key)! } : l)), ids: [...waiting, ...asked.values()] };
    // A pass logs what it did: a line for each act, and none when it only found the work as it was. The first pass on work logs where it stands.
    acted ||= speaks || shows || mine.length + c.nudge.length > 0;
    acted ||= !(await maybe(tx, `select 1 as one from item_events e where e.item_id = any($1::text[]) and e.type = 'told' and e.data ? 'parts' and ${TOLD_TO} limit 1`, [[...ids, ...(plan ? [plan.id] : [])], go.by]));
    const says = log.length > 0 && acted;
    const missed = says && speaks ? await shippedSince(tx, orgId, go.by, grp, plan?.id) : [];
    // Each start, and each start that failed, is marked on its own item, where the next pass reads it. The item that carries the pass's own line has its mark on that line, so its history says a start once.
    const markOf = (g: Goal): Partial<Extract<EventData, { type: 'told' }>> => ({ ...(mine.includes(g) ? { started: [g.id] } : {}), ...(broke[g.id] ? { failed: { [g.id]: broke[g.id]! } } : {}) });
    for (const g of goals) {
      const why = broke[g.id];
      if ((!mine.includes(g) && !why) || (says && g.id === carrier.id)) continue;
      await tell(tx, orgId, g.id, { type: 'told', news: (c.about.get(g.id) ?? [why ? failedLine(g, why) : `${named(g)} starts.`]).join(' '), quiet: true, ...markOf(g) });
    }
    const carries = goals.find((g) => g.id === carrier.id);
    if (says) await tell(tx, orgId, carrier.id, { type: 'told', news: log.join(' '), parts, ...(carries ? markOf(carries) : {}), ...(plan ? { by: go.by } : {}), ...(speaks ? {} : { quiet: true as const }) });
    if (log.length && speaks) await wakeSession(ctx, tx, starter, { ...parts, shipped: [...missed, ...parts.shipped] });
    for (const n of c.nudge) await nudge(tx, orgId, n.goal, n.position);
    for (const l of c.look) await enqueue(tx, { orgId, kind: 'go-pass', payload: { look: l.goal.id }, runAt: new Date(Date.now() + NUDGE_MINUTES * 60_000), dedupeKey: `go-look:${l.goal.id}:${l.position}` });
    return log.length ? parts : undefined;
  });
  for (const g of c.drop) if (owner) await letGo(ctx, owner, g, !!plan);
  // A running plan that stopped moving gets a look from its space's planner (VAN-3211), once for this standstill; work someone else started in it may still move.
  if (plan && running && c.stalled && !(await movesIn(ctx.db, plan.id, grp))) await queuePlanLook(ctx.db, orgId, { plan: plan.id, look: 'stalled', shape: standstill(c.stalled) });
  if (news && speaks) await wakeHub(ctx, starter, news);
  else if (news && shows) await showHub(ctx, starter, news);
  ctx.log.info('go.carried', { group: grp, failed: failed.length, started: c.start.map((g) => g.key), restarted: c.restart.map((g) => g.key), nudged: c.nudge.map((n) => n.goal.key), log: c.log.length, speaks, shows, done: c.done });
}

/** The items another pass marked started since this one read them, each read under its row's lock. */
async function markedSince(tx: Db, goals: readonly Goal[]): Promise<Set<string>> {
  if (!goals.length) return new Set();
  await tx.query('select id from item_rows where id = any($1::text[]) order by id for update', [goals.map((g) => g.id)]);
  const rows = await tx.query<{ id: string }>(
    `select g.id from unnest($1::text[], $2::bigint[]) as g(id, mark) join item_rows i on i.id = g.id
      where exists (select 1 from item_events t where t.item_id = g.id and t.type = 'told' and t.data -> 'started' ? g.id and t.position > greatest(coalesce(g.mark, 0), (i.go ->> 'position')::bigint))`,
    [goals.map((g) => g.id), goals.map((g) => g.mark)],
  );
  return new Set(rows.map((r) => r.id));
}

/** Appends what the check says on an item, as the hub. */
async function tell(tx: Db, orgId: string, itemId: string, data: Extract<Parameters<typeof append>[1]['data'], { type: 'told' }>): Promise<void> {
  const s = await stateById(tx, itemId, true);
  const kind = s && (await kindById(tx, s.kindId));
  if (!s || !kind) return;
  const members = await membersOf(tx, orgId, kind.definition);
  await append(tx, { orgId, itemId: s.id, before: s, data, actor: HUB, key: undefined, answer: `${s.key}: ${data.quiet ? 'carried' : 'told the conversation that started it what moved'}`, named: (x) => namedBy(kind.definition, x, members) });
}

/** A walk-in whose session left its open work, holding none of it, ends: each item's go is taken back, and a session that takes it again walks in anew (VAN-3172). */
async function endWalkIn(ctx: AppContext, orgId: string, goals: readonly Goal[]): Promise<void> {
  const open = goals.filter((g) => !closed(g));
  if (!open.length || open.some((g) => g.held)) return;
  await itemTransaction(ctx.db, async (tx) => {
    for (const g of open) await takeGo(tx, orgId, g.id, 'Its session left it open, so the walk-in ended; a session that takes it again walks in anew.', HUB);
  });
}

/** Whether a running plan holds open work of another group that a run, a machine, or a limit has now. */
async function movesIn(db: Db, planId: string, grp: string): Promise<boolean> {
  return !!(await maybe(db, `select 1 as one from items g where g.go ->> 'plan' = $1 and ${GO_OPEN} and ${groupOf('g')} <> $2 and g.go ->> 'move' in ('run', 'machine', 'held') limit 1`, [planId, grp]));
}

/** The line on work held for a yes. */
const yesLine = (y: Yes | undefined): string => `It waits for a yes from ${y?.who ?? 'a Platform admin'}, who may start builders in ${y?.space ?? 'its space'}`;

/**
 * The items with what holds each. First the right: an item started by
 * someone who may not start builders in its space waits for a yes from
 * someone who may (VAN-2045), one that waits on other work too, so the
 * yes can come early. It is read again on every pass, so a right taken
 * back holds what no builder is on. Then the lock of an agent of the
 * hub's at work on it (lock.ts), which holds one that stopped as one that
 * never began, and an open answer to what its plan's check would change
 * (plan-held.ts), then a fuse (VAN-3200): each item that could start, in its
 * program's lineup, takes the room left under the builder limit, or the
 * line that holds it. The fuses are read only when an item could start.
 * `yes` says who is asked in each space.
 */
async function fused(ctx: AppContext, orgId: string, person: string, found: readonly Goal[], review: ReadonlySet<string>): Promise<{ readonly goals: readonly Goal[]; readonly yes: ReadonlyMap<string, Yes> }> {
  const due = found.filter((g) => !closed(g) && !g.paused && !started(g) && !g.broke);
  const reach = await startReach(ctx.db, person, due.map((g) => g.id));
  const barred = new Set(due.filter((g) => reach.get(g.id) !== 'starts').map((g) => g.id));
  const yes = await whoStarts(ctx.db, found.filter((g) => barred.has(g.id)).map((g) => g.space));
  const all = barred.size ? found.map((g) => (barred.has(g.id) ? { ...g, fused: yesLine(yes.get(g.space)), limit: 'right' as const } : g)) : found;
  const locks = await locksOf(ctx.db, orgId, all.filter((g) => !closed(g) && !g.busy && !g.fused).map((g) => g.id));
  const goals = all.map((g): Goal => {
    if (locks.has(g.id)) return { ...g, fused: 'It is locked while an agent of the hub works on it, and starts when that ends (VAN-3211)', limit: 'lock' };
    return !g.fused && !closed(g) && !started(g) && review.has(g.key) ? { ...g, fused: "It waits for an answer to what its plan's check would change", limit: 'review' } : g;
  });
  const could = inOneOrder(goals.filter((g) => !closed(g) && !g.paused && !g.fused && !started(g) && !g.asked && !g.broke && !g.waits && !onProof(g)), (g) => g.place);
  if (!could.length) return { goals, yes };
  const fuses = await fusesFor(ctx, orgId, person);
  const why = new Map(could.map((g) => [g.id, fuses.hold(g)] as const));
  return { goals: goals.map((g) => (why.get(g.id) ? { ...g, fused: why.get(g.id)!.line, limit: why.get(g.id)!.limit } : g)), yes };
}

/** The group an item is carried in, while it has a go. */
async function groupOfItem(db: Db, itemId: string): Promise<string | undefined> {
  return (await maybe<{ grp: string }>(db, `select ${groupOf('g')} as grp from items g where g.id = $1 and g.go is not null`, [itemId]))?.grp;
}

/** A run let go of an item a while ago: its work is worked out again, and starts it unless someone took it up. */
export async function lookAgain(ctx: AppContext, orgId: string, itemId: string): Promise<void> {
  const grp = await groupOfItem(ctx.db, itemId);
  if (grp) await carry(ctx, orgId, grp, [], []);
}

/** A nudge ran out: the work is worked out again, and its item is stopped unless something holds it again. */
export async function nudgeRanOut(ctx: AppContext, orgId: string, itemId: string): Promise<void> {
  const grp = await groupOfItem(ctx.db, itemId);
  if (grp) await carry(ctx, orgId, grp, [], [], new Set([itemId]));
}

/** The conversation a start opened failed: the work its item is in is worked out again, and says so. */
export async function startFailed(ctx: AppContext, orgId: string, conversationId: string): Promise<void> {
  const row = await maybe<{ item_id: string | null }>(ctx.db, 'select item_id from sprout_conversations where id = $1 and org_id = $2', [conversationId, orgId]);
  if (row?.item_id) await lookAgain(ctx, orgId, row.item_id);
}

/**
 * The net under the check: every group of open started work in the
 * organization is worked out again. It starts what a start nothing took up
 * left behind, which no event tells of. The orders from before the go
 * become gos first (go-move.ts), and the horizon labels from before plans
 * worked it out move into plans (horizon-move.ts).
 */
export async function goNet(ctx: AppContext, orgId: string): Promise<void> {
  await moveOrders(ctx, orgId);
  await moveHorizons(ctx, orgId);
  await putAway(ctx, orgId).catch((err: unknown) => ctx.log.warn('sprout.put-away.failed', { error: err as Error }));
  const rows = await ctx.db.query<{ grp: string }>(`select ${groupOf('g')} as grp from items g where g.org_id = $1 and ${GO_OPEN} group by 1 order by max(g.go ->> 'at') desc`, [orgId]);
  for (const r of rows) {
    try {
      await carry(ctx, orgId, r.grp, [], []);
    } catch (err) {
      ctx.log.warn('go.carry.failed', { group: r.grp, error: err as Error });
    }
  }
}

/** The organizations with open started work, an open order from before the go, a horizon label from before plans worked it out, or a builder's chat its host keeps in view. */
export async function goOrgs(db: Db): Promise<string[]> {
  return (
    await db.query<{ org_id: string }>(
      `select distinct g.org_id from items g where ${GO_OPEN}
       union select distinct o.org_id from items o join item_kinds k on k.id = o.kind_id where k.root = 'order' and o.class in ${OPEN}
       union select distinct h.org_id from item_rows h where h.labels ? 'horizon'
       union select distinct c.org_id from sprout_hosted v join sprout_conversations c on c.id = v.conversation_id where v.in_view`,
    )
  ).map((r) => r.org_id);
}
