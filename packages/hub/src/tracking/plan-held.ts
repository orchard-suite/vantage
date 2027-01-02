/**
 * What an open answer holds in a plan that started by itself (VAN-3211).
 * Its check proposed changes, and its person has not answered them: each
 * item a change touches waits for that answer, and everything else in the
 * plan goes on. What waits on a held item waits for it as for any other.
 * Read from the open changes each time, so either answer lets go at once.
 */
import type { Db } from '../db/db.ts';
import { openRefresh } from './plan-refresh.ts';
import type { Change } from './proposal.ts';
import type { ItemState } from './state.ts';

/** The keys of the items a check's changes touch; its order of the plan touches none. */
export const touched = (changes: readonly Change[]): ReadonlySet<string> =>
  new Set(changes.flatMap((c) => [...('item' in c ? [c.item] : []), ...(c.do === 'merge' ? [c.into] : [])].map((k) => k.trim().toUpperCase())));

/** The keys of a plan's items that wait for an answer to its check; none for a plan a person started. */
export async function reviewHolds(db: Db, plan: Pick<ItemState, 'orgId' | 'key' | 'auto' | 'class'> | undefined): Promise<ReadonlySet<string>> {
  if (!plan?.auto?.ran || plan.class !== 'in-progress') return new Set();
  const open = await openRefresh(db, plan.orgId, plan.key);
  return open ? touched(open.block.changes) : new Set();
}
