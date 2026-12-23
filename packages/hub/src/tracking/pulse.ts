/**
 * How fast a roadmap fills and empties (VAN-3186 point 5): the items
 * filed in each of the last four weeks, and how long the ones that
 * closed lately lived. A roadmap that fills faster than its person can
 * read it is a list of chores, and an item that closes the day it is
 * filed was never a roadmap item.
 */
import type { RoadmapPulse } from '@vantage/layout';
import type { Db } from '../db/db.ts';
import { once } from '../load/loader.ts';

/** The days the lifetime looks back over. */
const CLOSED_DAYS = 28;

interface PulseRow {
  readonly w3: string;
  readonly w2: string;
  readonly w1: string;
  readonly w0: string;
  readonly closed: string;
  readonly same_day: string;
  readonly life: number | null;
}

/** An item's life runs from when it was filed to when it reached the done state it is in. */
const LIVED = `i.class = 'done' and i.state_since >= now() - interval '${CLOSED_DAYS} days'`;

/** The pulse of the kinds a roadmap draws. */
export function pulseOf(db: Db, orgId: string, kindIds: readonly string[]): Promise<RoadmapPulse | undefined> {
  return once(`pulse\n${orgId}\n${[...kindIds].sort().join(',')}`, ['items', 'item_rows'], () => readPulse(db, orgId, kindIds));
}

async function readPulse(db: Db, orgId: string, kindIds: readonly string[]): Promise<RoadmapPulse | undefined> {
  if (!kindIds.length) return undefined;
  const week = (n: number): string => `count(*) filter (where i.created_at >= now() - interval '${(n + 1) * 7} days' and i.created_at < now() - interval '${n * 7} days')`;
  const r = (
    await db.query<PulseRow>(
      `select ${week(3)} as w3, ${week(2)} as w2, ${week(1)} as w1, ${week(0)} as w0,
              count(*) filter (where ${LIVED}) as closed,
              count(*) filter (where ${LIVED} and i.state_since - i.created_at < interval '1 day') as same_day,
              percentile_cont(0.5) within group (order by extract(epoch from i.state_since - i.created_at) / 86400.0) filter (where ${LIVED}) as life
         from items i where i.org_id = $1 and i.kind_id = any($2::text[])`,
      [orgId, [...kindIds]],
    )
  )[0];
  if (!r) return undefined;
  const closed = Number(r.closed);
  return { weeks: [Number(r.w3), Number(r.w2), Number(r.w1), Number(r.w0)] as const, closed, sameDay: Number(r.same_day), ...(closed && r.life !== null ? { lifeDays: Math.round(Number(r.life) * 10) / 10 } : {}) };
}

/** The pulse in one line of plain words, for the page and the text form alike. */
export function pulseWords(p: RoadmapPulse): string {
  const [a, b, c, now] = p.weeks;
  const filed = `Filed in the last 7 days: ${now}. The three weeks before: ${a}, ${b}, ${c}.`;
  if (!p.closed || p.lifeDays === undefined) return `${filed} None closed in ${CLOSED_DAYS} days.`;
  return `${filed} Of ${p.closed} closed in ${CLOSED_DAYS} days, half lived under ${p.lifeDays < 1 ? 'a day' : `${p.lifeDays} days`}, and ${p.sameDay} closed within a day of being filed.`;
}
