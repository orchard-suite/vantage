/**
 * What the model may spend, counted in money (VAN-5033): US dollars, from
 * what each use cost. An admin sets the defaults for each person (a daily
 * and a monthly limit), a monthly limit for the whole organization, and
 * any person's own limits or a block. Without settings the deployment's
 * AI_DAILY_USD is the daily limit and nothing else is limited. A day
 * starts at midnight and a month on the first, in the estate's TIME_ZONE.
 *
 * A person reaches their own limit before they can use up the
 * organization's: where the organization has a monthly limit, every
 * person has one too, and it sits below the organization's.
 */
import { z } from 'zod';
import type { Config } from '../config.ts';
import type { Db } from '../db/db.ts';
import { maybe } from '../db/db.ts';
import { HttpError } from '../http.ts';
import { usd } from './prices.ts';
import { spentSince } from './usage.ts';
import { addMonths, dayStart, monthStart, timeZone } from '../day.ts';

/** A limit in US dollars, kept to the cent; null is no limit. */
const Cap = z
  .number()
  .min(0.01)
  .max(10_000_000)
  .transform((n) => Math.round(n * 100) / 100)
  .nullable();

const BELOW = "each person's monthly limit must be set, and below the organization's, so that a person reaches their own limit first";

export const OrgLimitsSchema = z
  .object({ dailyUsd: Cap, monthlyUsd: Cap, orgMonthlyUsd: Cap })
  .refine((l) => l.orgMonthlyUsd === null || (l.monthlyUsd !== null && l.monthlyUsd < l.orgMonthlyUsd), { path: ['monthlyUsd'], message: BELOW });
export const PersonLimitsSchema = z.object({ dailyUsd: Cap.optional(), monthlyUsd: Cap.optional(), blocked: z.boolean().default(false) });

export type OrgLimits = z.infer<typeof OrgLimitsSchema>;

export interface PersonLimits {
  readonly userId: string;
  readonly name: string;
  /** Undefined keeps the default. */
  readonly dailyUsd: number | null | undefined;
  readonly monthlyUsd: number | null | undefined;
  readonly blocked: boolean;
}

/** Share of a limit past which a person is warned. */
export const WARN_AT = 0.8;

/** A numeric column as a number; the database hands it over as text. */
const num = (v: string | null): number | null => (v === null ? null : Number(v));

interface OrgRow {
  readonly daily_usd: string | null;
  readonly monthly_usd: string | null;
  readonly org_monthly_usd: string | null;
}

export async function orgLimits(db: Db, config: Config, orgId: string): Promise<OrgLimits> {
  const row = await maybe<OrgRow>(db, 'select daily_usd, monthly_usd, org_monthly_usd from ai_limits where org_id = $1', [orgId]);
  if (!row) return { dailyUsd: config.AI_DAILY_USD, monthlyUsd: null, orgMonthlyUsd: null };
  return { dailyUsd: num(row.daily_usd), monthlyUsd: num(row.monthly_usd), orgMonthlyUsd: num(row.org_monthly_usd) };
}

/** Sets the defaults and the organization's limit. An organization's limit at or under a person's own monthly limit is refused: that person's comes down first. */
export async function setOrgLimits(db: Db, orgId: string, by: string, l: OrgLimits): Promise<void> {
  if (l.orgMonthlyUsd !== null) {
    const over = await db.query<{ name: string }>(
      'select coalesce(u.display_name, u.subject) as name from ai_user_limits l join users u on u.id = l.user_id where l.org_id = $1 and l.monthly_usd >= $2 order by 1',
      [orgId, l.orgMonthlyUsd],
    );
    if (over.length) throw new HttpError(400, `${over.map((o) => o.name).join(', ')} ${over.length === 1 ? 'has' : 'have'} a monthly limit of their own at or above ${usd(l.orgMonthlyUsd)}; lower it first, so that a person reaches their own limit before the organization's`);
  }
  await db.query(
    `insert into ai_limits (org_id, daily_usd, monthly_usd, org_monthly_usd, updated_by) values ($1, $2, $3, $4, $5)
       on conflict (org_id) do update set daily_usd = excluded.daily_usd, monthly_usd = excluded.monthly_usd, org_monthly_usd = excluded.org_monthly_usd, updated_by = excluded.updated_by, updated_at = now()`,
    [orgId, l.dailyUsd, l.monthlyUsd, l.orgMonthlyUsd, by],
  );
}

/** Every person with limits of their own. A stored null keeps the default, so it reads back as undefined. */
export async function personLimits(db: Db, orgId: string): Promise<PersonLimits[]> {
  const rows = await db.query<{ user_id: string; name: string; daily_usd: string | null; monthly_usd: string | null; blocked: boolean }>(
    'select l.user_id, coalesce(u.display_name, u.subject) as name, l.daily_usd, l.monthly_usd, l.blocked from ai_user_limits l join users u on u.id = l.user_id where l.org_id = $1 order by 2',
    [orgId],
  );
  return rows.map((r) => ({ userId: r.user_id, name: r.name, dailyUsd: num(r.daily_usd) ?? undefined, monthlyUsd: num(r.monthly_usd) ?? undefined, blocked: r.blocked }));
}

