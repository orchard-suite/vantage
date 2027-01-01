/**
 * A commit claims for its session the moment it is made (VAN-5035). A
 * session tells the hub each commit it makes, long before one lands, so an
 * item it names that nobody holds is claimed for that session then: the
 * item shows as building, and its builder counts as at work (VAN-3172),
 * while the work goes on. It is the session's own claim, held to every
 * rule one has; where a rule refuses it, the item stays as it is and the
 * landing claims it (commits.ts). The commit also starts the item, where
 * nobody did: its builder never moves it (hub-start.ts).
 */
import { namedKeys } from '@vantage/connectors';
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { HttpError } from '../http.ts';
import { findItem } from './access.ts';
import { codesOf } from './keys.ts';
import { appendOn, claimHolds, type MadeCommit } from './liveness.ts';
import { claimedBy } from './fence.ts';
import { itemTransaction } from './feed.ts';
import { hubStart } from './hub-start.ts';
import type { Appended } from './notify-items.ts';
import { HUB } from './store.ts';
import { tellReworked } from './worked.ts';
import { claim } from './work.ts';

/** Claims each open item these commits name that nobody holds, for the session that made them; answers the keys it claimed. */
export async function claimMade(ctx: AppContext, p: Principal & { readonly run: string }, made: readonly MadeCommit[]): Promise<string[]> {
  if (!p.agent) return [];
  const named = [...new Set(made.flatMap((m) => namedKeys({ message: m.message }).work))];
  if (!named.length) return [];
  const codes = await codesOf(ctx.db, p.orgId);
  const claimed: string[] = [];
  for (const key of named.filter((k) => codes.has(k.slice(0, k.lastIndexOf('-'))))) {
    try {
      const { item } = await findItem(ctx, p, key);
      if (item.class === 'done' || item.class === 'parked') continue;
      const held = !!item.claim && claimedBy(item.claim, p) && (await claimHolds(ctx.db, p.orgId, item.claim));
      if (!held && (item.holders.length || (item.claim && (await claimHolds(ctx.db, p.orgId, item.claim))))) continue;
      if (!held) {
        await claim(ctx, p, item.key, undefined, undefined);
        claimed.push(item.key);
      }
      if (item.class === 'not-started') await startMade(ctx, p.orgId, item.id);
    } catch (err) {
      // The commit is kept whatever becomes of the claim.
      if (err instanceof HttpError) ctx.log.info('commit.claim.refused', { item: key, run: p.run, why: err.message });
      else ctx.log.warn('commit.claim.failed', { item: key, run: p.run, error: err as Error });
    }
  }
  return claimed;
}

/** Puts an item a commit was made for under way, where its claim did not. */
async function startMade(ctx: AppContext, orgId: string, itemId: string): Promise<void> {
  const told: Appended[] = [];
  await itemTransaction(ctx.db, (tx) => appendOn(tx, orgId, itemId, HUB, (s, def) => hubStart(tx, def, s), (s) => `${s.key} is under way: a commit was made for it`, told));
  await tellReworked(ctx, told);
}
