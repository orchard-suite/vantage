/** A roadmap view's picture, placed from the items the hub answers (VAN-3036): one timeline of its outcomes, or one outcome as its path (VAN-3125). */
import { layoutPath } from './path.ts';
import { layoutTimeline } from './timeline.ts';
import type { RoadmapData, RoadmapLayout, RoadmapOptions } from './types.ts';

export * from './types.ts';
export { dayNumber, dayText, finishWords, fit, isLate, isOpen, isQuiet, proofWords, quietFor, shortDay, toneOf } from './common.ts';
export { milestonesOf, undatedOf, waitLines, type WaitLine } from './plan.ts';
export { hueName, isUndated, laneFacts, landsWords, nameOf, OUTCOME_HUES, outcomeLanes, outcomePath, spanOf, type OutcomeBar, type OutcomeLane, type OutcomePath, type PathStop, type Span } from './outcomes.ts';
export { layoutPath, stopWords } from './path.ts';
export { roadmapWindow } from './timeline.ts';

/** The path when the reader follows one outcome; else the timeline. A view that still names lanes draws the timeline. */
export function layoutRoadmap(data: RoadmapData, opts: RoadmapOptions): RoadmapLayout {
  return opts.look === 'path' ? layoutPath(data, opts.toward) : layoutTimeline(data);
}
export { ROADMAP_FIXTURE } from './fixture.ts';
