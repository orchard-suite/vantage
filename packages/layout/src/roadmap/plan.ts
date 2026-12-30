/**
 * The whole plan on a timeline (VAN-3053): its milestones, the work that
 * has no date yet, and the waits between bars. The page and the export
 * read these from one place, so they agree.
 */
import { dayNumber } from './common.ts';
import { isUndated, type OutcomeBar, type OutcomeLane } from './outcomes.ts';
import type { RoadmapData, RoadmapItem, RoadmapMilestone } from './types.ts';

/** Every milestone drawn: the list the hub answers, else the one it names. */
export const milestonesOf = (data: RoadmapData): readonly RoadmapMilestone[] => data.milestones ?? (data.milestone ? [data.milestone] : []);

/** Open work with no day at all, for the tray: each item that would stand as a bar, in the kind's order. */
export function undatedOf(data: RoadmapData): RoadmapItem[] {
  const keys = new Set(data.items.map((i) => i.key));
  const parents = new Set(data.items.flatMap((i) => (i.parent && keys.has(i.parent) ? [i.parent] : [])));
  return data.items.filter((i) => isUndated(i) && !parents.has(i.key));
}

/** A waits-on link between two bars drawn: from the work waited on to the work that waits. */
export interface WaitLine {
  readonly from: OutcomeBar;
  readonly to: OutcomeBar;
  /** The first's forecast passes the day the second needs it by. */
  readonly late: boolean;
  /** That day, when the second has one. */
  readonly by?: number;
}

/**
 * The day work needs what it waits on by, as a day number: its planned
 * start, else the latest it can start and still make its planned end, its
 * promise, or its due day, by the days its forecast works it. None for
 * work that names no day.
 */
export function neededBy(i: RoadmapItem): number | undefined {
  if (i.planned?.start) return dayNumber(i.planned.start);
  const end = i.planned?.end ?? i.promised ?? i.due?.date;
  if (!end) return undefined;
  const takes = i.forecast?.start ? Math.max(1, dayNumber(i.forecast.p50) - dayNumber(i.forecast.start) + 1) : 1;
  return dayNumber(end) + 1 - takes;
}

/** Each wait between two bars on the timeline; a wait on work not drawn stays the bar's red dot alone. */
export function waitLines(lanes: readonly OutcomeLane[]): WaitLine[] {
  const bars = new Map<string, OutcomeBar>();
  for (const l of lanes) for (const b of l.bars) bars.set(b.item.key, b);
  const out: WaitLine[] = [];
  for (const to of bars.values()) {
    for (const key of to.waits) {
      const from = bars.get(key);
      if (!from) continue;
      const done = from.item.forecast ? dayNumber(from.item.forecast.p85) + 1 : from.span.end;
      const by = neededBy(to.item);
      out.push({ from, to, late: by !== undefined && done > by, ...(by !== undefined ? { by } : {}) });
    }
  }
  return out;
}
