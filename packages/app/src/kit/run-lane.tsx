/**
 * One lane of runs in a React page (VAN-5059 point 8): the drawer the
 * Builders look uses, mounted here, so Today, Builders, an item, and the
 * Runs widget draw a run with the same code.
 */
import { useLayoutEffect, useRef, useState } from 'react';
import { laneScale, runLane, type LaneMark, type LaneRun, type RunLaneLayout } from '@vantage/layout/run-lane';
import { drawRunLane } from '../../../viewer/src/run-lane.ts';

export function RunLane({ lane, width, bind, cls }: { readonly lane: RunLaneLayout; readonly width: number; readonly bind?: (el: HTMLElement, mark: LaneMark) => void; readonly cls?: string }) {
  const host = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    host.current?.replaceChildren(drawRunLane(lane, { width, ...(bind ? { bind } : {}), ...(cls ? { cls } : {}) }));
  }, [lane, width, bind, cls]);
  return <div ref={host} className="rl-host" />;
}

/** The lane across the room it is given, from `from` to `to`, laid out again when that room changes. */
export function RunLaneFit({ runs, from, to, cls }: { readonly runs: readonly LaneRun[]; readonly from: string; readonly to: string; readonly cls?: string }) {
  const box = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    setWidth(el.clientWidth);
    if (typeof ResizeObserver === 'undefined') return;
    const watch = new ResizeObserver(() => setWidth(el.clientWidth));
    watch.observe(el);
    return () => watch.disconnect();
  }, []);
  return <div ref={box} className="rl-fit">{width ? <RunLane lane={runLane(runs, laneScale(from, to, width))} width={width} {...(cls ? { cls } : {})} /> : null}</div>;
}
