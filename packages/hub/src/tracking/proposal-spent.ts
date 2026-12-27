/** The worker's half of VAN-3177: an open proposal with nothing left to accept leaves its owner's Inbox without them. */
import type { AppContext } from '../context.ts';
import { personPrincipal } from '../models/desk.ts';
import { itemTransaction } from './feed.ts';
import { readChanges } from './proposal.ts';
import { ALREADY_SO, openProposals, soNow, standing, withdraw } from './proposal-settle.ts';

/**
 * Withdraws each open proposal with nothing left to accept: every change
 * is already so, or can no longer be made (its work shipped, dropped, or
 * was discarded). The worker's pass runs it over the proposals that name
 * the items that moved, or over every open one. Each change is read as
 * the proposal's owner reads it, before the transaction, since the reading
 * uses the hub's own pool. A change the reader may not see, and a change
 * of a space's setup, never counts as over. Answers how many it withdrew.
 */
export async function closeSpent(ctx: AppContext, itemIds: readonly string[] | undefined): Promise<number> {
  let n = 0;
  for (const id of await openProposals(ctx.db, itemIds)) {
    const at = await standing(ctx.db, id, false);
    const reader = at && (at.s.owner?.kind === 'user' ? at.s.owner.id : at.s.askerId);
    const p = reader ? await personPrincipal(ctx.db, reader) : undefined;
    if (!at || !p) continue;
    const { gone } = await readChanges(ctx, p, at.block);
    const so = await soNow(ctx.db, at.s.orgId, at.block.changes);
    const over = gone.filter((g) => !g.unsure && !so.has(g.id));
    if (so.size + over.length < at.block.changes.length) continue;
    const note = over.length ? `nothing in it is left to accept (VAN-3177): ${over.map((g) => `${g.id}, ${g.why}`).join('; ')}${so.size ? `; the rest is already so` : ''}` : ALREADY_SO;
    await itemTransaction(ctx.db, async (tx) => {
      const now = await standing(tx, id, true);
      // Changed since it was read: the change is in the feed, and the next pass reads it again.
      if (!now || now.s.bodyId !== at.s.bodyId) return;
      await withdraw(tx, now, note);
      n++;
    });
  }
  return n;
}
