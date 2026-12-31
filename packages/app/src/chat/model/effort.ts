// upstream: t3code model.effort@5860bfcc94085d5f1496f85ad251960f8606aa6e
/**
 * How hard Sprout's model thinks, as a person picks it and the box shows
 * it. Claude Code names the levels; none picked is the model's default.
 * The box names the level in words, as T3 Code draws it by default.
 */
import type { Effort } from '../../../../hub/src/sprout/contract.ts';

export { EFFORT_DESCRIPTIONS, EFFORT_LABELS, effortOn } from '../../../../hub/src/sprout/levels.ts';

/** The next level a key steps to, round the model's levels in order; none when the model has fewer than two. */
export function stepEffort(efforts: readonly Effort[], current: Effort | undefined, direction: 1 | -1): Effort | undefined {
  if (efforts.length < 2) return undefined;
  const ordered = direction > 0 ? efforts : [...efforts].reverse();
  const position = current === undefined ? -1 : ordered.indexOf(current);
  return [...ordered.slice(position + 1), ...ordered.slice(0, Math.max(position, 0))][0];
}
