/**
 * The watch list (VAN-3131): what shipped work must keep doing, watched
 * after its item closed, so no item waits days to be done. A watched
 * number is a friction point counted from what the hub reads by itself:
 * its own load ledger (a page, a tool, a job, a loop), or a fact a
 * connector reads, whatever system that is in. The worker keeps each one's
 * days here, and the finder that raises a point gone worse raises these.
 */
import type { AppContext } from '../context.ts';
import type { Db } from '../db/db.ts';
import { clockIn, timeZone } from '../day.ts';
import { quantile } from '../load/ledger.ts';
import { observedModel } from '../sources/repo.ts';
import { parseReads } from '../tracking/goal.ts';
import { factNumber } from '../tracking/measure.ts';
import { isWatched, pointsOf, type Counted, type Point, type PointValue, type Watched } from './points.ts';

/** How long a watch runs when it names no last day. */
export const WATCH_DAYS = 30;
/** Whole days of the ledger worked out again each pass, so a day's last hour is in it. */
const AGAIN_DAYS = 3;

interface LoadRow {
  readonly day: string;
  readonly calls: number;
  readonly errors: number;
  readonly peak: number;
  readonly buckets: readonly string[];
}

/** A number of the ledger on each day from `first` on; a day with no call has none. */
async function loadDays(db: Db, c: Extract<Counted, { from: 'load' }>, first: string): Promise<{ day: string; value: PointValue }[]> {
  const rows = await db.query<LoadRow>(
    `select to_char(day, 'YYYY-MM-DD') as day, sum(calls)::float8 as calls, sum(errors)::float8 as errors, max(peak) as peak,
            (select array_agg(s order by i) from (select b.i, sum(b.v) as s from load_days x, unnest(x.buckets) with ordinality b(v, i) where x.day = l.day and x.kind = $1 and x.name = $2 group by b.i) q) as buckets
       from load_days l where kind = $1 and name = $2 and day >= $3::date group by day order by day`,
    [c.of, c.name, first],
  );
  return rows.flatMap((r) => {
    if (!r.calls) return [];
    if (c.number === 'errors') return [{ day: r.day, value: { n: r.errors, of: r.calls } }];
    if (c.number === 'calls') return [{ day: r.day, value: { n: r.calls } }];
    const ms = quantile((r.buckets ?? []).map(Number), 0.99, r.peak);
    return ms === null ? [] : [{ day: r.day, value: { n: Math.round(ms) } }];
  });
}

/** A connector's fact as it stands now; none when its connector, entity, or number is gone. */
async function factNow(db: Db, orgId: string, c: Extract<Counted, { from: 'fact' }>): Promise<PointValue | undefined> {
  const r = parseReads(c.reads);
  const [source] = await db.query<{ id: string }>('select s.id from sources s join workspaces w on w.id = s.workspace_id where w.org_id = $1 and w.slug = $2 and s.slug = $3', [orgId, c.space, r.connector]);
  if (!source) return undefined;
  const n = factNumber((await observedModel(db, source.id)).model.entities[r.entity]?.facts[r.fact]);
  return n === undefined ? undefined : { n };
}

/** The number as the hub reads it for each day it can, the newest last. */
export async function readNow(db: Db, orgId: string, counted: Watched, now = new Date()): Promise<{ day: string; value: PointValue }[]> {
  if (counted.from === 'load') return loadDays(db, counted, new Date(now.getTime() - AGAIN_DAYS * 86_400_000).toISOString().slice(0, 10));
  const value = await factNow(db, orgId, counted);
  return value ? [{ day: clockIn(timeZone(), now).day, value }] : [];
}

/** Whether a point is still watched on a day. */
export const watchedOn = (p: Pick<Point, 'until'>, day: string): boolean => p.until === null || day <= p.until;

/** Keeps a watched number's days, over what the same days said before. */
export async function keepDays(db: Db, orgId: string, slug: string, days: readonly { readonly day: string; readonly value: PointValue }[]): Promise<number> {
  for (const d of days) {
    await db.query(
      'insert into watch_days (org_id, slug, day, n, of) values ($1, $2, $3, $4, $5) on conflict (org_id, slug, day) do update set n = excluded.n, of = excluded.of, at = now() where (watch_days.n, watch_days.of) is distinct from (excluded.n, excluded.of)',
      [orgId, slug, d.day, d.value.n, d.value.of ?? null],
    );
  }
  return days.length;
}

/** Keeps today's number, and the last days', of every number still watched; answers how many days it kept. */
export async function keepWatched(ctx: Pick<AppContext, 'db' | 'log'>, now = new Date()): Promise<number> {
  const today = clockIn(timeZone(), now).day;
  const orgs = await ctx.db.query<{ org_id: string }>("select distinct org_id from friction_points where counted ->> 'from' in ('load', 'fact') and (watch_until is null or watch_until >= $1::date)", [today]);
  let kept = 0;
  for (const { org_id } of orgs) {
    for (const p of await pointsOf(ctx.db, org_id)) {
      if (!isWatched(p.counted) || !watchedOn(p, today)) continue;
      try {
        kept += await keepDays(ctx.db, org_id, p.slug, await readNow(ctx.db, org_id, p.counted, now));
      } catch (err) {
        // One number that cannot be read leaves its day missing, and the rest are kept.
        ctx.log.warn('friction.watch.failed', { orgId: org_id, point: p.slug, error: err as Error });
      }
    }
  }
  return kept;
}
