/**
 * When tokens end (VAN-5048 point 4). A hub may set a default life for new
 * tokens; setting it also gives every live token that never ends an end
 * date, and tells each maker. An admin may set or clear one token's end
 * too, and its maker hears of it when it is not their own act. A token an
 * app's sign-in issued keeps its own short life, and is left alone.
 */
import type { AppContext } from '../context.ts';
import type { Db } from '../db/db.ts';
import type { Principal } from './principal.ts';
import { orgSetting, setOrgSetting } from '../org-settings.ts';
import { notifyPerson } from '../notify/notify.ts';
import { audit } from '../audit.ts';
import { who } from '../api/common.ts';
import { dayOf } from '../day.ts';
import { overrides } from '../roles.ts';

export const TOKEN_ENDS = 'tokens';
const DAY = 86_400_000;

export interface TokenEnds {
  /** How long a new token lives, in days; null when tokens never end unless their maker says so. */
  readonly days: number | null;
  /** Whether a job's token keeps no end when the default is set. */
  readonly keepJobs: boolean;
}

export async function tokenEnds(db: Db, orgId: string): Promise<TokenEnds> {
  const v = (await orgSetting(db, orgId, TOKEN_ENDS)) as Partial<TokenEnds> | undefined;
  return { days: typeof v?.days === 'number' ? v.days : null, keepJobs: v?.keepJobs === true };
}

/** The end a new token takes when its maker named none: the hub's default, or never. */
export async function defaultEnd(db: Db, orgId: string, now = Date.now()): Promise<Date | null> {
  const { days } = await tokenEnds(db, orgId);
  return days ? new Date(now + days * DAY) : null;
}

export interface EndsPlan {
  readonly days: number | null;
  readonly keepJobs: boolean;
  /** The day the tokens that never end take, as YYYY-MM-DD; absent when the default is cleared. */
  readonly ends?: string;
  /** Live tokens that never end and take the date. */
  readonly tokens: readonly { readonly id: string; readonly name: string; readonly maker: string; readonly job: boolean }[];
  /** Each maker told, with how many of their tokens take the date; never the admin who made the change. */
  readonly makers: readonly { readonly id: string; readonly label: string; readonly n: number }[];
  /** Job tokens left with no end, by name. */
  readonly kept: readonly string[];
}

/** What a default end would date, and whom it tells: every maker but `me`, who made the change. */
export async function endsPlan(db: Db, orgId: string, me: string, input: { readonly days: number | null; readonly keepJobs: boolean }, now = Date.now()): Promise<EndsPlan> {
  const rows = await db.query<{ id: string; name: string; user_id: string | null; label: string | null; job: boolean }>(
    `select t.id, t.name, t.user_id, coalesce(lower(u.email), u.subject) as label, coalesce(t.scope->>'reach' = 'installs', false) as job
       from tokens t left join users u on u.id = t.user_id
      where t.org_id = $1 and t.revoked_at is null and t.expires_at is null and t.grant_id is null order by t.created_at`,
    [orgId],
  );
  if (input.days === null) return { days: null, keepJobs: input.keepJobs, tokens: [], makers: [], kept: [] };
  const take = rows.filter((r) => !(input.keepJobs && r.job));
  const makers = new Map<string, { id: string; label: string; n: number }>();
  for (const r of take) if (r.user_id && r.user_id !== me) makers.set(r.user_id, { id: r.user_id, label: r.label ?? 'a person who left', n: (makers.get(r.user_id)?.n ?? 0) + 1 });
  return {
    days: input.days,
    keepJobs: input.keepJobs,
    ends: dayOf(new Date(now + input.days * DAY)),
    tokens: take.map((r) => ({ id: r.id, name: r.name, maker: r.label ?? 'a person who left', job: r.job })),
    makers: [...makers.values()],
    kept: rows.filter((r) => input.keepJobs && r.job).map((r) => r.name),
  };
}

/** Keeps the default, dates every token the plan names, and tells each maker once. */
export async function setTokenEnds(ctx: AppContext, p: Principal, input: { readonly days: number | null; readonly keepJobs: boolean }, now = Date.now()): Promise<EndsPlan> {
  const plan = await endsPlan(ctx.db, p.orgId, p.userId, input, now);
  await ctx.db.transaction(async (tx) => {
    await setOrgSetting(tx, p.orgId, TOKEN_ENDS, { days: input.days, keepJobs: input.keepJobs });
    if (plan.tokens.length) await tx.query('update tokens set expires_at = $2 where org_id = $1 and id = any($3::text[]) and expires_at is null', [p.orgId, `${plan.ends}T23:59:59Z`, plan.tokens.map((t) => t.id)]);
  });
  await audit(ctx.db, ctx.log, { orgId: p.orgId, who: who(p), what: 'tokens.ends', surface: p.surface, target: `org:${p.orgId}`, details: { days: input.days, keepJobs: input.keepJobs, dated: plan.tokens.length } });
  for (const m of plan.makers) {
    const names = plan.tokens.filter((t) => t.maker === m.label).map((t) => t.name);
    await notifyPerson(ctx, { orgId: p.orgId, workspaceId: null, userId: m.id, kind: 'token', title: `${m.n === 1 ? 'A token of yours ends' : `${m.n} tokens of yours end`} on ${plan.ends}`, body: `An admin set every token on this hub to end after ${input.days} days. ${names.join(', ')} stop${m.n === 1 ? 's' : ''} working on ${plan.ends}; make a new one before then if you still need it.`, link: '/settings/tokens' });
  }
  return plan;
}

/** Sets or clears one token's end; its maker hears of it when someone else set it. Undefined when no live token has the id. */
export async function setTokenEnd(ctx: AppContext, p: Principal, id: string, ends: string | null): Promise<{ readonly id: string; readonly name: string; readonly ends: string | null; readonly told: boolean } | undefined> {
  const rows = await ctx.db.query<{ name: string; user_id: string | null }>(
    `update tokens set expires_at = $3 where org_id = $1 and id = $2 and revoked_at is null and grant_id is null and ($4::text is null or user_id = $4) returning name, user_id`,
    [p.orgId, id, ends ? `${ends}T23:59:59Z` : null, overrides(p) ? null : p.userId],
  );
  const row = rows[0];
  if (!row) return undefined;
  await audit(ctx.db, ctx.log, { orgId: p.orgId, who: who(p), what: 'token.ends', surface: p.surface, target: `token:${id}`, details: { ends } });
  const told = row.user_id !== null && row.user_id !== p.userId;
  if (told) await notifyPerson(ctx, { orgId: p.orgId, workspaceId: null, userId: row.user_id!, kind: 'token', title: ends ? `${row.name} ends on ${ends}` : `${row.name} no longer ends`, body: ends ? `An admin gave your token ${row.name} an end date. It stops working on ${ends}; make a new one before then if you still need it.` : `An admin took the end date off your token ${row.name}.`, link: '/settings/tokens' });
  return { id, name: row.name, ends, told };
}
