/**
 * Badges for whoever runs the hub (VAN-5102), in People and agents:
 * whether they are on, how many people hold each one, never who, and
 * Founding Member, which only a Platform admin gives, by their own hand.
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { adminBadges, type AdminBadges } from '../badges/admin.ts';
import { ownHand } from '../badges/did.ts';
import { foundersOf, type Founders } from '../badges/founders.ts';
import { overrides } from '../roles.ts';

export interface AdminBadgesModel {
  readonly badges: AdminBadges;
  /** A Platform admin's alone: who holds the founding badge, and who waits for it. */
  readonly founders?: Founders;
  /** The reader may turn badges on and off, and give the founding badge. */
  readonly acts: boolean;
}

export async function adminBadgesModel(ctx: AppContext, p: Principal): Promise<AdminBadgesModel> {
  const platform = overrides(p);
  const [badges, founders] = await Promise.all([adminBadges(ctx.dbRead, p.orgId), platform ? foundersOf(ctx.dbRead, p.orgId) : undefined]);
  return { badges, ...(founders ? { founders } : {}), acts: platform && ownHand(p) };
}
