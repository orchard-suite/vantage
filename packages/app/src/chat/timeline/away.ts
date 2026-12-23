/**
 * A turn its person sent to the background (ORC-0071 point 6), as the
 * conversation shows it: one turn, between a line that says what its card
 * let it take and a line that says why it ended. It ends when it is done,
 * when it spent its money or its steps, or when it needed its person: a
 * question it could not ask shows as the step that failed, and its answer
 * says what it needs.
 */
import type { Background } from '../../../../hub/src/sprout/contract.ts';
import type { Conversation, Turn } from '../state/conversation.ts';

/** The tools that wait on the person, which a turn in the background is refused. */
const ASKS: ReadonlySet<string> = new Set(['AskUserQuestion', 'ExitPlanMode', 'mcp__sprout__request_secret']);

/** Money as a person reads it: `$4.20`. */
export const dollars = (n: number): string => `$${n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

/** What the card let the turn take. */
export const awayCard = (card: Background): string => `In the background, up to ${dollars(card.usd)} and ${card.steps} ${card.steps === 1 ? 'step' : 'steps'}`;

/** Why the background turn ended, once it has. */
export function awayEnd(conversation: Pick<Conversation, 'entries'>, turn: Turn): string | undefined {
  const card = turn.background;
  const ended = turn.ended;
  if (!card || !ended) return undefined;
  if (ended.limit === 'cost') return `Stopped in the background: it spent its ${dollars(card.usd)}`;
  if (ended.limit === 'steps') return `Stopped in the background: it took its ${card.steps} steps`;
  if (ended.limit === 'allowance') return 'Stopped in the background: it reached the spending limit for the model';
  if (ended.outcome === 'stopped') return 'Stopped in the background';
  if (ended.outcome === 'failed') return 'Ended in the background: it failed';
  const asked = conversation.entries.some((e) => e.kind === 'tool' && e.turn === turn.id && ASKS.has(e.name) && e.ended?.error === true);
  return asked ? 'Ended in the background: it needs you' : 'Finished in the background';
}
