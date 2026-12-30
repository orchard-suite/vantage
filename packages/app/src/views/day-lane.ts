/**
 * What every lane of Your day shares: the ribbon's axis and clocks as a
 * lane reads them, how a mark says what it opens, and the room words take,
 * so a label is drawn only where nothing covers it. Each lane is a file of
 * its own (`day-calendar.tsx`, `day-comms.tsx`, `day-calls.tsx`,
 * `day-work.tsx`, `day-made.tsx`, `day-agents.tsx`), drawn by a plain call
 * and not as a component, so the ribbon knows every mark before it draws
 * the card one of them opens.
 */
import { RULES } from '@vantage/layout/style';
import type { Activity } from '../../../hub/src/day/activity.ts';
import { pinsOf, type Pin } from './day-axis.ts';

/** What a mark carries: what it opens, and the words its tip and a reader say. A `loose` one opens things that have a mark of their own. */
export type MarkOf = (id: string, items: readonly Activity[], label: string, loose?: 'loose') => Record<string, unknown>;

export interface LaneIn {
  readonly x: (m: number) => number;
  readonly min: (at: string) => number;
  /** Now, in minutes and as an instant, on today alone. */
  readonly nowAt: number | undefined;
  readonly now: string | undefined;
  readonly width: number;
  readonly mark: MarkOf;
  readonly clock: (at: string) => string;
  /** The day of an instant, as a person says it: Dec 1. */
  readonly date: (at: string) => string;
  /** The day of the week of an instant: Mon. */
  readonly weekday: (at: string) => string;
  /** Whether an instant came before the day began. */
  readonly early: (at: string) => boolean;
  /** Colleagues' photos by photo id; a missing one draws initials. */
  readonly photos: ReadonlyMap<string, string | null>;
}

export const px = (n: number): string => `${Math.round(n)}px`;

/** The room a label's words take, its padding with them, in pixels. */
export const wide = (words: string): number => words.length * RULES.roadmap.runLane.char + 8;

/** A stretch of a row, in pixels. */
export interface Room {
  readonly l: number;
  readonly r: number;
}
/** Whether a stretch is clear of every one already taken. */
export const clear = (taken: readonly Room[], l: number, r: number): boolean => taken.every((t) => t.r <= l || t.l >= r);

/** The first row with room for a stretch, which it then takes; `from` is the first it may use, and none past `most` rows is made. */
export function takeRow(rows: Room[][], l: number, r: number, from = 0, most = Infinity): number | undefined {
  for (let k = from; k < Math.max(rows.length, from); k++)
    if (clear((rows[k] ??= []), l, r)) {
      rows[k]!.push({ l, r });
      return k;
    }
  if (rows.length >= most) return undefined;
  rows.push([{ l, r }]);
  return rows.length - 1;
}

/** A pin's room, its count beside its icon, so pins never cover each other. */
const PIN_ROOM = 42;
/** How far a pin keeps from the day's start and from now, so it is drawn whole and in what has happened. */
const PIN_BACK = 21;

/** A lane's pins on the ribbon's axis, whole and none of them past now. */
export const pinsOn = (things: readonly Activity[], kindOf: (a: Activity) => string, l: LaneIn): Pin[] =>
  pinsOf(things.map((a) => ({ a, x: Math.max(PIN_BACK, l.x(l.min(a.at))) })), kindOf, PIN_ROOM, l.nowAt !== undefined ? l.x(l.nowAt) - PIN_BACK : undefined);

/** From the first of a mark's things to its last, in time order. */
export const between = (items: readonly Activity[], l: Pick<LaneIn, 'clock'>): string => `${l.clock(items[0]!.at)} to ${l.clock(items.at(-1)!.at)}`;
