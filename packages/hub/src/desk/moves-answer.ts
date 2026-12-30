/** What `GET /items/:item/moves` answers: the moves open to a reader now, or one of them with the inputs its form asks for. */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { findReadable } from '../tracking/access.ts';
import { membersOf, openMoves } from '../tracking/gate.ts';
import { groundOf } from '../tracking/ground.ts';
import { refuseStart } from '../tracking/seen.ts';
import { startAnswer, startsWork } from '../tracking/start.ts';
import { actorOf } from '../tracking/write.ts';
import { needsOf } from './needs.ts';

export async function movesAnswer(ctx: AppContext, p: Principal, ref: string, to: string | undefined) {
  const f = await findReadable(ctx, p, ref);
  const members = await membersOf(ctx.db, p.orgId, f.kind.definition);
  const open = openMoves(f.kind.definition, f.item, f.caller, members);
  if (to) {
    // What a form is filled in with is the whole item's, so a reader of the public view gets the move alone (VAN-3155).
    const ask = !f.publicly && open.some((m) => m.to === to) ? await needsOf(ctx, f, to, members, await groundOf(ctx, f.item)) : undefined;
    return { item: f.item.key, title: f.item.title, state: f.item.state, moves: open.filter((m) => m.to === to), ...(ask ? { ask } : {}) };
  }
  // A page about to start it says where it was read: the start is refused here, before it asks anything.
  await refuseStart(ctx.db, p, actorOf(p), f.item);
  const start = !f.publicly && startsWork(f) ? { start: await startAnswer(ctx, p, f) } : {};
  return { item: f.item.key, state: f.item.state, moves: open, ...start };
}
