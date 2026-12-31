/**
 * The words an item's one card says the same way in every state
 * (VAN-5084): a count as a word, a place in a row as a word, and the names
 * of the acts a person says another way than the work type does.
 */
import type { RunOutcome } from '../tracking/run-shape.ts';

const COUNTS = ['No', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Eleven', 'Twelve'] as const;
const PLACES = ['', 'first', 'second', 'third', 'fourth', 'fifth', 'sixth', 'seventh', 'eighth', 'ninth', 'tenth'] as const;

/** A count that opens a sentence: "Two", and digits past twelve. */
export const num = (n: number): string => COUNTS[n] ?? String(n);

/** A place in a row: "second", and "try 11" reads as "11th". */
export const nth = (n: number): string => PLACES[n] ?? `${n}th`;

export const plural = (n: number, one: string): string => `${n} ${one}${n === 1 ? '' : 's'}`;

/** The button that starts everything in an item's way, in order. `own` says the item itself is one of them. */
export const chainLabel = (n: number, own: boolean): string => (own ? (n === 2 ? 'Start both, in order' : `Start all ${n}, in order`) : n === 1 ? 'Start what it waits on' : `Start the ${num(n).toLowerCase()} it waits on`);

export const WORDS = {
  /** Start past what it waits on. */
  anyway: 'Start this one anyway',
  /** Start it now, though it is in line and would start by itself. */
  ahead: 'Start ahead of its turn',
  /** Start work that landed already: the builder proves each open line first. */
  check: 'Check it for me',
  /** Start work that landed already, for what it still lacks. */
  more: 'Build more',
  /** What a press on Build more says to the builder. */
  moreSaid: 'There is more to build than what has landed.',
  /** Start it alone, out of a plan nobody has run. */
  alone: 'Start only this one',
  /** Out of a done state, back into the work. */
  again: 'Open it again',
  /** Out of a parked state, back onto the road. */
  back: 'Bring it back',
  duplicate: 'It is a duplicate',
  conversation: 'Open the conversation',
  /** A builder at work: a look is offered, and nothing waits on one. */
  watch: 'Watch it work',
  on: 'A builder is on it. You can move on.',
  /** Under it, on the item's page, and in a chat, where the chat itself is what stays free. */
  away: 'It works in the background. Your Inbox tells you if it needs you, and when it is done.',
  awayInChat: 'It works in the background, and this chat stays free. Your Inbox tells you if it needs you, and when it is done.',
  /** How a run's try ended, after "The agent's second try". */
  ended: { done: 'finished', failed: 'stopped before it finished', waiting: 'stopped to ask', aborted: 'was stopped', budget: 'stopped. It ran out of budget' } satisfies Record<RunOutcome, string>,
} as const;
