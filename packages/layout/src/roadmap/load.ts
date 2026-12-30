/**
 * A team's load as its lane draws it (VAN-3050): a column for each week the
 * scale shows, as tall as the week's hours, against a line at the hours the
 * team states. A column past the line is over. The page and the export
 * place from here, so they agree.
 */
import { dayNumber, shortDay, WEEK } from './common.ts';
import type { TeamLoad } from './types.ts';

/** One week's column: its days, and its heights as shares of the band. */
export interface LoadColumn {
  readonly from: number;
  /** The day after its last one drawn. */
  readonly to: number;
  readonly need: number;
  readonly here: number;
  readonly over: boolean;
  readonly text: string;
  readonly title: string;
}

export interface LoadBand {
  readonly columns: readonly LoadColumn[];
  /** Where the stated hours stand, as a share of the band. */
  readonly line?: number;
}

/** Hours to the half hour, as a person says them: 25½, ½, 3. */
export function hoursText(h: number): string {
  const half = Math.round(h * 2) / 2;
  const whole = Math.floor(half);
  return half - whole ? `${whole || ''}½` : String(whole);
}

/** The weeks of a load the scale shows; the tallest of them, or the stated hours with a little room over them, fills the band. */
export function loadBand(load: TeamLoad, start: number, end: number): LoadBand {
  const shown = load.weeks.map((w) => ({ w, from: dayNumber(w.from) })).filter((x) => x.from < end && x.from + WEEK > start);
  const top = Math.max(load.hours !== undefined ? load.hours * 1.25 : 0, ...shown.map((x) => x.w.need), 0.5);
  const columns = shown.map(({ w, from }) => ({
    from: Math.max(from, start),
    to: Math.min(from + WEEK, end),
    need: w.need / top,
    here: w.here / top,
    over: w.over,
    text: `${hoursText(w.need)} h`,
    title: `${load.name}, week of ${shortDay(w.from)}: ${hoursText(w.need)}${load.hours !== undefined ? ` of ${hoursText(load.hours)}` : ''} hours${w.over ? `, over by ${hoursText(w.need - load.hours!)}` : ''}${w.here < w.need ? `; ${hoursText(w.here)} of them drawn here` : ''}`,
  }));
  return { columns, ...(load.hours !== undefined ? { line: load.hours / top } : {}) };
}

/** How far up the band a week's hours are written, as a share: on top of its column, or over the line where the words would cross it. `room` is the words' height as a share. */
export const loadWordsAt = (column: LoadColumn, line: number | undefined, room: number): number => (line !== undefined && column.need < line && column.need + room > line ? line : column.need);

/** A load in a few words, for a lane's head: the hours a week, and how many weeks pass them. */
export function loadFacts(load: TeamLoad): string {
  if (load.hours === undefined) return 'states no hours a week';
  const over = load.weeks.filter((w) => w.over).length;
  return over ? `over ${hoursText(load.hours)} h a week in ${over} week${over === 1 ? '' : 's'}` : `within ${hoursText(load.hours)} h a week`;
}
