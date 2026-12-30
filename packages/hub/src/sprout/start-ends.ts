/**
 * What a person's stop does to the conversations a Start opened. One whose
 * builder has not come ends for good, so its host never takes the item up
 * later and the next Start opens a new one. One whose builder works has its
 * turn interrupted, as Stop in the conversation itself does, so nothing says
 * it is at work once its person stopped it.
 */
import type { AppContext } from '../context.ts';
import type { Appended } from '../tracking/notify-items.ts';
import { inHand, runOfChat } from './chat-step.ts';
import { endConversation, type Ending } from './end-conversation.ts';
import { interruptHosted } from './hosted.ts';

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

/** Interrupts the builder's conversation of each run these events stopped. A failure is logged, and never undoes the stop. */
export async function interruptStopped(ctx: AppContext, appended: readonly Appended[]): Promise<void> {
  for (const { data, after } of appended) {
    if (data.type !== 'released' || data.how !== 'stopped' || !data.run) continue;
    try {
      const chats = await ctx.db.query<{ id: string }>(`select c.id from sprout_conversations c where c.org_id = $1 and c.item_id = $2 and c.works = 'start' and ${runOfChat('$3::text')}`, [after.orgId, after.id, data.run]);
      for (const c of chats) await interruptHosted(ctx, c.id);
    } catch (err) {
      ctx.log.error('run.stop.interrupt', { run: data.run, error: err as Error });
    }
  }
}
