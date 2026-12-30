/**
 * What Today's "Your day" section draws (VAN-5052): the folded day, the
 * gaps it cannot see, and the days on either side. The page asks twice:
 * the hub's own rows first (`own`), which answer at once, then the whole
 * day, which waits on the person's tools. A lane of a live source shows
 * only once a whole read found the source reaches the person, which the
 * hub keeps for each person, so the page never takes a lane away. Times stay
 * instants; the page says them in the estate's zone, which the model names.
 */
import type { AppContext } from '../context.ts';
import { maybe } from '../db/db.ts';
import type { Principal } from '../auth/principal.ts';
import { dayOf, dayText, timeZone } from '../day.ts';
import type { ActivityKind } from './activity.ts';
import { foldDay, type DayFold } from './fold.ts';
import { readDay, SOURCES, toldGaps, windowOf, type DayGap } from './read.ts';
import type { Line } from './phone.ts';
import { readPulse } from './pulse.ts';
import type { DayPulse } from './pulse-model.ts';
import { laneFilter, type DayHidden, type DayLanes, type LaneName } from './lanes.ts';
import { readPrefs } from '../prefs/repo.ts';

export interface DayModel {
  readonly day: string;
  /** The day as a person says it: today, yesterday, Wed, Dec 2. */
  readonly label: string;
  readonly today: boolean;
  /** The day before, and the day after when it is not past today. */
  readonly prev: string;
  readonly next?: string;
  /** The zone the page says every time in. */
  readonly zone: string;
  /** When the day was read, and the clock the fold judged "just ended" by. */
  readonly at: string;
  /** The hub's own rows only: the whole day is still on its way. */
  readonly own: boolean;
  readonly fold: DayFold;
  readonly gaps: readonly DayGap[];
  /** The call queues the person answers or runs, quiet ones among them; none before the whole day is read. */
  readonly lines: readonly Line[];
  /** The kinds the day can see: Today draws a lane only for these. */
  readonly sees: readonly ActivityKind[];
  /** How busy the person's agents were, minute by minute (VANW-1378); none when they made nothing that day, or hid it. */
  readonly pulse?: DayPulse;
  /** What each lane shows, as the person picked (`lanes.ts`); the fold holds only what they show. */
  readonly lanes: DayLanes;
  /** The lanes the person keeps folded to one line. */
  readonly slim: readonly LaneName[];
  /** What "Real people only" hid. */
  readonly hidden: DayHidden;
}

/** What the person picked for each lane of their day. */
export const lanesOf = async (ctx: AppContext, p: Principal): Promise<DayLanes> => (await readPrefs(ctx.db, p.userId))['day.lanes'];

/**
 * The kinds of every source that reaches the person. The hub's own always
 * does. A live source does when its read answered; when it was not asked,
 * or its read only failed, when it reached at the last whole read
 * (`reached`). One that is off, reaches no product, or waits on a sign-in
 * does not, and neither does one never read: a lane shows only once its
 * source is known to reach, so the page never takes one away.
 */
export const seenBy = (gaps: readonly DayGap[], asked: readonly string[], reached: readonly string[]): readonly ActivityKind[] =>
  SOURCES.filter((s) => {
    const g = gaps.find((x) => x.source === s.name);
    if (!s.live) return !g || g.gap === 'failed';
    if (!asked.includes(s.name) || g?.gap === 'failed') return reached.includes(s.name);
    return !g;
  }).flatMap((s) => s.kinds).filter((k, i, all) => all.indexOf(k) === i);

/** The live sources that reached the person's tools at their last whole read. */
async function lastReached(ctx: AppContext, p: Principal): Promise<readonly string[]> {
  return (await maybe<{ day_reached: string[] }>(ctx.db, 'select day_reached from users where id = $1', [p.userId]))?.day_reached ?? [];
}

/**
 * Keeps which live sources reached. A read that only failed says nothing
 * of what its source reaches, so it keeps what was kept; an admin viewing
 * as the person changes nothing of theirs, so keeps nothing (VAN-2036).
 */
async function keepReached(ctx: AppContext, p: Principal, gaps: readonly DayGap[], was: readonly string[]): Promise<readonly string[]> {
  if (p.viewAs) return was;
  const now = SOURCES.filter((s) => {
    const g = gaps.find((x) => x.source === s.name);
    return s.live && (!g || (g.gap === 'failed' && was.includes(s.name)));
  }).map((s) => s.name);
  if (now.join() !== was.join()) await ctx.db.query('update users set day_reached = $2 where id = $1', [p.userId, now]);
  return now;
}

/** How long the page may go untold before the person counts as away. */
export const AWAY_MS = 30 * 60_000;

/**
 * The page is open: when the person was last away from it, before this
 * stretch of looking began. Today tells it each minute it is open, so a gap
 * of `AWAY_MS` is an absence and a reload is not. None on their first look.
 * An admin viewing as the person reads it and keeps nothing (VAN-2036).
 */
export async function dayLook(ctx: AppContext, p: Principal, now = Date.now()): Promise<{ readonly since: string | null }> {
  const row = await maybe<{ day_looked: Date | null; day_since: Date | null }>(ctx.db, 'select day_looked, day_since from users where id = $1', [p.userId]);
  const looked = row?.day_looked?.getTime();
  const since = looked !== undefined && now - looked > AWAY_MS ? looked : (row?.day_since?.getTime() ?? null);
  if (!p.viewAs) await ctx.db.query('update users set day_looked = $2, day_since = $3 where id = $1', [p.userId, new Date(now), since === null ? null : new Date(since)]);
  return { since: since === null ? null : new Date(since).toISOString() };
}

const shift = (day: string, n: number): string => new Date(Date.parse(`${day}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

/** The person's day as the page draws it; `own` reads only the hub's own rows. */
export async function dayModel(ctx: AppContext, p: Principal, day: string = dayOf(), own = false): Promise<DayModel> {
  const w = windowOf(day);
  const today = dayOf();
  const asked = own ? SOURCES.filter((s) => !s.live) : SOURCES;
  const [read, pulse, prefs] = await Promise.all([readDay(ctx, p, w.day, asked), readPulse(ctx.db, p.userId, w), readPrefs(ctx.db, p.userId)]);
  const lanes = prefs['day.lanes'];
  const shown = laneFilter(read.activity, lanes);
  const next = shift(w.day, 1);
  const was = await lastReached(ctx, p);
  const reached = own ? was : await keepReached(ctx, p, read.gaps, was);
  return {
    day: w.day,
    label: dayText(w.day, today),
    today: w.day === today,
    prev: shift(w.day, -1),
    ...(next <= today ? { next } : {}),
    zone: timeZone(),
    at: read.at,
    own,
    fold: foldDay(shown.activity, Date.now()),
    gaps: toldGaps(read.gaps),
    lines: read.lines,
    sees: seenBy(read.gaps, asked.map((s) => s.name), reached),
    ...(pulse && lanes.agents.pulse ? { pulse } : {}),
    lanes,
    slim: prefs['day.slim'],
    hidden: shown.hidden,
  };
}
