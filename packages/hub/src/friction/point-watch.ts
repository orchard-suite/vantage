/**
 * What the hub watches of its friction points (VAN-3196): each point's
 * start, kept on the first day that counts it when it was named with
 * none, and each point the hub's last three whole days hold worse than
 * its start, which the friction-worse finder raises as one card for the
 * steward of the point's scope. Both read the hub's days summed, in the
 * hub's time zone. A number of the watch list (watched.ts) is held to its
 * target when it has one, day by day, and names the day it turned and the
 * release the hub ran then.
 */
import type { Db } from '../db/db.ts';
import { clockIn, timeZone } from '../day.ts';
import { hubDaysOf } from './hub.ts';
import { KEPT_DAYS } from './days.ts';
import { isWatched, isWorse, numberOf, overDays, pointOn, pointsOf, targetWords, valueWords, worse, type Point, type PointValue } from './points.ts';
import { releasesOf } from './read.ts';
import { watchedOn } from './watched.ts';

/** The whole days a point is held to its start over. */
export const WORSE_DAYS = 3;

const dayBefore = (day: string, n: number): string => new Date(Date.parse(`${day}T12:00:00Z`) - n * 86_400_000).toISOString().slice(0, 10);

/** Keeps each point's start that has none: its number on the first day from the day it was named that counts it. */
export async function fillStarts(db: Db, now = new Date()): Promise<number> {
  const orgs = await db.query<{ org_id: string }>('select distinct org_id from friction_points where start_n is null');
  const today = clockIn(timeZone(), now).day;
  let n = 0;
  for (const { org_id } of orgs) {
    const open = (await pointsOf(db, org_id)).filter((p) => !p.start.value && p.start.day <= today);
    if (!open.length) continue;
    const first = open.map((p) => p.start.day).reduce((a, b) => (a < b ? a : b));
    const { days } = await hubDaysOf(db, org_id, null, first < dayBefore(today, KEPT_DAYS) ? dayBefore(today, KEPT_DAYS) : first, today);
    for (const p of open) {
      const d = days.find((x) => x.day >= p.start.day && pointOn(p, x));
      const v = d ? pointOn(p, d) : null;
      if (!d || !v) continue;
      await db.query('update friction_points set start_day = $3, start_n = $4, start_of = $5, updated_at = now() where org_id = $1 and slug = $2 and start_n is null', [org_id, p.slug, d.day, v.n, v.of ?? null]);
      n++;
    }
  }
  return n;
}

/** A point the hub holds worse than its start. */
export interface PointWorse {
  readonly slug: string;
  readonly costs: string;
  readonly scope: string | null;
  readonly start: string;
  readonly startDay: string;
  readonly now: string;
  readonly namedBy: string;
  readonly fixedBy: string | null;
  /** How far worse, in steps, so a dismissed card comes back only at a steeper climb. */
  readonly step: string;
  /** A watched number's own words: what it is held to, the first day it was past it, and the hub's release that day when the hub counts it. */
  readonly watch?: { readonly heldTo: string; readonly turned: string; readonly release: string | null };
}

const stepOf = (then: number, now: number): string => {
  const r = then ? Math.abs(now / then) : Infinity;
  return r >= 3 || !Number.isFinite(r) ? '3x or more' : r >= 2 ? '2x' : r >= 1.5 ? '1.5x' : 'a fifth';
};

/** Each point whose last whole days, after the day it was named, are worse than its start. */
export async function pointsWorse(db: Db, orgId: string, now = new Date()): Promise<PointWorse[]> {
  const all = await pointsOf(db, orgId);
  const watched = await watchedWorse(db, orgId, all, now);
  const points = all.filter((p): p is Point & { start: { value: NonNullable<Point['start']['value']> } } => !!p.start.value && !isWatched(p.counted));
  if (!points.length) return watched;
  const today = clockIn(timeZone(), now).day;
  const { days } = await hubDaysOf(db, orgId, null, dayBefore(today, WORSE_DAYS), today);
  const whole = days.filter((d) => d.day !== today);
  const worsePoints = points.flatMap((p) => {
    const after = whole.filter((d) => d.day > p.start.day);
    if (after.length < WORSE_DAYS) return [];
    const v = overDays(after.map((d) => pointOn(p, d)));
    if (!v || !worse(p.better, p.start.value, v)) return [];
    const then = p.start.value.of ? p.start.value.n / p.start.value.of : p.start.value.n;
    const nowN = v.of ? v.n / v.of : v.n;
    return [{ slug: p.slug, costs: p.costs, scope: p.scope, start: valueWords(p.start.value), startDay: p.start.day, now: valueWords(v), namedBy: p.namedBy, fixedBy: p.fixedBy, step: stepOf(then, nowN) }];
  });
  return [...worsePoints, ...watched];
}

/** Each watched number past what it is held to on each of its last whole days that counted it; one with fewer such days says nothing yet. */
async function watchedWorse(db: Db, orgId: string, points: readonly Point[], now: Date): Promise<PointWorse[]> {
  const zone = timeZone();
  const today = clockIn(zone, now).day;
  const held = points.filter((p) => isWatched(p.counted) && watchedOn(p, today));
  if (!held.length) return [];
  const rows = await db.query<{ slug: string; day: string; n: number; of: number | null }>(
    "select slug, to_char(day, 'YYYY-MM-DD') as day, n, of from watch_days where org_id = $1 and slug = any($2) and day < $3::date order by day desc",
    [orgId, held.map((p) => p.slug), today],
  );
  const out: PointWorse[] = [];
  for (const p of held) {
    // The start's own day is what the number is held to, never a day that breaks it. A number a week silent says nothing of now.
    const days = rows.filter((r) => r.slug === p.slug && (r.day > p.start.day || (p.target !== null && r.day === p.start.day))).map((r) => ({ day: r.day, value: (r.of === null ? { n: r.n } : { n: r.n, of: r.of }) as PointValue }));
    const firstGood = days.findIndex((d) => !isWorse(p, d.value));
    const bad = firstGood < 0 ? days : days.slice(0, firstGood);
    if (bad.length < WORSE_DAYS || bad[0]!.day < dayBefore(today, 7)) continue;
    const last = overDays(bad.slice(0, WORSE_DAYS).map((d) => d.value))!;
    const turned = bad.at(-1)!.day;
    const release = p.counted.from === 'load' ? ((await releasesOf(db, zone, dayBefore(turned, 30))).filter((r) => r.day <= turned).at(-1)?.version ?? null) : null;
    const heldTo = p.target !== null ? `held to ${targetWords(p)}` : `${valueWords(p.start.value)} on ${p.start.day}`;
    out.push({ slug: p.slug, costs: p.costs, scope: p.scope, start: valueWords(p.start.value), startDay: p.start.day, now: valueWords(last), namedBy: p.namedBy, fixedBy: p.fixedBy, step: stepOf(p.target ?? numberOf(p.start.value!), numberOf(last)), watch: { heldTo, turned, release } });
  }
  return out;
}
