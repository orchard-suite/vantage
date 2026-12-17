/**
 * When agents worked an order's items: each run's claim on an item or a
 * part of one, from its claim to its release, for the graph that heads the
 * order's page. A claim still held runs to now. Read from the item events
 * alone, so the graph says what the history says.
 */
import type { Db } from '../db/db.ts';

/** One run on one item or part: when it claimed the item and when it let go. */
export interface OrderSpan {
  readonly from: string;
  readonly to: string;
  /** It still holds the item. */
  readonly live: boolean;
}

/** An item reaching the state it stands in, for a mark on the graph. */
export interface OrderMark {
  readonly at: string;
  /** The item's place in the order, from 1. */
  readonly n: number;
  /** The state it moved to: its id as read, its words once the page names it. */
  readonly to: string;
}

const CLOSES = new Set(['released', 'run-ended']);

/** Each run's span on the items and their parts, oldest first. */
export async function spansOf(db: Db, goals: readonly string[], now: string): Promise<OrderSpan[]> {
  if (!goals.length) return [];
  const rows = await db.query<{ item_id: string; type: string; at: Date }>(
    `select e.item_id, e.type, e.at from item_events e
      where (e.item_id = any($1) or e.item_id in (select l.item_id from item_links l where l.rel = 'part-of' and l.target = any($1)))
        and e.type in ('claimed', 'released', 'run-ended')
      order by e.item_id, e.position`,
    [goals],
  );
  const open = new Map<string, string>();
  const out: OrderSpan[] = [];
  for (const r of rows) {
    const at = r.at.toISOString();
    if (r.type === 'claimed') {
      if (!open.has(r.item_id)) open.set(r.item_id, at);
    } else if (CLOSES.has(r.type)) {
      const from = open.get(r.item_id);
      if (from) out.push({ from, to: at, live: false });
      open.delete(r.item_id);
    }
  }
  for (const from of open.values()) out.push({ from, to: now, live: true });
  return out.sort((a, b) => a.from.localeCompare(b.from));
}

/** Each item's newest move, the state it stands in now. */
export async function marksOf(db: Db, goals: readonly string[]): Promise<OrderMark[]> {
  if (!goals.length) return [];
  const rows = await db.query<{ item_id: string; at: Date; to: string }>(
    `select distinct on (e.item_id) e.item_id, e.at, e.data ->> 'to' as to from item_events e
      where e.item_id = any($1) and e.type = 'moved' order by e.item_id, e.position desc`,
    [goals],
  );
  return rows.map((r) => ({ at: r.at.toISOString(), n: goals.indexOf(r.item_id) + 1, to: r.to })).sort((a, b) => a.at.localeCompare(b.at));
}

/** Agent time across the spans, in milliseconds: two runs at once count twice. */
export const workedMs = (spans: readonly OrderSpan[]): number => spans.reduce((t, s) => t + (Date.parse(s.to) - Date.parse(s.from)), 0);

/** How long since the last run let go, in milliseconds; none while one runs or none ever ran. */
export function quietMs(spans: readonly OrderSpan[], now: string): number | undefined {
  if (!spans.length || spans.some((s) => s.live)) return undefined;
  const last = spans.reduce((t, s) => (s.to > t ? s.to : t), '');
  return Date.parse(now) - Date.parse(last);
}
