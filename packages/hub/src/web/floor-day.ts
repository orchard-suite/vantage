/**
 * The day on the Agents page (VAN-5044 point 5): each of today's runs as a
 * bar from its start to the last time the hub heard it, on one line of
 * time from the first start to now, in the estate's time zone. A run that
 * stopped before it finished ends in a tail to when its claim ended.
 */
import { instantOf, wallOf } from '../day.ts';
import type { FloorRun, FloorState } from '../floor/read.ts';
import { agentName, runHref, shortWhen } from '../floor/words.ts';

/** One run's lane: where its bar starts and ends, and its tail, as shares of the line. */
export interface DayRow {
  readonly id: string;
  readonly href: string;
  readonly key?: string;
  readonly title: string;
  readonly state: FloorState;
  readonly from: number;
  readonly to: number;
  /** Where a stopped run's tail ends: when its claim ended. */
  readonly tail?: number;
  /** The bar in words, for its title and a reader that cannot see it. */
  readonly words: string;
}

export interface DayLine {
  /** Each hour mark on the line, at its share, in the estate's words. */
  readonly ticks: readonly { readonly at: number; readonly label: string }[];
  readonly rows: readonly DayRow[];
}

const HOUR = 3_600_000;
/** The most lanes the line draws; the rest are on the agents' pages. */
export const DAY_ROWS = 60;
const share = (at: number, t0: number, t1: number): number => Math.round(Math.min(1, Math.max(0, (at - t0) / (t1 - t0))) * 10_000) / 10_000;
const hourWords = (wall: number): string => {
  const h = new Date(wall).getUTCHours();
  return `${h % 12 || 12} ${h < 12 ? 'AM' : 'PM'}`;
};

/** Today's runs on one line from the first start (on the hour) to now; null when none ran today. */
export function dayLine(runs: readonly FloorRun[], today: Date, now: number): DayLine | null {
  const shown = runs.filter((r) => r.state === 'working' || Date.parse(r.heard) >= today.getTime()).sort((a, b) => a.started.localeCompare(b.started)).slice(0, DAY_ROWS);
  if (!shown.length) return null;
  const first = Math.max(today.getTime(), Math.min(...shown.map((r) => Date.parse(r.started))));
  // The line starts on the hour of the first start, an hour before now at the latest.
  const w0 = Math.floor(wallOf(Math.min(first, now - HOUR)).getTime() / HOUR) * HOUR;
  const t0 = Math.max(today.getTime(), instantOf(w0).getTime());
  const t1 = now;
  const span = (t1 - t0) / HOUR;
  const step = [1, 2, 3, 4, 6].find((s) => span / s <= 8) ?? 6;
  const ticks: { at: number; label: string }[] = [];
  for (let w = Math.ceil(wallOf(t0).getTime() / (step * HOUR)) * step * HOUR; ; w += step * HOUR) {
    const at = instantOf(w).getTime();
    if (at > t1) break;
    ticks.push({ at: share(at, t0, t1), label: hourWords(w) });
  }
  const rows = shown.map((r): DayRow => {
    const start = Math.max(t0, Date.parse(r.started));
    const end = r.state === 'working' ? t1 : Math.max(start, Date.parse(r.heard));
    const stop = r.stop ? Date.parse(r.stop.at) : 0;
    const title = r.item?.title ?? r.name;
    const how = r.state === 'working' ? 'working now' : r.state === 'stopped' ? `stopped${r.stop ? ` at ${shortWhen(r.stop.at)}` : ''}` : 'finished';
    return {
      id: r.id,
      href: runHref(r.id),
      ...(r.item ? { key: r.item.key } : {}),
      title,
      state: r.state,
      from: share(start, t0, t1),
      to: share(end, t0, t1),
      ...(r.state === 'stopped' && stop > end ? { tail: share(stop, t0, t1) } : {}),
      words: `${agentName(r.agent)} on ${r.item?.key ?? title}, ${shortWhen(r.started)} to ${r.state === 'working' ? 'now' : shortWhen(r.heard)}, ${how}`,
    };
  });
  return { ticks, rows };
}
