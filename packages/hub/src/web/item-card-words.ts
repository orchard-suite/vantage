/**
 * The words an item's one card says the same way in every state
 * (VAN-5084): a count as a word, a place in a row as a word, and the names
 * of the acts a person says another way than the work type does.
 */
import type { ConversationState } from '../sprout/contract.ts';
import type { RunOutcome } from '../tracking/run-shape.ts';

const COUNTS = ['No', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Eleven', 'Twelve'] as const;
const PLACES = ['', 'first', 'second', 'third', 'fourth', 'fifth', 'sixth', 'seventh', 'eighth', 'ninth', 'tenth'] as const;

/** A count that opens a sentence: "Two", and digits past twelve. */
export const num = (n: number): string => COUNTS[n] ?? String(n);

/** A place in a row: "second", and "try 11" reads as "11th". */
export const nth = (n: number): string => PLACES[n] ?? `${n}th`;

export const plural = (n: number, one: string): string => `${n} ${one}${n === 1 ? '' : 's'}`;

export const WORDS = {
  /** Out of a done state, back into the work. */
  again: 'Open it again',
  /** Out of a parked state, back onto the road. */
  back: 'Bring it back',
  duplicate: 'It is a duplicate',
  conversation: 'Open the conversation',
  /** How a run's try ended, after "The agent's second try". */
  ended: { done: 'finished', failed: 'stopped before it finished', waiting: 'stopped to ask', aborted: 'was stopped', budget: 'stopped. It ran out of budget' } satisfies Record<RunOutcome, string>,
  /** Where Sprout's work on the item stands, said to its person. */
  talk: { working: 'Sprout is at work now.', waiting: 'Sprout waits on your reply.', done: 'Its work is open, between turns.', failed: 'Its last turn failed.' } satisfies Record<ConversationState, string>,
} as const;
