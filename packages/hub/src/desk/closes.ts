/**
 * How shipped work nobody closed is closed from the Inbox (VAN-3117,
 * VAN-5044 point 3): the move its reader may make to done with no more
 * than a note. An item with no such move is never offered a close.
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { findReadable, reachOf, type Found } from '../tracking/access.ts';
import { membersOf, openMoves, type MoveOption } from '../tracking/gate.ts';

/** The reason a close from the batch keeps on the item: what the hub knows, and that its owner closed it. */
export const CLOSED_AS_SHIPPED = 'Everything made for it went out in a release, and nothing on it says work is left. Closed from Upkeep.';

/** The reader's move that closes the item, when it needs nothing but a note. */
export async function closeMove(ctx: AppContext, f: Found): Promise<MoveOption | undefined> {
  const def = f.kind.definition;
  return openMoves(def, f.item, f.caller, await membersOf(ctx.dbRead, f.item.orgId, def)).find((m) => m.toClass === 'done' && m.needs.every((n) => n.split('|').includes('note')));
}

/** The keys among these the reader can close so. */
export async function closable(ctx: AppContext, p: Principal, keys: readonly string[]): Promise<Set<string>> {
  if (!keys.length) return new Set();
  const reach = await reachOf(ctx, p);
  const found = await Promise.all(keys.map(async (key) => {
    const f = await findReadable(ctx, p, key, reach);
    // A request read in public is closed by its team, never from its reader's Inbox.
    return !f.publicly && (await closeMove(ctx, f)) ? [key] : [];
  }));
  return new Set(found.flat());
}
