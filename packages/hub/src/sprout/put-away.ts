/**
 * When a builder's conversation is put away on its machine. The hub knows
 * what its item needs next and the machine does not, so the hub decides:
 * a message that starts a turn on an item tells the host to keep the
 * conversation in view (`hold`), and the hub says it is through (`settle`)
 * once the item closed, waits on something, or asks its person. An item
 * whose builder starts again keeps its conversation where it is.
 */
import type { AppContext } from '../context.ts';
import { WAITS } from '../tracking/facts.ts';
import { SHARED_HOST } from './hosts.ts';
import { settleHosted } from './hosted.ts';

/** Tells the hosts of the resting builders of these items that the hub is through with their conversations, where it is. */
export async function putAway(ctx: AppContext, orgId: string, itemIds: readonly string[]): Promise<void> {
  if (!itemIds.length) return;
  const rows = await ctx.db.query<{ id: string }>(
    `select c.id from sprout_conversations c join sprout_hosted h on h.conversation_id = c.id join items i on i.id = c.item_id
      where c.org_id = $1 and c.item_id = any($2::text[]) and c.works = 'start' and c.host <> '${SHARED_HOST}' and h.turn is null and h.held is null
        and not exists (select 1 from sprout_queue q where q.conversation_id = c.id and q.state in ('queued', 'taken'))
        and (i.class in ('done', 'parked') or jsonb_array_length(i.questions) > 0 or ${WAITS})`,
    [orgId, itemIds],
  );
  for (const r of rows) await settleHosted(ctx, r.id);
}
