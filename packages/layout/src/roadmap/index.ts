/** A roadmap view's picture, placed from what the hub answers (VAN-3036, VAN-3166): its builders' schedule, its work ranked, one timeline of its initiatives, one initiative as its path (VAN-3125), or the flow of what waits on what. */
import { layoutFlow } from './flow.ts';
import { layoutPath } from './path.ts';
import { layoutSchedule } from './schedule-layout.ts';
import { layoutTimeline } from './timeline.ts';
import type { RoadmapData, RoadmapLayout, RoadmapOptions } from './types.ts';

export * from './types.ts';
export * from './schedule.ts';
export { chainTo, inMiddle, partsOf, runOf, standingOf, startPlan, startTitle, timeLeft, waitedBy, waitsOutside, workLeft, type Crossing, type StartAsk, type StartPlan, type Standing } from './initiatives.ts';
export { cardGroup, countOf, epicStand, epicsOf, GROUP_WORD, GROUPS, looseOf, NO_COUNTS, sprintCounts, sumOf, yourKeys, type Counts, type EpicStand, type Group, type OpenGroup } from './groups.ts';
export { dayIn, dayNumber, dayText, finishWords, fit, isLate, isOpen, isQuiet, proofWords, quietFor, shortDay, toneOf } from './common.ts';
export { hoursText, loadBand, loadFacts, loadWordsAt, type LoadBand, type LoadColumn } from './load.ts';
export { milestonesOf, neededBy, undatedOf, waitLines, type WaitLine } from './plan.ts';
export { hueName, isUndated, laneFacts, landsWords, nameOf, OUTCOME_HUES, outcomeLanes, outcomePath, spanOf, type OutcomeBar, type OutcomeLane, type OutcomePath, type PathStop, type Span } from './outcomes.ts';
export { layoutPath, stopWords } from './path.ts';
export { flowKind, flowPlan, layoutFlow, type FlowCard, type FlowLane, type FlowPlan } from './flow.ts';
export { pastEdge, roadmapWindow } from './timeline.ts';
export { byState, HOUR, laneLabel, laneScale, minutesText, runLane, type LaneMark, type LaneRun, type LaneRunState, type RunLaneLayout, type RunMoment, type RunMomentKind, type RunPiece } from './run-lane.ts';

/** The path when the reader follows one initiative, the flow of waits, or else the timeline. A view that still names lanes draws the timeline. */
export function layoutRoadmap(data: RoadmapData, opts: RoadmapOptions): RoadmapLayout {
  // The Schedule and Ranked draw the builders' schedule when it was read; with none they draw the timeline.
  if ((opts.look === 'schedule' || opts.look === 'ranked') && opts.schedule) return layoutSchedule(opts.schedule, opts.look);
  return opts.look === 'path' ? layoutPath(data, opts.toward) : opts.look === 'flow' ? layoutFlow(data) : layoutTimeline(data);
}
export { ROADMAP_FIXTURE } from './fixture.ts';
export { SCHEDULE_FIXTURE } from './schedule-fixture.ts';
export { layoutSchedule } from './schedule-layout.ts';
