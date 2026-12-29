/**
 * The levels of a badge (VAN-5102). The first round is bronze, silver, and
 * gold, as the catalog writes them. A badge that goes on has one more
 * round for each time its holder presses prestige: the count never starts
 * over, so a round opens at the gold it was pressed on, and ends at the
 * next. A round past the last one written grows by a rule, with no end.
 */
import type { Badge } from './catalog.ts';

/** How much more each round past the written ones asks: a count of many acts climbs fast, a run or a best slowly. */
const GROWS = { count: 5, record: 2 } as const;
/** The levels of the first round; every one written after them ends a later round. */
const FIRST_ROUND = 3;

/** The count that ends a round: its gold. */
function gold(badge: Badge, round: number): number {
  const at = FIRST_ROUND - 1 + round;
  const written = badge.levels[at];
  if (written !== undefined) return written;
  const last = badge.levels.length - 1;
  return badge.levels[last]! * GROWS[badge.climb ?? 'count'] ** (at - last);
}

/** A round number near `x`, no coarser than a fifth of the way it lies in. */
function rounded(x: number, way: number): number {
  if (Number.isInteger(x) && x % 25 === 0) return x;
  const step = [1000, 500, 100, 50, 10, 5, 1].find((s) => s <= way / 5) ?? 1;
  return Math.round(x / step) * step;
}

/** What each level of a round asks for, bronze first. Round 0 is the first. */
export function roundOf(badge: Badge, round: number): readonly number[] {
  if (!badge.climb || round === 0) return badge.levels.slice(0, FIRST_ROUND);
  const from = gold(badge, round - 1);
  const to = gold(badge, round);
  return [from, rounded((from + to) / 2, to - from), to];
}

/** The level a count reaches in a round: 0 for none. */
export const levelAt = (badge: Badge, round: number, count: number): number => roundOf(badge, round).filter((need) => count >= need).length;

/** How many levels a badge has in its first round, the ones a share of all of them is of. */
export const levelsOf = (badge: Badge): number => Math.min(badge.levels.length, FIRST_ROUND);

/** Whether its levels are metals; one with a single level is earned once. */
export const isMetal = (badge: Badge): boolean => badge.levels.length > 1;

/** Every step climbed, across rounds: what each badge is worth beside another. */
export const stepsOf = (badge: Badge, round: number, level: number): number => (isMetal(badge) ? FIRST_ROUND * round + level : badge.shape === 'star' ? 6 : badge.shape === 'moment' ? 2 : 3);
