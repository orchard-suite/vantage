/**
 * A space's Overview (VAN-5044 point 5): how it is going in one word and a
 * short story, its goals against the year's pace, and its review cluster.
 * The owner may set the word and the story (`status` in the space's
 * settings); until they do, the hub drafts the story from the facts on the
 * page, and the word from the health of the program the space serves.
 * Pure, so the hub and the app read the same words.
 */
import type { Grade } from '../program/rollup.ts';
import type { GoalsView } from '../tracking/goals-view.ts';
import { daysLeftIn, isBehind, paceOf, type TodayModel } from './today-model.ts';
import { plural } from './library-model.ts';

export { HEALTH_WORD, HEALTH_WORDS, STORY_MAX, statusOf, type SetStatus } from '../space-status.ts';

/** One piece of a story: words, or words that link. */
export interface StoryPart {
  readonly text: string;
  readonly href?: string;
}

/** How the space is going: its word, its story, who set them, and whether the reader may. */
export interface OverviewHealth {
  readonly word?: Grade;
  readonly story: readonly StoryPart[];
  /** Absent while the hub drafts it. */
  readonly set?: { readonly by: string; readonly on: string; readonly story: boolean };
  /** The reader owns the space, so they may set it. */
  readonly edit: boolean;
}

/** The facts a drafted story tells. */
export interface StoryFacts {
  /** Items done in the last two weeks. */
  readonly shipped: number;
  /** Records accepted this week, and the newest. */
  readonly decided: number;
  readonly newest?: { readonly ref: string; readonly title: string; readonly href: string };
  readonly review: { readonly n: number; readonly href: string };
  /** Work not started and held by nobody, and whether any of it is in order. */
  readonly next: number;
  readonly ordered: boolean;
  readonly goals?: { readonly behind: number; readonly total: number; readonly daysLeft: number; readonly href: string };
}

const are = (n: number, one = 'is', many = 'are'): string => (n === 1 ? one : many);

/** The story the hub drafts from the page's facts, a sentence for each that has something to say. */
export function draftStory(f: StoryFacts): StoryPart[] {
  const out: StoryPart[] = [{ text: `${f.shipped ? `${plural(f.shipped, 'item')} shipped` : 'Nothing shipped'} in two weeks` }];
  if (f.decided && f.newest) out.push({ text: `, and ${plural(f.decided, 'decision')} this week, the newest ` }, { text: `${f.newest.ref} (${f.newest.title})`, href: f.newest.href });
  out.push({ text: '. ' });
  if (f.review.n) out.push({ text: plural(f.review.n, 'item'), href: f.review.href }, { text: ` ${are(f.review.n, 'waits', 'wait')} in review. ` });
  if (f.next) out.push({ text: `${f.next} ${are(f.next)} next${f.next > 1 ? `, ${f.ordered ? 'in order' : 'with no order'}` : ''}. ` });
  if (f.goals?.total) {
    const g = f.goals;
    const days = `with ${plural(g.daysLeft, 'day')} left in the year.`;
    if (g.behind) out.push({ text: `${g.behind} of ${plural(g.total, 'goal')}`, href: g.href }, { text: ` ${are(g.behind)} behind pace, ${days}` });
    else out.push({ text: g.total === 1 ? 'The one goal' : `All ${g.total} goals`, href: g.href }, { text: ` ${are(g.total)} on pace, ${days}` });
  }
  const last = out[out.length - 1]!;
  if (!last.href) out[out.length - 1] = { text: last.text.trimEnd() };
  return out;
}

/** The space's goals for the year against its pace, the furthest behind first; a dropped goal is left out. */
export function paceGoals(v: GoalsView, day: string): TodayModel['goals'] {
  const now = Number(day.slice(0, 4));
  // Next year's goals, shown while this year holds none, start at nothing of their year gone.
  const pace = v.year > now ? 0 : v.year < now ? 1 : paceOf(day);
  const rows = (v.person ? [...v.person.department, ...v.person.personal] : v.goals.map((g) => ({ ...g, workspace: v.workspace })))
    .filter((g) => g.state !== 'dropped')
    .map((g) => {
      const progress = g.goal.progress ?? 0;
      return { key: g.key, title: g.title, href: `/w/${encodeURIComponent(g.workspace)}/work/${encodeURIComponent(g.key)}`, progress, behind: isBehind(progress, pace) };
    })
    .sort((a, b) => a.progress - b.progress);
  return { year: v.year, pace, daysLeft: daysLeftIn(day, v.year), rows };
}
