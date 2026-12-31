/**
 * A sprint's review (VAN-3211): what it promised, what joined and left
 * while it ran, what shipped, what it carried to the next sprint, and where
 * its time went. Every figure is read from the history, never kept apart:
 * the plan's first start and its close are its own `moved` events, and the
 * work it held at any moment is the work whose last `planned` event before
 * that moment put it there, since every way into or out of a plan writes
 * one. Its time is one clock (plan-clock.ts) over the claims, the
 * questions, and the waits its work's own events tell.
 */
import type { Db } from '../db/db.ts';
import { clockOf, isItemId, laneOf, type Lane, type Span, type Stretch } from './plan-clock.ts';

export interface PlanReview {
  /** What it held when it started. */
  readonly promised: number;
  /** What joined while it ran, and what left before it closed. */
  readonly added: number;
  readonly removed: number;
  /** What it held at its close that had shipped. */
  readonly shipped: number;
  /** What it handed to the next sprint when it closed, and that sprint's name. */
  readonly moved: number;
  readonly next?: string;
  /** Its time from its start to its close, each moment one thing; none for one that never ran. */
  readonly clock?: Span & { readonly parts: readonly Stretch[] };
  /** It closed without ever running: it promised nothing, so what shipped is listed as shipped outside it, never its own. */
  readonly never?: true;
  /** Each piece of work it held while it ran, with how it ended: what moved on first, then what was taken out, dropped, left open, and shipped, the added first in each, then in the order each joined. */
  readonly work: readonly ReviewWork[];
}

export interface ReviewWork {
  readonly id: string;
  readonly outcome: 'shipped' | 'moved' | 'removed' | 'dropped' | 'open';
  /** It joined after the start. */
  readonly added?: true;
  /** Its own time while the sprint held it; none for one that never ran. */
  readonly lane?: Lane;
}

/** An event as these reads need it. */
export interface Ev {
  readonly item_id: string;
  readonly position: string;
  readonly type: string;
  readonly at: string;
  readonly data: Record<string, unknown>;
}

/** How the review lists its work: what moved on first, then what was taken out, then what is open, then what shipped. */
const RANK: Readonly<Record<ReviewWork['outcome'], number>> = { moved: 0, removed: 1, dropped: 2, open: 3, shipped: 4 };
export const pos = (e: Pick<Ev, 'position'>): bigint => BigInt(e.position);
const ms = (at: string): number => Date.parse(at);

/** When a plan started and closed, by its own moves; nothing for one that never ran, but its close. */
export async function planWindow(db: Db, planId: string): Promise<{ readonly start?: Ev; readonly close?: Ev }> {
  const moves = await db.query<Ev>(`select item_id, position::text, type, to_json(at) #>> '{}' as at, data from item_events where item_id = $1 and type = 'moved' order by position`, [planId]);
  const start = moves.find((m) => m.data['class'] === 'in-progress');
  const last = moves[moves.length - 1];
  return { ...(start ? { start } : {}), ...(last && (last.data['class'] === 'done' || last.data['class'] === 'parked') ? { close: last } : {}) };
}

/** The history, by item, of the work a plan could have held since it started: what it holds now, and what a plan move since its start touched, read by position (VAN-3122), from the month pieces since it started. A move out names the plan by key. */
export async function workHistory(db: Db, planId: string, start: Ev, types: readonly string[]): Promise<Map<string, Ev[]>> {
  const [plan] = await db.query<{ key: string; org_id: string }>('select key, org_id from items where id = $1', [planId]);
  if (!plan) return new Map();
  const ids = await db.query<{ id: string }>(
    `select id from items where plan_id = $1
     union select e.item_id from item_events e
      where e.position > $2 and e.at >= $5::timestamptz - interval '1 day' and e.org_id = $3 and e.type = 'planned'
        and (e.data -> 'plan' ->> 'id' = $1 or e.data ->> 'named' like $4 or e.data ->> 'was' like $4)`,
    [planId, start.position, plan.org_id, `${plan.key} (%`, start.at],
  );
  return eventsOf(db, ids.map((r) => r.id), types);
}

/** The events of these types of each item, in order. */
export async function eventsOf(db: Db, ids: readonly string[], types: readonly string[]): Promise<Map<string, Ev[]>> {
  const events = await db.query<Ev>(
    `select e.item_id, e.position::text, e.type, to_json(e.at) #>> '{}' as at, e.data from item_events e
      where e.item_id = any($1::text[]) and e.type = any($2::text[]) order by e.position`,
    [[...ids], [...types]],
  );
  const byItem = new Map<string, Ev[]>();
  for (const e of events) byItem.set(e.item_id, [...(byItem.get(e.item_id) ?? []), e]);
  return byItem;
}

/** The plan a `planned` event puts its item in. */
export const planIn = (e: Ev | undefined): string | undefined => (e?.data['plan'] as { id?: string } | null | undefined)?.id;

const closes = (e: Ev): boolean => e.data['class'] === 'done' || e.data['class'] === 'parked';

/** When the plan held an item, inside the plan's own time. */
function heldIn(planned: readonly Ev[], planId: string, whole: Span): Span[] {
  const out: Span[] = [];
  for (const [i, e] of planned.entries()) {
    const span = { from: Math.max(ms(e.at), whole.from), to: Math.min(planned[i + 1] ? ms(planned[i + 1]!.at) : whole.to, whole.to) };
    if (planIn(e) === planId && span.to > span.from) out.push(span);
  }
  return out;
}

