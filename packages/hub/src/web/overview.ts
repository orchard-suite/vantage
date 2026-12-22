/**
 * A space's Overview (VAN-5044 point 5): how it is going in one word, a
 * short story, and the counts that set it, and its goals against the
 * year's pace. The owner may set the word and the story (`status` in the
 * space's settings); until they do, the hub grades the word from the
 * program read of the scope the space serves, and drafts the story from
 * its lead move (`space-moves.ts`).
 * Pure, so the hub and the app read the same words.
 */
import type { Grade } from '../program/rollup.ts';
import type { GoalsView } from '../tracking/goals-view.ts';
import { daysLeftIn, todayGoal, type TodayGoals } from './today-model.ts';
import type { WhyChip } from './space-moves.ts';

export { HEALTH_WORD, HEALTH_WORDS, STORY_MAX, statusOf, type SetStatus } from '../space-status.ts';

/** One piece of a story: words, or words that link. */
export interface StoryPart {
  readonly text: string;
  readonly href?: string;
}

/** How many scopes under it the Overview lists. */
export const UNDER_SHOWN = 6;

/** The Under it card's title, by the kinds of the scopes it lists: the space's own moves name the card by it. */
export const underTitle = (kinds: readonly (string | undefined)[]): string => (kinds.every((k) => k === 'department') ? 'Departments' : kinds.every((k) => k === 'program') ? 'Programs under it' : 'Under it');

/** How the space is going: its word, its story, who set them, and whether the reader may. */
export interface OverviewHealth {
  readonly word?: Grade;
  readonly story: readonly StoryPart[];
  /** The few counts that set it, under the story. */
  readonly why: readonly WhyChip[];
  /** Absent while the hub drafts it. */
  readonly set?: { readonly by: string; readonly on: string; readonly story: boolean };
  /** What the hub drafts it from, when that is more than the space's own work: "Shop and the 3 programs under it". */
  readonly from?: string;
  /** The reader owns the space, so they may set it. */
  readonly edit: boolean;
}

/** The space's goals for the year, each against its own period's pace (VAN-3159), the least done first; a dropped goal is left out. */
export function paceGoals(v: GoalsView, day: string): TodayGoals {
  const rows = (v.person ? [...v.person.department, ...v.person.personal] : v.goals.map((g) => ({ ...g, workspace: v.workspace })))
    .filter((g) => g.state !== 'dropped')
    .map(todayGoal)
    .sort((a, b) => a.progress - b.progress);
  return { year: v.year, daysLeft: daysLeftIn(day, v.year), rows };
}
