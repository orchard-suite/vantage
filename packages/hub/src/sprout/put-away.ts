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
  // Few passes touch an item with a builder at rest, so that is read first, and what the item waits on only for those.
  const resting = await ctx.db.query<{ id: string; item_id: string }>(
    `select c.id, c.item_id from sprout_conversations c join sprout_hosted h on h.conversation_id = c.id
      where c.org_id = $1 and c.item_id = any($2::text[]) and c.works = 'start' and c.host <> '${SHARED_HOST}' and h.turn is null and h.held is null
        and not exists (select 1 from sprout_queue q where q.conversation_id = c.id and q.state in ('queued', 'taken'))`,
    [orgId, itemIds],
  );
  if (!resting.length) return;
  const through = new Set((await ctx.db.query<{ id: string }>(`select i.id from items i where i.id = any($1::text[]) and (i.class in ('done', 'parked') or jsonb_array_length(i.questions) > 0 or ${WAITS})`, [resting.map((r) => r.item_id)])).map((r) => r.id));
  for (const r of resting) if (through.has(r.item_id)) await settleHosted(ctx, r.id);
}
