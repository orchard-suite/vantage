/**
 * A person's own word in a run that spent its budget (ORC-0069 point 3):
 * told to go on where it runs, it has the same again, and the hub's
 * question on its item, whether it may spend more, is answered with it.
 * The word is in the queue first, so the check finds the run at work and
 * wakes it no second time.
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { itemTransaction } from '../tracking/feed.ts';
import { answerRetry } from '../tracking/retry.ts';
import { actorOf } from '../tracking/write.ts';
import { renewIfSpent } from './run-budget.ts';
import type { ConversationRow } from './store.ts';

/** Gives the run its budget again where it spent it; nothing for any other conversation. */
export async function goesOn(ctx: AppContext, p: Principal, row: ConversationRow): Promise<void> {
  const itemId = row.item_id;
  if (row.works !== 'start' || !itemId) return;
  await itemTransaction(ctx.db, async (tx) => {
    if (await renewIfSpent(tx, itemId)) await answerRetry(tx, row.org_id, itemId, actorOf(p));
  });
}
