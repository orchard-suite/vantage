/**
 * Whoever starts or reopens an item's work takes it (VAN-3136). Under way
 * means someone is on it, so a move out of where work starts, or out of
 * done, into a state whose kind draws a `work stops` move out of it makes
 * the mover hold it: a person holds it, and an agent's run claims it,
 * unless another run's claim holds. A send back or an answer takes
 * nothing, as the worker may still be on it. A module's own app takes
 * nothing.
 */
import type { Principal } from '../auth/principal.ts';
import { runOf } from '../auth/principal.ts';
import type { Db } from '../db/db.ts';
import type { KindDef } from './kinds.ts';
import { CLAIM_MINUTES, type EventData, type ItemState } from './state.ts';
import { claimHolds } from './liveness.ts';
import { claimedBy } from './fence.ts';
import { stopsIn } from './worked.ts';

/** The hold or claim a move from `s` into `to` makes for its mover; none when it takes nothing. */
export async function takeOn(tx: Db, p: Principal, def: KindDef, s: ItemState, to: string): Promise<EventData[]> {
  if ((s.class !== 'not-started' && s.class !== 'done') || !stopsIn(def, to) || p.module || p.rule) return [];
  if (!p.agent) return s.holders.includes(p.userId) ? [] : [{ type: 'held', userId: p.userId }];
  if (s.claim && (claimedBy(s.claim, p) || (await claimHolds(tx, p.orgId, s.claim)))) return [];
  return [{ type: 'claimed', userId: p.userId, until: new Date(Date.now() + CLAIM_MINUTES * 60_000).toISOString(), agentId: p.agent.id, run: runOf(p) }];
}
