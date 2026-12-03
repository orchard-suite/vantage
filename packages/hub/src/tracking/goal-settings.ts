/**
 * A goal kind's `goals:` block (VAN-3108), with the hub's defaults for
 * what it leaves out: the categories a goal's `category` label may take
 * (any, when it names none), whether a person's own goals may roll up
 * into the kind's goals (yes), and the months its reviews are due
 * (June and December).
 */
import type { KindDef } from './kinds.ts';
import type { LabelValue } from './state.ts';

export interface GoalSettings {
  readonly categories?: readonly string[];
  readonly contributors: boolean;
  readonly reviews: { readonly mid: number; readonly end: number };
}

export const REVIEWS_DEFAULT = { mid: 6, end: 12 } as const;

/** A goal kind's settings, its own laid over the hub's defaults. */
export function goalSettings(def: Pick<KindDef, 'goals'>): GoalSettings {
  const g = def.goals;
  return {
    ...(g?.categories?.length ? { categories: g.categories } : {}),
    contributors: g?.contributors ?? true,
    reviews: { mid: g?.reviews?.mid ?? REVIEWS_DEFAULT.mid, end: g?.reviews?.end ?? REVIEWS_DEFAULT.end },
  };
}

/** A goal's category against its kind's list, in words, when the list does not hold it; never a refusal. */
export function categoryText(labels: Readonly<Record<string, LabelValue>>, s: GoalSettings): string | undefined {
  const c = labels['category'];
  if (c === undefined || !s.categories) return undefined;
  const v = String(c);
  return s.categories.includes(v) ? undefined : `category ${v} is not one of its kind's: ${s.categories.join(', ')}`;
}

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

/** The review months in words: "mid-year review in June, year-end review in December". */
export const reviewsText = (r: GoalSettings['reviews']): string => `mid-year review in ${MONTHS[r.mid - 1]}, year-end review in ${MONTHS[r.end - 1]}`;
