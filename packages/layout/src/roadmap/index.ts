/** A roadmap view's picture, placed from the items the hub answers, in the look the reader picked (VAN-3036). */
import { layoutLanes } from './lanes.ts';
import { layoutPath } from './path.ts';
import { layoutTimeline } from './timeline.ts';
import type { RoadmapData, RoadmapLayout, RoadmapOptions } from './types.ts';

export * from './types.ts';
export { dayNumber, isLate, isOpen, isQuiet, shortDay } from './common.ts';

export function layoutRoadmap(data: RoadmapData, opts: RoadmapOptions): RoadmapLayout {
  switch (opts.look) {
    case 'lanes':
      return layoutLanes(data, opts);
    case 'timeline':
      return layoutTimeline(data);
    case 'path':
      return layoutPath(data);
  }
}
export { ROADMAP_FIXTURE } from './fixture.ts';
