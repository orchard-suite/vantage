/** How an order reads to a person (VAN-5049), pure so the app and the hub share it. */
import type { OrderMove } from '../tracking/order.ts';
import type { GoalLane } from './order-page.ts';

/** Whose move, in words a person reads. */
export const MOVE_WORD: Readonly<Record<OrderMove, string>> = { run: 'an agent works it', machine: 'waits on your machine', person: 'waits on you', proof: 'waits on proof', held: 'paused by a limit' };

/** Whose move, as the short chip on a row of orders in motion. */
export const MOVE_CHIP: Readonly<Record<OrderMove, string>> = { run: 'Building', machine: 'Your machine', person: 'Asks you', proof: 'Built', held: 'Paused' };

/** The tone of a move: an agent working it, or the hub reading its proof, is fine; anything that waits on the person is theirs to look at. */
export const MOVE_TONE: Readonly<Record<OrderMove, 'ok' | 'warn'>> = { run: 'ok', machine: 'warn', person: 'warn', proof: 'ok', held: 'warn' };

/** How many items of an order closed, in words. */
export const goalsText = (g: { readonly done: number; readonly total: number }): string => (g.total ? `${g.done} of ${g.total} item${g.total === 1 ? '' : 's'} done` : 'no items yet');

/** An item's lane, in words that follow its count in a tile. */
export const LANE_WORD: Readonly<Record<GoalLane, string>> = { done: 'done', yours: 'waiting on you', working: 'being built', proof: 'built, waiting on a release', others: 'waiting on someone else' };

/** One way to change an order's course, in the words its page says before and as it acts. */
export interface ActWords {
  readonly button: string;
  /** What it does, in a few words, under the button. */
  readonly short: string;
  /** The question the open form asks. */
  readonly ask: string;
  /** What happens, in full, before the person confirms. */
  readonly does: string;
  readonly confirm: string;
  /** It changes nothing for good: its confirm is the quiet primary, not a warning. */
  readonly calm: boolean;
}

/** An order's move by where it stands and where it goes. */
export const actKey = (from: string, to: string): string => `${from}>${to}`;

/** The order kind's moves a person makes (order.vantage.yaml), each in words that say what it does. */
export const ACT_WORDS: Readonly<Record<string, ActWords>> = {
  [actKey('open', 'held')]: { button: 'Pause', short: 'Nothing new starts until you say go', ask: 'Pause this order?', does: 'No new item starts until you let it through. Work already under way keeps going, and nothing is lost.', confirm: 'Pause the order', calm: true },
  [actKey('open', 'stopped')]: { button: 'Stop', short: 'It ends here. Finished work stays.', ask: 'Stop this order?', does: 'The order ends, and no item starts again. Items keep the work already done, and you can start it again later.', confirm: 'Stop the order', calm: false },
  [actKey('held', 'open')]: { button: 'Let it through', short: 'Its items start again', ask: 'Let this order through?', does: 'The hub carries it again and starts its next item.', confirm: 'Let it through', calm: true },
  [actKey('held', 'stopped')]: { button: 'Stop', short: 'It ends here. Finished work stays.', ask: 'Stop this order?', does: 'The order ends, and no item starts again. Items keep the work already done, and you can start it again later.', confirm: 'Stop the order', calm: false },
  [actKey('stopped', 'open')]: { button: 'Start again', short: 'The hub carries it again', ask: 'Start this order again?', does: 'The hub carries it again and starts the next item that is ready.', confirm: 'Start it again', calm: true },
};
