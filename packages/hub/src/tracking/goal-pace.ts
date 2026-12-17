/**
 * A goal's pace (VAN-3159): the share of its own period that has passed.
 * A goal is judged against that and never against the calendar year, so a
 * goal for one quarter is not held to the year's clock. A goal with no
 * period has no pace and is never behind. Every reader of a goal takes its
 * pace from here. Pure, so the page in the browser draws it.
 */

/** A goal reads behind when its progress is more than this many points under its pace. */
export const BEHIND_POINTS = 12;

export interface GoalPeriod {
  readonly start: string;
  readonly end: string;
}

const dayNumber = (day: string): number => Date.parse(`${day.slice(0, 10)}T00:00:00Z`) / 86_400_000;

/**
 * How much of a period has passed on a day (`YYYY-MM-DD`), 0 to 1: nothing
 * before it starts, one day's share on its first day, all of it from its
 * last day on. Undefined for no period, or one whose days do not read.
 */
export function paceIn(period: GoalPeriod | undefined, day: string): number | undefined {
  if (!period) return undefined;
  const start = dayNumber(period.start);
  const end = dayNumber(period.end);
  const at = dayNumber(day);
  if (!Number.isFinite(start) || !Number.isFinite(end) || !Number.isFinite(at) || end < start) return undefined;
  return Math.min(1, Math.max(0, (at - start + 1) / (end - start + 1)));
}

/** Whether progress (0 to 1) is behind a pace (0 to 1); never with no pace. */
export const isBehind = (progress: number, pace: number | undefined): boolean => pace !== undefined && Math.round(progress * 100) < Math.round(pace * 100) - BEHIND_POINTS;

/** A pace in words, for a goal's line of text: "pace 51% of its period, behind". */
export const paceText = (pace: number, behind: boolean): string => `pace ${Math.round(pace * 100)}% of its period${behind ? ', behind' : ''}`;

/** A pace as a bar draws it: where its tick stands, 0 to 1, and whether the goal is behind it. */
export interface PaceMark {
  readonly at: number;
  readonly behind: boolean;
}

/** A goal's pace mark; none for a goal with no period. */
export const paceMark = (g: { readonly pace?: number; readonly behind?: true }): PaceMark | undefined => (g.pace === undefined ? undefined : { at: g.pace, behind: g.behind === true });

/** Where a goal stands, as its bar says it in color: it met its target, it is on track, or it is at risk (behind its own pace). */
/** A measure gone past its target: the share of the way it went, over 1, and its value of its target in words. */
export interface Past {
  readonly share: number;
  readonly words: string;
}

export type GoalStatus = 'met' | 'track' | 'risk';

export const STATUS_WORDS: Readonly<Record<GoalStatus, string>> = { met: 'Met', track: 'On track', risk: 'At risk' };

/** A goal's status from its progress (0 to 1) and its pace; none for an unmet goal with no period, which has no pace to be on. */
export function goalStatus(progress: number, pace: PaceMark | undefined): GoalStatus | undefined {
  if (progress >= 1) return 'met';
  if (!pace) return undefined;
  return pace.behind ? 'risk' : 'track';
}
