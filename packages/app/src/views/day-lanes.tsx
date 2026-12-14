/**
 * Your day's two lanes of the hub's own work (VAN-5057 point 2): Asks, a
 * diamond in its lane's color at the minute each ask that still waits came
 * to the person; and Agents, a bar for each of their agents' runs from its
 * start to its end, or to now while it works, overlapping runs stacked.
 * Each mark says what it is on hover and opens the ask in the Inbox or the
 * run's page on a press.
 */
import type { CSSProperties } from 'react';
import type { Activity } from '../../../hub/src/day/activity.ts';
import type { Beside } from './day-plot.ts';
import { DAY_MIN } from './day-plot.ts';

const pct = (m: number): string => `${((m / DAY_MIN) * 100).toFixed(4)}%`;
/** A run's row on the agents' lane, in pixels. */
export const RUN_ROW = 18;

const RUN_WORD: Readonly<Record<NonNullable<Activity['run']>, string>> = { working: 'working', waiting: 'waiting on you', stopped: 'stopped before it finished', finished: 'finished' };
const LANE_WORD: Readonly<Record<NonNullable<Activity['lane']>, string>> = { approve: 'Approve', answer: 'Answer', decide: 'Decide', do: 'Do' };

/** The hover a mark shows, and the words a reader hears. */
export type Tipped = (text: string) => {
  readonly 'aria-label': string;
  readonly onPointerEnter: (e: { currentTarget: HTMLElement }) => void;
  readonly onPointerLeave: () => void;
  readonly onFocus: (e: { currentTarget: HTMLElement }) => void;
  readonly onBlur: () => void;
};

export function AskMarks({ b, tip, clock }: { readonly b: Beside; readonly tip: Tipped; readonly clock: (at: string) => string }) {
  return (
    <>
      {b.asks.map(({ a, at }) => (
        <a key={a.id} className={`dd-ask dl-${a.lane ?? 'do'}`} href={a.href} style={{ left: pct(at) }} {...tip(`${LANE_WORD[a.lane ?? 'do']}: ${a.key ? `${a.key} ` : ''}${a.title}, came at ${clock(a.at)}`)}>
          <i />
        </a>
      ))}
    </>
  );
}

export function RunBars({ b, tip, span }: { readonly b: Beside; readonly tip: Tipped; readonly span: (from: string, to: string) => string }) {
  return (
    <>
      {b.runs.map(({ a, from, to, row }) => (
        <a key={a.id} className={`dd-run dr-${a.run ?? 'finished'}`} href={a.href} style={{ left: pct(from), width: `max(6px, ${pct(Math.max(to - from, 1))})`, top: 4 + row * RUN_ROW } as CSSProperties} {...tip(`${a.title}${a.key ? ` on ${a.key}` : ''}, ${RUN_WORD[a.run ?? 'finished']}, ${span(a.at, a.end ?? a.at)}`)}>
          <i />
          <span aria-hidden="true">{a.title}</span>
        </a>
      ))}
    </>
  );
}
