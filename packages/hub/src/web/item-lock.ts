/** An item's lock as its page says it (tracking/lock.ts): why it is locked, how far the agent is, and what the reader may do about it. */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import type { Found } from '../tracking/access.ts';
import { lockedWhile, lockOf, lockSays } from '../tracking/lock.ts';
import { buildsFor } from '../tracking/start.ts';

export interface ItemLock {
  /** Why, in one short sentence. */
  readonly head: string;
  /** How far the agent is, and what still lands. */
  readonly says: string;
  /** What the reader's one press does: ends the agent and starts the item, or only ends it; none where the reader may not. */
  readonly act?: 'start' | 'stop';
  /** The reader may change the item once it is free. */
  readonly edits?: true;
}

export async function itemLock(ctx: AppContext, p: Principal, f: Found): Promise<ItemLock | undefined> {
  const l = await lockOf(ctx.db, p.orgId, f.item.id);
  if (!l) return undefined;
  const author = f.caller.role === 'author' && !f.locked && !p.viewAs && !p.module;
  return { head: lockedWhile(l, l.planId === f.item.id), says: await lockSays(ctx.db, l), ...(author ? { act: l.why !== 'triage' && buildsFor(p, f) ? ('start' as const) : ('stop' as const), edits: true as const } : {}) };
}
