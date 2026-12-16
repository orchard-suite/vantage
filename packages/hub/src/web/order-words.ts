/** How an order reads to a person (VAN-5049), pure so the app and the hub share it. */
import type { OrderMove } from '../tracking/order.ts';

/** Whose move, in words a person reads. */
export const MOVE_WORD: Readonly<Record<OrderMove, string>> = { run: 'an agent works it', machine: 'waits on your machine', person: 'waits on you', proof: 'waits on proof' };

/** The tone of a move: an agent working it, or the hub reading its proof, is fine; anything that waits on the person is theirs to look at. */
export const MOVE_TONE: Readonly<Record<OrderMove, 'ok' | 'warn'>> = { run: 'ok', machine: 'warn', person: 'warn', proof: 'ok' };

/** How many goals of an order closed, in words. */
export const goalsText = (g: { readonly done: number; readonly total: number }): string => (g.total ? `${g.done} of ${g.total} goal${g.total === 1 ? '' : 's'} done` : 'no goals yet');
