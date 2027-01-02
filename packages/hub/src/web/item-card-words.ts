/**
 * The words an item's one card says the same way in every state
 * (VAN-5084): a count as a word, a place in a row as a word, and the names
 * of the acts a person says another way than the work type does.
 */
import { whenText } from '../day.ts';
import { ordinal } from '../text/ordinal.ts';
import type { ItemFacts } from './item-acts.ts';
import type { QuestionCard } from '../tracking/questions.ts';
import type { RunOutcome } from '../tracking/run-shape.ts';

const COUNTS = ['No', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Eleven', 'Twelve'] as const;
const PLACES = ['', 'first', 'second', 'third', 'fourth', 'fifth', 'sixth', 'seventh', 'eighth', 'ninth', 'tenth'] as const;

/** A count that opens a sentence: "Two", and digits past twelve. */
export const num = (n: number): string => COUNTS[n] ?? String(n);

/** A place in a row: "second", and digits past ten: "31st". */
export const nth = (n: number): string => PLACES[n] ?? ordinal(n);

/** What several open asks come to: the answers they need, and the steps. */
export function asksOf(cards: readonly QuestionCard[]): string {
  const steps = cards.reduce((n, q) => n + (q.step ? (q.steps?.length ?? 1) : 0), 0);
  const answers = cards.filter((q) => !q.step).length;
  return [...(answers ? [answers === 1 ? 'an answer' : `${num(answers).toLowerCase()} answers`] : []), ...(steps ? [steps === 1 ? 'a step' : `${num(steps).toLowerCase()} steps`] : [])].join(' and ');
}

export const plural = (n: number, one: string): string => `${n} ${one}${n === 1 ? '' : 's'}`;

/** The button that starts everything in an item's way, in order. `own` says the item itself is one of them. */
export const chainLabel = (n: number, own: boolean): string => (own ? (n === 2 ? 'Start both, in order' : `Start all ${n}, in order`) : n === 1 ? 'Start what it waits on' : `Start the ${num(n).toLowerCase()} it waits on`);

/** A moment as a sentence says it: today's by its clock alone. */
export const since = (at: string): string => whenText(at).replace(/^today, /, '');
export const on = (day: string): string => (/^(today|yesterday|tomorrow)$/.test(day) ? day : `on ${day}`);
/** When something ended, as a sentence says it: a near day with its clock, any other by its day alone. */
export const ended = (at: string): string => {
  const [, day = '', clock = ''] = /^(.*), (\d+:\d+ [AP]M)/.exec(whenText(at)) ?? [];
  return on(day) === day ? `${day} at ${clock}` : on(day);
};

/** Where the shaping stands with Sprout, in a sentence or two: what it does, or what the reader does next. */
export function shapes(open: NonNullable<ItemFacts['sprout']>['open']): string {
  const then = 'Once the design is written, you approve it to build.';
  if (!open) return 'Sprout drafts the design with you. Then you approve it to build.';
  const a = open.answered;
  const got = a?.pick ? `You chose "${a.pick}". ` : a ? 'Its question is answered. ' : '';
  if (a && !a.heard) return `${got}Sprout has not picked it up yet: press Continue in Sprout.`;
  if (open.state === 'working') return `${got}Sprout is working on it now. ${then}`;
  if (open.state === 'waiting') return 'Sprout waits on your reply in the chat.';
  if (open.state === 'failed') return 'Sprout stopped on an error. Continue in Sprout to go on.';
  return `Sprout has stopped, and the chat waits for you. ${then}`;
}

export const WORDS = {
  /** Start past what it waits on. */
  anyway: 'Start this one anyway',
  /** Start work again past what it waits on, though it goes on by itself. */
  past: 'Start it anyway',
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
  /** Under it, until its own conversation says what it does now. */
  away: 'It works in the background. Your Inbox tells you if it needs you, and when it is done.',
  /** How a run's try ended, after "The agent's second try". */
  ended: { done: 'finished', failed: 'stopped before it finished', waiting: 'stopped to ask', aborted: 'was stopped', budget: 'stopped. It ran out of budget' } satisfies Record<RunOutcome, string>,
} as const;
