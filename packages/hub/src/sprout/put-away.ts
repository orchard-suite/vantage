/**
 * When a builder's conversation is put away on its machine. The hub knows
 * what its item needs next and the machine does not, so the hub decides:
 * a message that starts a turn on an item tells the host to keep the
 * conversation in view (`hold`), and the hub says it is through (`settle`)
 * once the item closed, waits on something, or asks its person. An item
 * whose builder starts again keeps its conversation where it is.
 *
 * Two things must hold: the item is through, and the builder rests. Either
 * may come last, so the hub looks when an item changes and when a turn
 * ends, and the net every few minutes looks at every one still in view.
 * The person's own list on the hub follows the same rule (tidy.ts).
 */
import type { AppContext } from '../context.ts';
import { CANNOT_GO_ON } from '../tracking/facts.ts';
import { SHARED_HOST } from './hosts.ts';
import { lock, put } from './hosted-row.ts';

/** Where to look: the builders of these items, one conversation, or, with neither, every one a host keeps in view. */
type Look = { readonly items: readonly string[] } | { readonly conversation: string };

/** Tells the hosts of resting builders that the hub is through with their conversations, where it is. */
export async function putAway(ctx: AppContext, orgId: string, look?: Look): Promise<void> {
  if (look && 'items' in look && !look.items.length) return;
  const [only, of] = !look ? ['', []] : 'items' in look ? ['and c.item_id = any($2::text[])', [look.items]] : ['and c.id = $2', [look.conversation]];
  // Few passes touch an item with a builder at rest, so that is read first, and what the item waits on only for those.
  const resting = await ctx.db.query<{ id: string; item_id: string }>(
    `select c.id, c.item_id from sprout_conversations c join sprout_hosted h on h.conversation_id = c.id
      where c.org_id = $1 ${only} and h.in_view and c.works = 'start' and c.host <> '${SHARED_HOST}' and h.turn is null and h.held is null
        and not exists (select 1 from sprout_queue q where q.conversation_id = c.id and q.state in ('queued', 'taken'))`,
    [orgId, ...of],
  );
  if (!resting.length) return;
  const through = new Set((await ctx.db.query<{ id: string }>(`select i.id from items i where i.id = any($1::text[]) and (i.class in ('done', 'parked') or ${CANNOT_GO_ON})`, [resting.map((r) => r.item_id)])).map((r) => r.id));
  for (const r of resting) if (through.has(r.item_id)) await settleHosted(ctx, r.id);
}

/** The hub is through with a resting conversation until it sends to it again: its host may put it away where its person sees it. A host that never kept one in view for the hub (`hold`) is told nothing. */
async function settleHosted(ctx: AppContext, conversationId: string): Promise<void> {
  await ctx.db.transaction(async (tx) => {
    const at = await lock(tx, conversationId, ctx.config.SPROUT_HOSTED_PER_PERSON);
    if (!at?.in_view || at.session === null || at.turn !== null || at.held !== null) return;
    await put(tx, at, { do: 'settle', conversation: at.id });
  });
}
