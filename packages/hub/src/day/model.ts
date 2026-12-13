/**
 * What Today's "Your day" section draws (VAN-5052): the folded day, the
 * gaps it cannot see, and the days on either side. The page asks twice:
 * the hub's own rows first (`own`), which answer at once, then the whole
 * day, which waits on the person's tools. Times stay instants; the page
 * says them in the estate's zone, which the model names.
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { dayOf, dayText, timeZone } from '../day.ts';
import type { ActivityKind } from './activity.ts';
import { foldDay, type DayFold } from './fold.ts';
import { readDay, SOURCES, windowOf, type DayGap } from './read.ts';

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
  /** The kinds the day can see: Today draws a lane only for these. */
  readonly sees: readonly ActivityKind[];
}

/**
 * The kinds of every source connected for the person. One that is off,
 * reaches no product, or waits on a sign-in sees nothing. One whose read
 * only failed still sees, as it reads again; so does a live source the
 * first read (`own`) has not asked yet, so the page does not grow when
 * it answers.
 */
export const seenBy = (gaps: readonly DayGap[]): readonly ActivityKind[] =>
  SOURCES.filter((s) => {
    const g = gaps.find((x) => x.source === s.name);
    return !g || g.gap === 'failed';
  }).flatMap((s) => s.kinds);

const shift = (day: string, n: number): string => new Date(Date.parse(`${day}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

/** The person's day as the page draws it; `own` reads only the hub's own rows. */
export async function dayModel(ctx: AppContext, p: Principal, day: string = dayOf(), own = false): Promise<DayModel> {
  const w = windowOf(day);
  const today = dayOf();
  const read = await readDay(ctx, p, w.day, own ? SOURCES.filter((s) => !s.live) : SOURCES);
  const next = shift(w.day, 1);
  return {
    day: w.day,
    label: dayText(w.day, today),
    today: w.day === today,
    prev: shift(w.day, -1),
    ...(next <= today ? { next } : {}),
    zone: timeZone(),
    at: read.at,
    own,
    fold: foldDay(read.activity, Date.now()),
    gaps: read.gaps,
    sees: seenBy(read.gaps),
  };
}
