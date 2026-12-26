/**
 * Ends the conversations a Start opened on items no run took up yet: a
 * person stopped the start before its builder came. Each is stopped on its
 * host, what waits in it never runs, and it settles, so its host never
 * takes the item up later and the next Start opens a new one.
 */
import type { AppContext } from '../context.ts';
import { endHosted } from './hosted.ts';
import { changePlace } from './list.ts';
import { append } from './store.ts';

/** Ends each one on these items, and answers how many. One whose item a live claim holds is left to the claim's own end. */
export async function endStarts(ctx: AppContext, orgId: string, itemIds: readonly string[]): Promise<number> {
  const rows = await ctx.db.query<{ id: string; user_id: string; turn: string | null }>(
    `select c.id, c.user_id, h.turn from sprout_conversations c join sprout_hosted h on h.conversation_id = c.id join items i on i.id = c.item_id
      where c.org_id = $1 and c.item_id = any($2::text[]) and c.works = 'start' and c.settled_at is null and (i.claim_until is null or i.claim_until <= now())`,
    [orgId, itemIds],
  );
  for (const r of rows) {
    const owner = { orgId, userId: r.user_id };
    await endHosted(ctx.db, owner, [r.id]);
    const dropped = await ctx.db.transaction(async (tx) => {
      await tx.query("update sprout_hosted set state = 'closed', held = null, turn = null, away = false where conversation_id = $1", [r.id]);
      return tx.query<{ id: string }>("update sprout_queue set state = 'dropped' where conversation_id = $1 and state in ('queued', 'taken') returning id", [r.id]);
    });
    await append(ctx.db, r.id, [...(r.turn ? [{ kind: 'turn.ended' as const, turn: r.turn, outcome: 'stopped' as const, model: '', tokens: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 }, costUsd: 0, ms: 0 }] : []), ...dropped.map((q) => ({ kind: 'queue.dropped' as const, id: q.id })), { kind: 'opening', on: null }, { kind: 'state', state: 'done' }]);
    await changePlace(ctx.db, owner, r.id, { settled: true });
  }
  return rows.length;
}