/** The review of a plan that ran, or of one that closed without running; none for a draft. A plan still running is read up to now. */
export async function planReview(db: Db, planId: string): Promise<PlanReview | undefined> {
  const { start, close } = await planWindow(db, planId);
  if (!start) return close ? neverRan(db, planId, close) : undefined;
  const byItem = await workHistory(db, planId, start, ['created', 'planned', 'moved', 'claimed', 'released', 'ran', 'asked', 'answered', 'withdrawn', 'linked', 'unlinked']);
  const startAt = pos(start);
  const closeAt = close ? pos(close) : undefined;
  const from = ms(start.at);
  const to = close ? ms(close.at) : Date.now();
  let promised = 0;
  let added = 0;
  let removed = 0;
  let shipped = 0;
  let moved = 0;
  let next: string | undefined;
  const held = new Map([...byItem].map(([id, list]) => [id, heldIn(list.filter((e) => e.type === 'planned'), planId, { from, to })]));
  // Work of the sprint that waits its turn behind other work of it is the sprint's own order; only a wait on work outside it is time spent waiting on that.
  const waited = await eventsOf(db, [...new Set([...byItem.values()].flat().flatMap((e) => (e.type === 'linked' && e.data['rel'] === 'waits-on' && isItemId(e.data['target']) ? [e.data['target']] : [])))], ['moved']);
  const doneAt = (item: string, after: number): number | undefined => {
    if (held.get(item)?.length) return after;
    const before = (waited.get(item) ?? []).filter((e) => ms(e.at) <= after).at(-1);
    if (before && closes(before)) return after;
    const e = (waited.get(item) ?? []).find((x) => ms(x.at) > after && closes(x));
    return e && ms(e.at);
  };
  const work: (ReviewWork & { readonly at: bigint })[] = [];
  for (const [id, list] of byItem) {
    const planned = list.filter((e) => e.type === 'planned');
    const inAt = (at: bigint): boolean => {
      const before = planned.filter((e) => pos(e) < at).pop();
      return (before?.data['plan'] as { id?: string } | null | undefined)?.id === planId;
    };
    const during = planned.filter((e) => pos(e) > startAt && (closeAt === undefined || pos(e) < closeAt));
    const wasIn = inAt(startAt);
    const joined = !wasIn && during.some((e) => (e.data['plan'] as { id?: string } | null)?.id === planId);
    const atEnd = closeAt === undefined ? inAt(BigInt(Number.MAX_SAFE_INTEGER)) : inAt(closeAt);
    if (wasIn) promised++;
    if (joined) added++;
    if ((wasIn || joined) && !atEnd) removed++;
    if (!wasIn && !joined && !atEnd) continue;
    let outcome: ReviewWork['outcome'] = atEnd ? 'open' : 'removed';
    if (atEnd) {
      const last = list.filter((e) => (e.type === 'moved' || e.type === 'created') && (closeAt === undefined || pos(e) < closeAt)).pop();
      if (last?.data['class'] === 'parked') outcome = 'dropped';
      if (last?.data['class'] === 'done') {
        shipped++;
        outcome = 'shipped';
      }
      const carried = closeAt === undefined ? undefined : planned.find((e) => pos(e) > closeAt);
      const to2 = carried?.data['plan'] as { id?: string } | null | undefined;
      if (outcome === 'open' && carried && to2?.id && to2.id !== planId) {
        moved++;
        outcome = 'moved';
        next ??= String(carried.data['named'] ?? '').replace(/^\S+ \((.*)\)$/, '$1');
      }
    }
    const at = planned.find((e) => (e.data['plan'] as { id?: string } | null)?.id === planId);
    work.push({ id, outcome, ...(joined ? { added: true as const } : {}), lane: laneOf(list, held.get(id)!, to, doneAt), at: at ? pos(at) : 0n });
  }
  return {
    promised,
    added,
    removed,
    shipped,
    moved,
    ...(next ? { next } : {}),
    clock: { from, to, parts: clockOf(work.flatMap((w) => (w.lane ? [w.lane] : [])), { from, to }) },
    work: [...work].sort((x, y) => RANK[x.outcome] + (x.added ? 0 : 0.5) - (RANK[y.outcome] + (y.added ? 0 : 0.5)) || (x.at < y.at ? -1 : x.at > y.at ? 1 : 0)).map(({ at: _, ...w }) => w),
  };
}

/**
 * A plan that closed without running: the work it held when it closed, each item shipped outside it or left in
 * progress. What it holds now is what shipped; what was open left it at the close, read by position (VAN-3122).
 */
async function neverRan(db: Db, planId: string, close: Ev): Promise<PlanReview | undefined> {
  const [plan] = await db.query<{ key: string; org_id: string }>('select key, org_id from items where id = $1', [planId]);
  if (!plan) return undefined;
  const rows = await db.query<{ id: string; class: string }>(
    `select i.id, i.class from items i where i.plan_id = $1
     union select i.id, i.class from item_events e join items i on i.id = e.item_id
      where e.position > $2 and e.org_id = $3 and e.type = 'planned' and e.data -> 'plan' = 'null'::jsonb and e.data ->> 'named' like $4`,
    [planId, close.position, plan.org_id, `${plan.key} (%`],
  );
  const work = rows.filter((r) => r.class !== 'parked').map((r): ReviewWork => ({ id: r.id, outcome: r.class === 'done' ? 'shipped' : 'open' }));
  return { promised: 0, added: 0, removed: 0, shipped: work.filter((w) => w.outcome === 'shipped').length, moved: 0, never: true, work: work.sort((a, b) => RANK[a.outcome] - RANK[b.outcome]) };
}
