/**
 * One lane of runs in a React page (VAN-5059 point 8): the drawer the
 * Builders look uses, mounted here, so Today, Builders, an item, and the
 * Runs widget draw a run with the same code.
 */
import { useLayoutEffect, useRef, useState } from 'react';
import { laneScale, runLane, type LaneMark, type LaneRun, type RunLaneLayout } from '@vantage/layout/run-lane';
import { drawRunLane } from '../../../viewer/src/run-lane.ts';

export function RunLane({ lane, width, bind, cls, yours }: { readonly lane: RunLaneLayout; readonly width: number; readonly bind?: (el: HTMLElement, mark: LaneMark) => void; readonly cls?: string; readonly yours?: boolean }) {
  const host = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    host.current?.replaceChildren(drawRunLane(lane, { width, ...(bind ? { bind } : {}), ...(cls ? { cls } : {}), ...(yours ? { yours } : {}) }));
  }, [lane, width, bind, cls, yours]);
  return <div ref={host} className="rl-host" />;
}

/** The lane across the room it is given, from `from` to `to`, laid out again when that room changes; what its rows do not hold opens under them at a press. */
export function RunLaneFit({ runs, from, to, cls, yours }: { readonly runs: readonly LaneRun[]; readonly from: string; readonly to: string; readonly cls?: string; readonly yours?: boolean }) {
  const box = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  const [whole, setWhole] = useState(false);
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    setWidth(el.clientWidth);
    if (typeof ResizeObserver === 'undefined') return;
    const watch = new ResizeObserver(() => setWidth(el.clientWidth));
    watch.observe(el);
    return () => watch.disconnect();
  }, []);
  const lane = width ? runLane(runs, laneScale(from, to, width), whole ? Infinity : undefined, width) : undefined;
  return <div ref={box} className="rl-fit">{lane ? <RunLane lane={lane} width={width} {...(cls ? { cls } : {})} {...(yours ? { yours } : {})} /> : null}{lane?.rest.length ? <button type="button" className="rl-rest" onClick={() => setWhole(true)}>{lane.rest.length} more</button> : null}</div>;
}
