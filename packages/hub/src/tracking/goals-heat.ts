/**
 * The Goals place as a heat map (VAN-5054 point 7): one row a scope, one
 * column a month of the year, each cell the scope's goals against their
 * pace at that month's end. A cell is built from each goal's history, so
 * a month already past says where the goals stood then, on today's plan.
 * Pure, so a test builds the cells from histories it writes.
 */
import type { PartsPoint } from './goal-parts.ts';
import { BEHIND_POINTS, isBehind, paceIn, type GoalPeriod } from './goal-pace.ts';

/** How a cell reads: its goals ahead of their pace, on it, or behind it. */
export type HeatMark = 'ahead' | 'pace' | 'behind';

/** One goal as a heat map reads it: the scope it serves, its period, and its two parts over time. */
export interface HeatGoal {
  readonly scope: string;
  readonly period?: GoalPeriod | undefined;
  readonly history: readonly PartsPoint[];
}

/** One month of one scope: absent when the month has not come, or no goal of the scope ran in it. */
export interface HeatCell {
  /** The month, 1 to 12. */
  readonly month: number;
  readonly mark?: HeatMark;
  /** The goals' mean progress and mean pace at the month's end, 0 to 1. */
  readonly progress?: number;
  readonly pace?: number;
  /** How many goals ran in the month, and how many of them were behind. */
  readonly goals: number;
  readonly behind: number;
}

export interface HeatRow {
  readonly scope: string;
  readonly cells: readonly HeatCell[];
}

const MONTHS = 12;
const pad = (n: number): string => String(n).padStart(2, '0');
const lastDay = (year: number, month: number): string => `${year}-${pad(month)}-${pad(new Date(Date.UTC(year, month, 0)).getUTCDate())}`;

/**
 * A goal's progress at the end of a day: its parts after the newest event
 * that day or before, held at the whole. With no day, its parts now: today
 * is the hub's own day, and an event already written may carry a later one.
 */
export function progressAt(history: readonly PartsPoint[], day?: string): number {
  const end = day === undefined ? undefined : `${day}T23:59:59.999Z`;
  let at: PartsPoint | undefined;
  for (const point of history) if (end === undefined || point.at <= end) at = point;
  return at ? Math.min(1, (at.attributed ?? 0) + at.attested) : 0;
}

/** How a mean progress reads against a mean pace: behind by the rule every goal reads by, ahead by as much the other way. */
export function markOf(progress: number, pace: number): HeatMark {
  if (isBehind(progress, pace)) return 'behind';
  return Math.round(progress * 100) > Math.round(pace * 100) + BEHIND_POINTS ? 'ahead' : 'pace';
}

/** Each scope's cells for a year, as `today` (`YYYY-MM-DD`) sees it, in the order the scopes are given. A goal with no period has no pace and fills no cell. */
export function heatRows(goals: readonly HeatGoal[], scopes: readonly string[], year: number, today: string): HeatRow[] {
  return scopes.map((scope) => {
    const own = goals.filter((g) => g.scope === scope && g.period);
    const cells = Array.from({ length: MONTHS }, (_, i): HeatCell => {
      const month = i + 1;
      const first = `${year}-${pad(month)}-01`;
      if (first > today) return { month, goals: 0, behind: 0 };
      const end = lastDay(year, month);
      const past = end < today;
      const day = past ? end : today;
      const ran = own.filter((g) => g.period!.start <= day && g.period!.end >= first);
      if (!ran.length) return { month, goals: 0, behind: 0 };
      const read = ran.map((g) => ({ progress: progressAt(g.history, past ? day : undefined), pace: paceIn(g.period, day) ?? 0 }));
      const progress = read.reduce((s, r) => s + r.progress, 0) / read.length;
      const pace = read.reduce((s, r) => s + r.pace, 0) / read.length;
      return { month, mark: markOf(progress, pace), progress, pace, goals: ran.length, behind: read.filter((r) => isBehind(r.progress, r.pace)).length };
    });
    return { scope, cells };
  });
}
