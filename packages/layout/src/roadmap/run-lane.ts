/**
 * One lane of runs (VAN-5059 point 8): each run a bar from its start to its
 * end, colored by how it stands, the unfinished first, packed into a few
 * rows with the rest counted. Today's day, each builder on Builders, and an
 * item's runs place their runs here, so a run reads the same on each, and
 * one drawer draws them. The caller says where an instant falls, in pixels:
 * Today's hours are not all the same width.
 */
import { RULES } from '../style.ts';

/** How a run stands: at work, waiting on its person, stopped before it finished, or done. */
export type LaneRunState = 'working' | 'waiting' | 'stopped' | 'finished';

/** A run as the lane draws it: its span, as instants, and how it stands. */
export interface LaneRun {
  readonly id: string;
  /** Its agent, or its job's template. */
  readonly title: string;
  /** The item it held, by key. */
  readonly key?: string;
  /** Its own page. */
  readonly href?: string;
  readonly state: LaneRunState;
  readonly start: string;
  readonly end: string;
}

/** One bar: its run, where it sits in pixels, its row, and what it says to a reader that cannot see it. */
export interface LaneMark {
  readonly run: LaneRun;
  readonly left: number;
  readonly width: number;
  readonly row: number;
  readonly label: string;
  /** Wide enough to show its title. */
  readonly titled: boolean;
}

export interface RunLaneLayout {
  readonly marks: readonly LaneMark[];
  /** The rows drawn, at least one. */
  readonly rows: number;
  /** Runs left out past the last row. */
  readonly more: number;
  /** The lane's height in pixels. */
  readonly height: number;
}

const STATE_WORD: Readonly<Record<LaneRunState, string>> = { working: 'working', waiting: 'waits on its person', stopped: 'stopped before it finished', finished: 'done' };

/** A run in words: its agent, its item, and how it stands. */
export const laneLabel = (r: LaneRun): string => `${r.title}${r.key ? ` on ${r.key}` : ''}, ${STATE_WORD[r.state]}`;

/** Places runs on one lane: `x` turns an instant into pixels; `rows` caps the rows drawn. */
export function runLane(runs: readonly LaneRun[], x: (at: string) => number, rows: number = RULES.roadmap.runLane.rows): RunLaneLayout {
  const k = RULES.roadmap.runLane;
  const done = (r: LaneRun): number => (r.state === 'finished' ? 1 : 0);
  const spans = [...runs]
    .sort((p, q) => done(p) - done(q) || p.start.localeCompare(q.start) || p.id.localeCompare(q.id))
    .map((run) => {
      const left = x(run.start);
      return { run, left, right: Math.max(left + k.min, x(run.end)) };
    });
  const ends: number[] = [];
  const placed = spans.map((s) => {
    let row = ends.findIndex((e) => e <= s.left - k.gap);
    if (row < 0) row = ends.push(0) - 1;
    ends[row] = s.right;
    return { ...s, row };
  });
  const marks = placed.filter((s) => s.row < rows).map((s): LaneMark => ({ run: s.run, left: s.left, width: s.right - s.left, row: s.row, label: laneLabel(s.run), titled: s.right - s.left > k.title }));
  const drawn = Math.max(1, Math.min(ends.length, rows));
  return { marks, rows: drawn, more: placed.length - marks.length, height: drawn * k.row + 2 * k.pad };
}

/** A straight scale from `from` to `to` across `width` pixels, for a lane whose hours are all alike. */
export function laneScale(from: string, to: string, width: number): (at: string) => number {
  const a = Date.parse(from);
  const span = Math.max(1, Date.parse(to) - a);
  return (at) => Math.min(width, Math.max(0, ((Date.parse(at) - a) / span) * width));
}
