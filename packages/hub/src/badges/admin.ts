/**
 * What admins see of badges (VAN-5102): whether they are on here, and how
 * many people hold each one. Never who, and never one person's counts: a
 * person's badges are on their own page, once they have seen them first.
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { auditRow } from '../audit.ts';
import type { Db } from '../db/db.ts';
import { maybe } from '../db/db.ts';
import { WORK_CHANNEL } from '../db/tell.ts';
import { ACROSS, BADGES, PARTS, type Part } from './catalog.ts';
import { FIRSTS } from './firsts.ts';
import { isMetal } from './ladder.ts';
import type { BadgeState } from './read.ts';
import { artOf, pinOf, type BadgeArt } from './shown.ts';
import { doesOf } from './words.ts';

export interface AdminBadge {
  readonly art: BadgeArt;
  readonly does: string;
  /** How many people hold each level of the first round; one number for one earned once. */
  readonly holders: readonly number[];
}
export interface AdminBadges {
  readonly state: BadgeState;
  readonly openedAt?: string;
  readonly people: number;
  /** People whose badges still wait to be worked out. */
  readonly waiting: number;
  readonly parts: readonly { readonly part: Part; readonly badges: readonly AdminBadge[] }[];
  readonly firsts: readonly AdminBadge[];
}

export async function adminBadges(db: Db, orgId: string): Promise<AdminBadges> {
  const [org, rows, waiting] = await Promise.all([
    maybe<{ state: BadgeState; opened_at: Date | null; people: number }>(db, 'select state, opened_at, people from badge_orgs where org_id = $1', [orgId]),
    db.query<{ badge: string; level: number; holders: number }>('select badge, level, holders from badge_holders where org_id = $1 and round = 0', [orgId]),
    maybe<{ n: number }>(db, 'select count(*)::int as n from badge_people b join users u on u.id = b.user_id where b.org_id = $1 and b.wanted_at is not null and u.disabled_at is null', [orgId]),
  ]);
  const held = new Map(rows.map((r) => [`${r.badge} ${r.level}`, r.holders]));
  const of = (id: string, levels: number): number[] => Array.from({ length: levels }, (_, i) => held.get(`${id} ${i + 1}`) ?? 0);
  return {
    state: org?.state ?? 'off',
    ...(org?.opened_at ? { openedAt: org.opened_at.toISOString() } : {}),
    people: org?.people ?? 0,
    waiting: waiting?.n ?? 0,
    parts: [...PARTS, ACROSS].map((part) => ({ part: part as Part, badges: BADGES.filter((b) => b.part === part && !b.retired).map((b) => ({ art: artOf(b, isMetal(b) ? 3 : 1, 0), does: doesOf(b), holders: of(b.id, isMetal(b) ? 3 : 1) })) })),
    firsts: FIRSTS.map((f) => ({ art: pinOf(f, true), does: f.does, holders: of(f.id, 1) })),
  };
}

/** Turns badges on, off, or to practice. Turning them on the first time reads everything again from the start, and names the first here once all of it is in; after that, on is on. */
export async function setBadgeState(ctx: AppContext, p: Principal, to: 'off' | 'practice' | 'on'): Promise<void> {
  await ctx.db.transaction(async (tx) => {
    const now = await maybe<{ state: BadgeState; opened: boolean }>(tx, 'select state, opened_at is not null as opened from badge_orgs where org_id = $1 for update', [p.orgId]);
    const next: BadgeState = to === 'on' && !now?.opened ? 'opening' : to;
    if (now?.state === next || (now?.state === 'on' && to === 'on')) return;
    await tx.query('insert into badge_orgs (org_id, state) values ($1, $2) on conflict (org_id) do update set state = excluded.state', [p.orgId, next]);
    // Whoever is here is read whole before anyone is judged.
    if (next === 'opening') await tx.query('update badge_people set wanted_at = coalesce(wanted_at, now()), full_at = null where org_id = $1', [p.orgId]);
    await auditRow(tx, { orgId: p.orgId, who: p.userId, what: 'badges.state', surface: p.surface, target: 'badges', details: { from: now?.state ?? null, to } });
  });
  ctx.db.tell(WORK_CHANNEL, 'badges');
}
