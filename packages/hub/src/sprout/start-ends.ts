/**
 * Ends the conversations a Start opened on items no run took up yet: a
 * person stopped the start before its builder came. Each ends for good, so
 * its host never takes the item up later and the next Start opens a new
 * one.
 */
import type { AppContext } from '../context.ts';
import { inHand } from './chat-step.ts';
import { endConversation, type Ending } from './end-conversation.ts';

/** Ends each one on these items, and answers how many. One whose item a live claim holds is left to the claim's own end. */
export async function endStarts(ctx: AppContext, orgId: string, itemIds: readonly string[]): Promise<number> {
  const rows = await ctx.db.query<Ending>(
    `select c.id, c.user_id, h.turn from sprout_conversations c join sprout_hosted h on h.conversation_id = c.id join items i on i.id = c.item_id
      where c.org_id = $1 and c.item_id = any($2::text[]) and c.works = 'start' and ${inHand()} and (i.claim_until is null or i.claim_until <= now())`,
    [orgId, itemIds],
  );
  for (const r of rows) await endConversation(ctx, orgId, r);
  return rows.length;
}
