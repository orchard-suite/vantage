/**
 * Ends a conversation the hub itself opened, whether or not its host is
 * there to hear it: it is stopped on its host, what waits in it never
 * runs, and it settles, so its host never takes it up later.
 */
import type { AppContext } from '../context.ts';
import { endHosted } from './hosted.ts';
import { changePlace } from './list.ts';
import { append } from './store.ts';

/** One conversation to end, with the turn it is in, if one runs. */
export interface Ending {
  readonly id: string;
  readonly user_id: string;
  readonly turn: string | null;
}

export async function endConversation(ctx: AppContext, orgId: string, r: Ending): Promise<void> {
  const owner = { orgId, userId: r.user_id };
  await endHosted(ctx.db, owner, [r.id]);
  const dropped = await ctx.db.transaction(async (tx) => {
    await tx.query("update sprout_hosted set state = 'closed', held = null, turn = null, away = false where conversation_id = $1", [r.id]);
    return tx.query<{ id: string }>("update sprout_queue set state = 'dropped' where conversation_id = $1 and state in ('queued', 'taken') returning id", [r.id]);
  });
  await append(ctx.db, r.id, [...(r.turn ? [{ kind: 'turn.ended' as const, turn: r.turn, outcome: 'stopped' as const, model: '', tokens: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 }, costUsd: 0, ms: 0 }] : []), ...dropped.map((q) => ({ kind: 'queue.dropped' as const, id: q.id })), { kind: 'opening', on: null }, { kind: 'state', state: 'done' }]);
  await changePlace(ctx.db, owner, r.id, { settled: true });
}