/** Sets a person's own limits; one left out keeps the default. A monthly limit at or above the organization's is refused. */
export async function setPersonLimits(db: Db, orgId: string, userId: string, by: string, l: z.infer<typeof PersonLimitsSchema>): Promise<void> {
  const user = await maybe(db, 'select 1 as x from users where id = $1 and org_id = $2', [userId, orgId]);
  if (!user) throw new HttpError(404, 'user not found');
  const org = num((await maybe<OrgRow>(db, 'select daily_usd, monthly_usd, org_monthly_usd from ai_limits where org_id = $1', [orgId]))?.org_monthly_usd ?? null);
  if (org !== null && l.monthlyUsd != null && l.monthlyUsd >= org) throw new HttpError(400, `a person's monthly limit must be below the organization's ${usd(org)}, so that they reach their own limit first`);
  await db.query(
    `insert into ai_user_limits (org_id, user_id, daily_usd, monthly_usd, blocked, updated_by) values ($1, $2, $3, $4, $5, $6)
       on conflict (org_id, user_id) do update set daily_usd = excluded.daily_usd, monthly_usd = excluded.monthly_usd, blocked = excluded.blocked, updated_by = excluded.updated_by, updated_at = now()`,
    [orgId, userId, l.dailyUsd ?? null, l.monthlyUsd ?? null, l.blocked, by],
  );
}

/** Puts a person back on the defaults. */
export async function clearPersonLimits(db: Db, orgId: string, userId: string): Promise<void> {
  await db.query('delete from ai_user_limits where org_id = $1 and user_id = $2', [orgId, userId]);
}

/** What a person has spent against each limit that applies to them, in US dollars. */
export interface Allowance {
  readonly blocked: boolean;
  readonly today: number;
  readonly daily: number | null;
  readonly month: number;
  readonly monthly: number | null;
  readonly orgMonth: number;
  readonly orgMonthly: number | null;
  /** The estate's time zone, in which `today` and `month` are counted. */
  readonly timeZone: string;
  /** Every amount here is in this currency. */
  readonly currency: 'USD';
}

/** What a person has spent against each limit that applies to them. */
export async function allowance(db: Db, config: Config, orgId: string, userId: string, now = new Date()): Promise<Allowance> {
  const [org, own, today, month, orgMonth] = await Promise.all([
    orgLimits(db, config, orgId),
    maybe<{ daily_usd: string | null; monthly_usd: string | null; blocked: boolean }>(db, 'select daily_usd, monthly_usd, blocked from ai_user_limits where org_id = $1 and user_id = $2', [orgId, userId]),
    spentSince(db, orgId, userId, dayStart(now)),
    spentSince(db, orgId, userId, monthStart(now)),
    spentSince(db, orgId, undefined, monthStart(now)),
  ]);
  return { blocked: own?.blocked ?? false, today, daily: num(own?.daily_usd ?? null) ?? org.dailyUsd, month, monthly: num(own?.monthly_usd ?? null) ?? org.monthlyUsd, orgMonth, orgMonthly: org.orgMonthlyUsd, timeZone: timeZone(), currency: 'USD' };
}

/** Why a person may not use the model now, as the error to answer; undefined when they may. `o` is what the organization has said at a limit: when it resets, and that the person may ask the admins for more of their own. */
export function refusal(a: Allowance, o: { readonly sayReset: boolean; readonly mayAsk: boolean } = { sayReset: true, mayAsk: false }): HttpError | undefined {
  const resets = (when: string): string => (o.sayReset ? `; it resets ${when} (${a.timeZone})` : '');
  const more = o.mayAsk ? { mayAsk: true } : undefined;
  if (a.blocked) return new HttpError(403, 'an admin turned the model off for you');
  if (a.orgMonthly !== null && a.orgMonth >= a.orgMonthly) return new HttpError(429, `the organization has reached this month's limit for the model (${usd(a.orgMonthly)})${resets('on the first of the month')}`);
  if (a.monthly !== null && a.month >= a.monthly) return new HttpError(429, `you have reached this month's limit for the model (${usd(a.monthly)})${resets('on the first of the month')}`, more);
  if (a.daily !== null && a.today >= a.daily) return new HttpError(429, `you have reached today's limit for the model (${usd(a.daily)})${resets('at midnight')}`, more);
  return undefined;
}

/** What each limit leaves a person to spend, in US dollars; a limit that is not set leaves no room to read. */
const rooms = (a: Allowance): { readonly resets: 'day' | 'month'; readonly room: number }[] =>
  ([['day', a.daily, a.today], ['month', a.monthly, a.month], ['month', a.orgMonthly, a.orgMonth]] as const).flatMap(([resets, limit, spent]) => (limit === null ? [] : [{ resets, room: limit - spent }]));

/** The US dollars a person may still spend now: the least any of their limits leaves. Infinity with no limit; never below zero. */
export function left(a: Allowance): number {
  return a.blocked ? 0 : Math.max(0, Math.min(Infinity, ...rooms(a).map((r) => r.room)));
}

/** When the limit that holds a person back resets, the later one when two do; undefined for a person an admin blocked, or with no limit. */
export function resetsAt(a: Allowance, now = new Date()): Date | undefined {
  const all = rooms(a);
  if (a.blocked || all.length === 0) return undefined;
  const least = Math.max(0, Math.min(...all.map((r) => r.room)));
  const holds = all.filter((r) => r.room <= least);
  // A day and a half on from midnight is always inside the next day, however long the clock makes this one.
  return holds.some((r) => r.resets === 'month') ? addMonths(monthStart(now), 1) : dayStart(+dayStart(now) + 36 * 3_600_000);
}
