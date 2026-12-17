/**
 * A run as the one lane of runs draws it (VAN-5059 point 8): from its start
 * to its end, or to now while it works, cut to the window the page shows,
 * with how it stands. Today, Builders, and an item read a run through this,
 * so a run spans the same on each.
 */
import type { LaneRun } from '@vantage/layout/core';
import type { FloorRun } from './read.ts';
import { runHref } from './words.ts';

/** The window a page shows, in milliseconds. */
export interface LaneWindow {
  readonly start: number;
  readonly end: number;
}

/** The run's span in the window, or none when it falls outside it. */
export function laneRunOf(r: FloorRun, w: LaneWindow, now: number = Date.now()): LaneRun | null {
  const end = Math.min(w.end, now);
  const from = Math.max(Date.parse(r.started), w.start);
  // A run that stopped ends at its last act, not when its session was last heard or marked stopped.
  const to = r.state === 'working' ? end : Math.min(Date.parse(r.state === 'stopped' ? (r.last?.at ?? r.ended ?? r.started) : (r.ended ?? r.heard)), w.end);
  if (from >= w.end || to < w.start) return null;
  const state = r.state === 'working' ? (r.waits ? 'waiting' : 'working') : r.state;
  return { id: `run:${r.id}`, title: r.agent.name, ...(r.item ? { key: r.item.key } : {}), href: runHref(r.id), state, start: new Date(from).toISOString(), end: new Date(Math.max(from, to)).toISOString() };
}
