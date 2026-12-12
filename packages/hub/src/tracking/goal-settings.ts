/**
 * A goal kind's `goals:` block (VAN-3108, VAN-3161), with the hub's
 * defaults for what it leaves out: the categories a goal's `category`
 * label may take (any, when it names none), whether a person's own goals
 * may roll up into the kind's goals (yes), and its checkpoints. A kind
 * that lists none has a weekly check-in that asks for confidence, and the
 * two reviews its `reviews` months name (June and December), each with a
 * comment and a percent.
 */
import type { GoalFact } from '@vantage/model';
import type { KindDef } from './kinds.ts';
import type { LabelValue } from './state.ts';

/** One line of a computed field's map: the fact, in the estate's own words. */
export interface FieldMap {
  readonly from?: number | undefined;
  readonly is?: string | undefined;
  readonly says: string;
}

/** A field of a checkpoint: computed from a fact of the goal, or drafted for the person. */
export interface CheckpointField {
  readonly id: string;
  readonly name: string;
  readonly reads?: GoalFact | undefined;
  readonly map?: readonly FieldMap[] | undefined;
  readonly drafted?: true | undefined;
  /** What a drafted field asks for, in the review system's words. */
  readonly ask?: string | undefined;
  /** The most characters the review system takes. */
  readonly max?: number | undefined;
}

/** One checkpoint of the estate's review year. */
export interface Checkpoint {
  readonly id: string;
  readonly name: string;
  /** Due each year on this month and day of the goal's year; the last day of the month when no day is named. */
  readonly due?: { readonly month: number; readonly day?: number | undefined } | undefined;
  /** In place of `due`: it comes round every week. */
  readonly every?: 'week' | undefined;
  /** With `due`: how many days before it is due its ask is filed. */
  readonly opens?: number | undefined;
  /** The system the person copies the text into. */
  readonly system?: string | undefined;
  readonly goal: readonly CheckpointField[];
  readonly person: readonly CheckpointField[];
}

export interface GoalSettings {
  readonly categories?: readonly string[];
  readonly contributors: boolean;
  /** What the kind calls a goal with child goals, and one with a measure and none (VAN-5054). */
  readonly words: { readonly parent: string; readonly leaf: string };
  readonly checkpoints: readonly Checkpoint[];
}

/** The words a kind that names none calls a goal by its shape. */
export const SHAPE_WORDS = { parent: 'Objective', leaf: 'Key result' } as const;

export const REVIEWS_DEFAULT = { mid: 6, end: 12 } as const;

/** The weekly check-in a kind with no checkpoints has: one field, the owner's confidence. */
export const CHECK_IN: Checkpoint = { id: 'check-in', name: 'Weekly check-in', every: 'week', goal: [{ id: 'confidence', name: 'Confidence', reads: 'confidence' }], person: [] };

/** A review a `reviews` month names: a comment the job drafts, and the goal's percent. */
const review = (id: string, name: string, month: number): Checkpoint => ({ id, name, due: { month }, goal: [{ id: 'comment', name: 'Comment', drafted: true }, { id: 'percent', name: 'Percent complete', reads: 'percent' }], person: [] });

/** A goal kind's checkpoints: its own list, or the weekly check-in and the two reviews its `reviews` months name. */
export function checkpointsOf(g: KindDef['goals']): readonly Checkpoint[] {
  if (g?.checkpoints?.length) return g.checkpoints.map((c) => ({ ...c, goal: c.goal ?? [], person: c.person ?? [] }));
  return [CHECK_IN, review('mid-year', 'Mid-year review', g?.reviews?.mid ?? REVIEWS_DEFAULT.mid), review('year-end', 'Year-end review', g?.reviews?.end ?? REVIEWS_DEFAULT.end)];
}

/** A goal kind's settings, its own laid over the hub's defaults. */
export function goalSettings(def: Pick<KindDef, 'goals'>): GoalSettings {
  const g = def.goals;
  return {
    ...(g?.categories?.length ? { categories: g.categories } : {}),
    contributors: g?.contributors ?? true,
    words: { parent: g?.words?.parent ?? SHAPE_WORDS.parent, leaf: g?.words?.leaf ?? SHAPE_WORDS.leaf },
    checkpoints: checkpointsOf(g),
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

/** When a checkpoint comes round, in words: "every week", "in June", "on June 15". */
export const whenText = (c: Pick<Checkpoint, 'due' | 'every'>): string => (c.due ? (c.due.day !== undefined ? `on ${MONTHS[c.due.month - 1]} ${c.due.day}` : `in ${MONTHS[c.due.month - 1]}`) : 'every week');

/** A kind's checkpoints in words: "weekly check-in every week, mid-year review in June, year-end review in December". */
export const checkpointsText = (cs: readonly Checkpoint[]): string => cs.map((c) => `${c.name.charAt(0).toLowerCase()}${c.name.slice(1)} ${whenText(c)}`).join(', ');
