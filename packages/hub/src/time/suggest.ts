/**
 * Suggested time (VAN-3095). While a person holds an item in an active
 * state, the hours are kept as a suggestion: nothing counts until the
 * person confirms or changes it. A day's suggestion shares what is left of
 * its expected hours among the items held active that day, by how long
 * each was, and never an item already logged that day. Only a person's
 * own holds count: an agent's claim, even for its person, suggests nothing.
 */
import type { Db } from '../db/db.ts';
import { dayOf, instantOf } from '../day.ts';
import { eventOf, keyed } from '../models/event-keys.ts';

/** A suggestion for one item on one day, with how long it was held active. */
export interface Suggestion {
  readonly day: string;
  readonly item: string;
  readonly title: string;
  readonly hours: number;
  /** Minutes held active that day. */
  readonly minutes: number;
}

/** The most items one week's suggestion reads. */
const ITEMS_MAX = 200;
const DAY_MS = 86_400_000;

interface Row {
  readonly item_id: string;
  readonly key: string;
  readonly title: string;
  readonly type: 'created' | 'moved' | 'restated' | 'mirrored' | 'held' | 'claimed' | 'renewed' | 'released';
  readonly at: Date;
  readonly agent_id: string | null;
  readonly data: { readonly class?: string; readonly userId?: string; readonly until?: string; readonly agentId?: string | null };
  readonly claim_user: string | null;
  readonly claim_until: Date | null;
}

/**
 * The spans an item was held active by the person, from its log in order.
 * A claim's end moves without an event (VAN-3121): its release carries the
 * end it had, and `live` is the end in the item's row of a claim still held.
 */
export function activeSpans(rows: readonly Pick<Row, 'type' | 'at' | 'agent_id' | 'data'>[], userId: string, end: number, live: number | null = null): [number, number][] {
  let active = false;
  let holding = false;
  let until: number | null = null;
  let start: number | null = null;
  const out: [number, number][] = [];
  const settle = (t: number): void => {
    const on = active && holding;
    if (on && start === null) start = t;
    if (!on && start !== null) {
      out.push([start, t]);
      start = null;
    }
  };
  for (const r of rows) {
    const t = new Date(r.at).getTime();
    const d = r.data;
    if (r.type === 'released' && d.userId === userId && holding && until !== null && d.until) until = Math.max(until, Date.parse(d.until));
    // A claim that ran out before this event let go of the item when it ran out.
    if (holding && until !== null && until < t) {
      holding = false;
      settle(until);
    }
    if ((r.type === 'created' || r.type === 'moved' || r.type === 'restated' || r.type === 'mirrored') && d.class) active = d.class === 'in-progress';
    else if ((r.type === 'held' || r.type === 'claimed') && d.userId === userId) {
      const mine = !r.agent_id && !d.agentId;
      if (mine) {
        holding = true;
        until = r.type === 'claimed' && d.until ? Date.parse(d.until) : null;
      }
    } else if (r.type === 'renewed' && holding && until !== null && d.until) until = Date.parse(d.until);
    else if (r.type === 'released' && d.userId === userId) holding = false;
    settle(t);
  }
  if (holding && until !== null && live !== null) until = Math.max(until, live);
  if (holding && until !== null && until < end) {
    holding = false;
    settle(until);
  }
  // Still held active at the end: the span runs to the end.
  if (start !== null && start < end) out.push([start, end]);
  return out;
}

/** The first instant of each day in [from, to), in the estate's time zone. */
const starts = (days: readonly string[]): number[] => days.map((d) => instantOf(Date.parse(`${d}T00:00:00Z`)).getTime());

/**
 * The suggestions for a person's days, given the hours each day expects
 * and what is logged already, by day and by item. Days after today have
 * none.
 */
export async function suggestions(db: Db, orgId: string, userId: string, days: readonly string[], expected: readonly number[], logged: ReadonlyMap<string, { total: number; items: ReadonlySet<string> }>, now = Date.now()): Promise<Suggestion[]> {
  if (!days.length) return [];
  const bounds = starts([...days, new Date(Date.parse(`${days[days.length - 1]}T00:00:00Z`) + DAY_MS).toISOString().slice(0, 10)]);
  const from = bounds[0]!;
  const to = Math.min(bounds[bounds.length - 1]!, now);
  if (to <= from) return [];
  const rows = await db.query<Row>(
    `with mine as (
       select e.item_id, max(e.position) filter (where e.at < $3) as before_pos, bool_or(e.at >= $3 and e.type in ('held', 'claimed')) as in_range
         from ${keyed('$1', "'holder:' || $2::text")} k ${eventOf('k', 'e')} where k.at < $4 group by e.item_id),
     held as (
       select m.item_id from mine m left join item_events b on b.position = m.before_pos
        where m.in_range or (b.type in ('held', 'claimed') and b.agent_id is null and b.data ->> 'agentId' is null) limit ${ITEMS_MAX})
     select e.item_id, i.key, i.title, e.type, e.at, e.agent_id, e.data, i.claim_user, i.claim_until from item_events e join items i on i.id = e.item_id
      where e.item_id in (select item_id from held) and e.at < $4 and e.type in ('created', 'moved', 'restated', 'mirrored', 'held', 'claimed', 'renewed', 'released')
      order by e.item_id, e.position`,
    [orgId, userId, new Date(from), new Date(to)],
  );

  const byItem = new Map<string, Row[]>();
  for (const r of rows) byItem.set(r.item_id, [...(byItem.get(r.item_id) ?? []), r]);
  // Minutes held active each day, by item.
  const minutes = days.map(() => new Map<string, { key: string; title: string; ms: number }>());
  for (const list of byItem.values()) {
    for (const [a, b] of activeSpans(list, userId, to, list[0]!.claim_user === userId && list[0]!.claim_until ? new Date(list[0]!.claim_until).getTime() : null)) {
      for (let i = 0; i < days.length; i++) {
        const ms = Math.min(b, bounds[i + 1]!) - Math.max(a, bounds[i]!);
        if (ms <= 0) continue;
        const m = minutes[i]!;
        const was = m.get(list[0]!.key);
        m.set(list[0]!.key, { key: list[0]!.key, title: list[0]!.title, ms: (was?.ms ?? 0) + ms });
      }
    }
  }
  const today = dayOf(now);
  const out: Suggestion[] = [];
  for (const [i, day] of days.entries()) {
    if (day > today) continue;
    const done = logged.get(day);
    const left = Math.max(0, (expected[i] ?? 0) - (done?.total ?? 0));
    const open = [...minutes[i]!.values()].filter((x) => !done?.items.has(x.key) && x.ms >= 60_000);
    const sum = open.reduce((s, x) => s + x.ms, 0);
    if (!left || !sum) continue;
    for (const x of open.sort((p, q) => q.ms - p.ms || p.key.localeCompare(q.key))) {
      const hours = Math.round(((left * x.ms) / sum) * 4) / 4;
      if (hours > 0) out.push({ day, item: x.key, title: x.title, hours, minutes: Math.round(x.ms / 60_000) });
    }
  }
  return out;
}
