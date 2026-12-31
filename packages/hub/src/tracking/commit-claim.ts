/**
 * A commit claims for its session the moment it is made (VAN-5035). A
 * session tells the hub each commit it makes, long before one lands, so an
 * item it names that nobody holds is claimed for that session then: the
 * item shows as building, and its builder counts as at work (VAN-3172),
 * while the work goes on. It is the session's own claim, held to every
 * rule one has; where a rule refuses it, the item stays as it is and the
 * landing claims it (commits.ts).
 */
import { namedKeys } from '@vantage/connectors';
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { HttpError } from '../http.ts';
import { findItem } from './access.ts';
import { codesOf } from './keys.ts';
import { claimHolds, type MadeCommit } from './liveness.ts';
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
      if (item.class === 'done' || item.class === 'parked' || item.holders.length) continue;
      if (item.claim && (await claimHolds(ctx.db, p.orgId, item.claim))) continue;
      await claim(ctx, p, item.key, undefined, undefined);
      claimed.push(item.key);
    } catch (err) {
      // The commit is kept whatever becomes of the claim.
      if (err instanceof HttpError) ctx.log.info('commit.claim.refused', { item: key, run: p.run, why: err.message });
      else ctx.log.warn('commit.claim.failed', { item: key, run: p.run, error: err as Error });
    }
  }
  return claimed;
}
