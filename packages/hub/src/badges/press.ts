/**
 * Pressing prestige (VAN-5101). The count never starts over, and the gold
 * stays in the badge's history: a press opens the next round, whose bronze
 * is the gold it was pressed on. Only the person presses it, by their own
 * hand (did.ts): the press is a row, so nothing presses twice.
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { badRequest, conflict } from '../http.ts';
import { judge } from './judge.ts';
import { badgeHub, badgeOf } from './read.ts';
import { settle } from './settle.ts';

export async function pressPrestige(ctx: AppContext, p: Principal, id: string, round: number): Promise<void> {
  const badge = badgeOf.get(id);
  if (!badge?.climb) throw badRequest('this badge ends at gold');
  if ((await badgeHub(ctx.db, p.orgId)).state !== 'on') throw conflict('badges are not on here');
  await ctx.db.transaction(async (tx) => {
    const gold = await tx.query('select 1 from badge_awards where user_id = $1 and badge = $2 and round = $3 and level = 3 for update', [p.userId, id, round - 1]);
    if (!gold.length) throw conflict(`${badge.name} is not at gold yet`);
    await tx.query('insert into badge_presses (org_id, user_id, badge, round) values ($1, $2, $3, $4) on conflict do nothing', [p.orgId, p.userId, id, round]);
  });
  // The new round's first level is theirs at once, and what the press completes among the badges about badges.
  await judge(ctx.db, p.orgId, p.userId);
  await settle(ctx.db, p.orgId, false);
  // They pressed it and see it: the star is no news to them.
  await ctx.db.query('update badge_awards set told_at = now() where user_id = $1 and badge = $2 and round = $3 and told_at is null', [p.userId, id, round]);
}

/** Puts badges first on a person's page, in their order; each one they hold, and no more than fit. */
export async function pickBadges(ctx: AppContext, p: Principal, ids: readonly string[], most: number): Promise<void> {
  const held = new Set([
    ...(await ctx.db.query<{ badge: string }>('select distinct badge from badge_awards where user_id = $1 and badge = any($2::text[])', [p.userId, [...ids]])).map((r) => r.badge),
    ...((await ctx.db.query('select 1 from badge_founders where org_id = $1 and user_id = $2 and given_at is not null', [p.orgId, p.userId])).length ? ['founding-member'] : []),
  ]);
  const picks = [...new Set(ids)];
  if (picks.length > most) throw badRequest(`up to ${most} badges stand first`);
  const missing = picks.find((id) => !held.has(id));
  if (missing) throw badRequest(`you do not hold ${missing}`);
  await ctx.db.query('update badge_people set picks = $2 where user_id = $1', [p.userId, picks]);
}
