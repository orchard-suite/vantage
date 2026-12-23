/**
 * The worker's pass over the hub's copy of each person's day (VAN-3192).
 * It reads again, as the person, each day they asked for in the last half
 * hour once its copy is a minute old, and today for everyone who opened
 * Today in the last thirty days every ten minutes, so the first look of
 * a day answers from the copy, after a weekend or a holiday too. It reads the faces a day names that the copy lacks, and
 * once an hour drops the days past two weeks and the faces past them.
 * A worker takes each day it reads for two minutes, so workers side by
 * side never read the same day at once.
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { dayOf, dayStart } from '../day.ts';
import { HttpError } from '../http.ts';
import { FRESH_MS, KEEP_DAYS, LOOKING_MS, WARM_DAYS, WARM_MS, keepCopy, keepFaces, keptFaces } from './copy.ts';
import { photoIdsOf } from './activity.ts';
import { PHOTOS_AT_ONCE, readPhotos } from './photos.ts';
import { readLive, SOURCES, windowOf } from './read.ts';

/** The least time between two passes: the worker passes when a day is wanted, and when the next copy comes due (`copyDue`). */
export const COPY_MS = 1_000;
/** How many days one pass takes, and how many it reads at once. */
const PER_PASS = 60;
const AT_ONCE = 8;
const SWEEP_MS = 3_600_000;

let swept = 0;

/** The person, as the worker acts for them: their own tools, no session of theirs, no workspace role. */
const asPerson = (orgId: string, userId: string): Principal => ({ userId, orgId, subject: `user:${userId}`, teamIds: [], surface: 'worker', via: 'none' });

/** One pass: the days due, read again; answers how many it read. */
export async function refreshCopies(ctx: AppContext): Promise<number> {
  const live = SOURCES.filter((s) => s.live);
  const today = dayOf();
  const log = ctx.log.child({ task: 'day.copy' });
  if (Date.now() - swept > SWEEP_MS) {
    swept = Date.now();
    const days = await ctx.db.query(`delete from day_copies where day < $1::date - $2::int returning 1`, [today, KEEP_DAYS]);
    const faces = await ctx.db.query(`delete from day_photos where read_at < now() - make_interval(days => $1) returning 1`, [KEEP_DAYS]);
    log.info('day.copy.swept', { days: days.length, faces: faces.length });
  }
  await ctx.db.query(`insert into day_copies (org_id, user_id, day) select org_id, id, $1::date from users where day_looked > now() - make_interval(days => $2) on conflict do nothing`, [today, WARM_DAYS]);
  const due = await ctx.db.query<{ org_id: string; user_id: string; day: string }>(
    `update day_copies c set taken_until = now() + interval '2 minutes'
       from (select user_id, day from day_copies
              where (taken_until is null or taken_until < now())
                and ((wanted_at > now() - make_interval(secs => $2) and read_at < now() - make_interval(secs => $3))
                  or (day = $1::date and read_at < now() - make_interval(secs => $4)))
              order by wanted_at desc nulls last, read_at
              limit $5 for update skip locked) d
      where c.user_id = d.user_id and c.day = d.day
      returning c.org_id, c.user_id, to_char(c.day, 'YYYY-MM-DD') as day`,
    [today, LOOKING_MS / 1000, FRESH_MS / 1000, WARM_MS / 1000, PER_PASS],
  );
  let next = 0;
  const one = async (): Promise<void> => {
    for (let row = due[next++]; row; row = due[next++]) {
      const p = asPerson(row.org_id, row.user_id);
      try {
        const reads = await readLive(ctx, p, windowOf(row.day), live);
        await keepCopy(ctx.db, p, row.day, reads, false);
        if (reads.some((r) => r.gap === 'off' || r.gap === 'sign-in')) await ctx.db.query('delete from day_photos where user_id = $1', [p.userId]);
        else await readFaces(ctx, p, [...new Set(reads.flatMap((r) => r.activity.flatMap(photoIdsOf)))]);
      } catch (err) {
        log.warn('day.copy.failed', { userId: row.user_id, day: row.day, error: (err as Error).message });
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(AT_ONCE, due.length) }, one));
  if (due.length) log.info('day.copy.read', { days: due.length });
  return due.length;
}

/**
 * How long until the pass is next due with no notice, in milliseconds: a
 * day someone looks at is a minute old, today's copy of a warm person is
 * ten minutes old, a day a worker took and never read comes free, the
 * hourly sweep, or the day turns and today's copies are made.
 */
export async function copyDue(ctx: AppContext, now = Date.now()): Promise<number> {
  const free = '(taken_until is null or taken_until < now())';
  const row = await ctx.db.query<{ wait: number | null }>(
    `select (extract(epoch from least(
       (select min(read_at) from day_copies where day = $1::date and ${free}) + make_interval(secs => $4),
       (select min(read_at) from day_copies where wanted_at > now() - make_interval(secs => $2) and ${free}) + make_interval(secs => $3),
       (select min(taken_until) from day_copies where taken_until > now())) - now()) * 1000)::float8 as wait`,
    [dayOf(now), LOOKING_MS / 1000, FRESH_MS / 1000, WARM_MS / 1000],
  );
  const turns = dayStart(dayStart(now).getTime() + 36 * 3_600_000).getTime();
  return Math.min(row[0]?.wait ?? Infinity, swept + SWEEP_MS - Date.now(), turns - now);
}

/** Reads the faces a day names that the copy lacks or read over a week ago. */
async function readFaces(ctx: AppContext, p: Principal, ids: readonly string[]): Promise<void> {
  if (!ids.length) return;
  const kept = await keptFaces(ctx.db, p, ids);
  const missing = ids.filter((id) => !kept.has(id));
  for (let i = 0; i < missing.length; i += PHOTOS_AT_ONCE) {
    try {
      await keepFaces(ctx.db, p, await readPhotos(ctx, p, missing.slice(i, i + PHOTOS_AT_ONCE)));
    } catch (err) {
      if (err instanceof HttpError) return;
      throw err;
    }
  }
}
