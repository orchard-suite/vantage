/**
 * Founding Member (VAN-5101): the one badge that is given, never earned.
 * A Platform admin gives it, by their own hand and with a reason, and each
 * act is audited. One written for later shows only to the admins who may
 * give it. It is left out of every count and share, and an admin may close
 * the list for good.
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { auditRow } from '../audit.ts';
import { maybe, type Db } from '../db/db.ts';
import { channelName } from '../db/db.ts';
import { conflict, notFound } from '../http.ts';
import { labelOf, people } from '../shared/facts.ts';
import { PERSON_CHANNEL_PREFIX } from '../tracking/store.ts';

export interface Founder {
  readonly id: string;
  readonly name: string;
  /** What they did, which stands under the badge. */
  readonly words: string;
  /** What a saved one waits for; nothing for one ready to give. */
  readonly waits?: string;
  readonly savedBy: string;
  readonly givenBy?: string;
  readonly givenAt?: string;
}
export interface Founders {
  readonly given: readonly Founder[];
  /** Written, and not given yet: only the admins who may give them read these. */
  readonly saved: readonly Founder[];
  readonly closed?: string;
}

export async function foundersOf(db: Db, orgId: string): Promise<Founders> {
  const [rows, org, who] = await Promise.all([
    db.query<{ user_id: string; words: string; waits_for: string; saved_by: string; given_by: string | null; given_at: Date | null }>('select user_id, words, waits_for, saved_by, given_by, given_at from badge_founders where org_id = $1 order by given_at nulls last, saved_at', [orgId]),
    maybe<{ closed: Date | null }>(db, 'select founders_closed_at as closed from badge_orgs where org_id = $1', [orgId]),
    people(db, orgId),
  ]);
  const name = (id: string): string => {
    const x = who.byId.get(id);
    return x ? (x.displayName ?? labelOf(x)) : 'someone who left';
  };
  const all = rows.map((r) => ({ id: r.user_id, name: name(r.user_id), words: r.words, savedBy: name(r.saved_by), ...(r.waits_for && !r.given_at ? { waits: r.waits_for } : {}), ...(r.given_at ? { givenBy: name(r.given_by ?? r.saved_by), givenAt: r.given_at.toISOString() } : {}) }));
  return { given: all.filter((f) => f.givenAt), saved: all.filter((f) => !f.givenAt), ...(org?.closed ? { closed: org.closed.toISOString() } : {}) };
}

async function open(tx: Db, orgId: string): Promise<void> {
  const org = await maybe<{ closed: boolean }>(tx, 'select founders_closed_at is not null as closed from badge_orgs where org_id = $1 for update', [orgId]);
  if (org?.closed) throw conflict('the list of founding members is closed for good');
}

const note = (tx: Db, p: Principal, what: string, target: string, details: Record<string, unknown> = {}): Promise<unknown> => auditRow(tx, { orgId: p.orgId, who: p.userId, what, surface: p.surface, target, details });

/** Writes one person's words, for now or for later; the words of one already given may be mended, and nobody else reads the change as news. */
export async function saveFounder(ctx: AppContext, p: Principal, userId: string, words: string, waits = ''): Promise<void> {
  if (!(await people(ctx.db, p.orgId)).byId.has(userId)) throw notFound('person');
  await ctx.db.transaction(async (tx) => {
    await open(tx, p.orgId);
    await tx.query('insert into badge_founders (org_id, user_id, words, waits_for, saved_by) values ($1, $2, $3, $4, $5) on conflict (org_id, user_id) do update set words = excluded.words, waits_for = excluded.waits_for', [p.orgId, userId, words, waits, p.userId]);
    await note(tx, p, 'badge.founder.save', `user:${userId}`);
  });
}

/** Gives the badge to people whose words are written. */
export async function giveFounders(ctx: AppContext, p: Principal, ids: readonly string[]): Promise<void> {
  const given = await ctx.db.transaction(async (tx) => {
    await open(tx, p.orgId);
    const rows = await tx.query<{ user_id: string }>('update badge_founders set given_by = $3, given_at = now(), told_at = null where org_id = $1 and user_id = any($2::text[]) and given_at is null returning user_id', [p.orgId, [...ids], p.userId]);
    for (const r of rows) await note(tx, p, 'badge.founder.give', `user:${r.user_id}`);
    return rows;
  });
  for (const r of given) await ctx.db.notify(channelName(PERSON_CHANNEL_PREFIX, r.user_id), '{"badges":true}');
}

/** Takes it back, or takes a saved one off the list. */
export async function withdrawFounder(ctx: AppContext, p: Principal, userId: string): Promise<void> {
  await ctx.db.transaction(async (tx) => {
    const rows = await tx.query('delete from badge_founders where org_id = $1 and user_id = $2 returning 1', [p.orgId, userId]);
    if (!rows.length) throw notFound('founding member');
    await tx.query("update badge_people set picks = array_remove(picks, 'founding-member') where user_id = $1", [userId]);
    await note(tx, p, 'badge.founder.withdraw', `user:${userId}`);
  });
}

/** Closes the list for good: no one is added after it, and what is saved and not given goes. */
export async function closeFounders(ctx: AppContext, p: Principal): Promise<void> {
  await ctx.db.transaction(async (tx) => {
    await open(tx, p.orgId);
    await tx.query('delete from badge_founders where org_id = $1 and given_at is null', [p.orgId]);
    await tx.query('update badge_orgs set founders_closed_at = now() where org_id = $1', [p.orgId]);
    await note(tx, p, 'badge.founders.close', 'badges');
  });
}
