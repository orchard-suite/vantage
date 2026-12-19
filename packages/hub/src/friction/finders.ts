/**
 * The upkeep finders' part of a friction score (VAN-3196): each finder's
 * made, acted, dismissed, and ignored counts, read from the finders' own
 * score (VAN-3195), never counted again here. A failed read is missing,
 * never none.
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { finderScores, type FinderScore } from '../insights/score.ts';
import { DETECTORS, RETIRED } from '../insights/detectors/index.ts';
import { SHOWN_DAYS } from './read.ts';

export type Finders = readonly FinderScore[];

/** Every finder's score over the days the page shows, those that made a finding first; a retired finder that made none is left out. Null when it could not be read. */
export async function findersOf(ctx: AppContext, p: Principal): Promise<Finders | null> {
  try {
    const all = await finderScores(ctx.dbRead, p.orgId, DETECTORS, RETIRED, { days: SHOWN_DAYS });
    return all.filter((f) => f.made || f.about !== 'retired').sort((a, b) => b.made - a.made || a.about.localeCompare(b.about));
  } catch (err) {
    ctx.log.warn('friction.finders.failed', { error: err as Error });
    return null;
  }
}
