/**
 * The hub's pulse as the page holds it (VAN-5067 point 4): the whole
 * organization's activity as totals, on every person's stream, and the card
 * a press on it opens. Totals are for everyone; a name is only ever in a
 * card's line, and only for a reader who may open what it names (VAN-3081).
 */
import { z } from 'zod';

/** The graph in the top bar: this many bars, each this many minutes. */
export const BARS = 30;
export const BAR_MINUTES = 2;
/** The card's day: half hours. */
export const HALF_HOURS = 48;
/** Fewer people than this are left out: a small count says who. */
export const FEW_PEOPLE = 5;

/** What the top bar shows: the last hour's events, oldest first, and how many are at work. `people` is left out while they are few. */
export const HubPulseSchema = z.object({
  bars: z.array(z.number().int().nonnegative()).length(BARS),
  builders: z.number().int().nonnegative(),
  chats: z.number().int().nonnegative(),
  people: z.number().int().optional(),
});
export type HubPulseNow = z.output<typeof HubPulseSchema>;

/** One thing that just happened. `thing` is there only for a reader who may open it. */
export interface PulseLine {
  readonly at: string;
  readonly what: 'shipped' | 'started' | 'decided';
  /** An agent did it. */
  readonly builder: boolean;
  readonly thing?: { readonly key: string; readonly title: string; readonly href: string };
}

/** The card the pulse opens. */
export interface PulseCard {
  readonly now: HubPulseNow;
  /** Events in each half hour of the hub's day, midnight first; today's stop at the current one. */
  readonly today: readonly number[];
  readonly yesterday: readonly number[];
  /** What the day added up to so far. */
  readonly done: { readonly shipped: number; readonly decided: number; readonly answered: number };
  /** The newest first. */
  readonly just: readonly PulseLine[];
}
