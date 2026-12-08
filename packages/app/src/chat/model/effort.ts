// upstream: t3code model.effort@5860bfcc94085d5f1496f85ad251960f8606aa6e
/**
 * How hard Sprout's model thinks, as a person picks it and the box shows
 * it. Claude Code names the levels; none picked is the model's default.
 * Max sits above the bar scale and keeps its name, as T3 Code draws it.
 */
import type { Effort } from '../../../../hub/src/sprout/contract.ts';

export const EFFORT_LABELS: Readonly<Record<Effort, string>> = { low: 'Low', medium: 'Medium', high: 'High', xhigh: 'Extra high', max: 'Max' };

export const EFFORT_DESCRIPTIONS: Readonly<Record<Effort, string>> = {
  low: 'Answers fast and thinks little.',
  medium: 'Thinks some before it answers.',
  high: 'Thinks hard before it answers.',
  xhigh: 'Thinks harder, for work with many steps.',
  max: 'Thinks as long as it needs. Slow, and costs the most.',
};

/** Levels above the bar scale, which keep their names. */
const NAMED: ReadonlySet<Effort> = new Set(['max']);
/** More bars than this no longer fit the glyph's height in whole pixels. */
const MAX_BARS = 7;

export interface EffortGlyphShape {
  readonly count: number;
  readonly filled: number;
  /** The name a level above the scale shows in place of bars. */
  readonly special: string | null;
  readonly label: string;
}

/** Bars for a model's levels, filled up to the picked one; none for the model's default, or for a model with too few levels to draw. */
export function effortGlyph(efforts: readonly Effort[], current: Effort | undefined): EffortGlyphShape | null {
  const listed = efforts.filter((e) => !NAMED.has(e));
  if (listed.length < 2 || listed.length > MAX_BARS || current === undefined) return null;
  if (NAMED.has(current)) return efforts.includes(current) ? { count: listed.length, filled: listed.length, special: EFFORT_LABELS[current], label: EFFORT_LABELS[current] } : null;
  const index = listed.indexOf(current);
  return index < 0 ? null : { count: listed.length, filled: index + 1, special: null, label: EFFORT_LABELS[current] };
}

/** The level a conversation runs at on this model: one the model does not take falls back to its default. */
export function effortOn(efforts: readonly Effort[], picked: Effort | undefined): Effort | undefined {
  return picked !== undefined && efforts.includes(picked) ? picked : undefined;
}

/** The next level a key steps to, round the model's levels in order; none when the model has fewer than two. */
export function stepEffort(efforts: readonly Effort[], current: Effort | undefined, direction: 1 | -1): Effort | undefined {
  if (efforts.length < 2) return undefined;
  const ordered = direction > 0 ? efforts : [...efforts].reverse();
  const position = current === undefined ? -1 : ordered.indexOf(current);
  return [...ordered.slice(position + 1), ...ordered.slice(0, Math.max(position, 0))][0];
}
