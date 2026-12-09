/**
 * What the organization's model spent, added up from every use of it (the
 * ai_use view: revisions from comments, diagrams drawn from words, and
 * Sprout's turns, and small asks on a page): by person, model, and kind for
 * one month, month by month for the trend, and since a moment for the
 * limits. Months are the estate's, in TIME_ZONE (day.ts). Limits are
 * counted in money (VAN-5033): every use keeps what its tokens cost in US
 * dollars, fresh input, output, and cached input read or written.
 */
import type { Db } from '../db/db.ts';
import type { RevisionKind } from './repo.ts';
import { addMonths, dayStart, monthKey, monthStart, timeZone } from '../day.ts';

/** What a use of the model was: a revision, a drawing from words, a Sprout turn, or a small ask on a page. */
export type UseKind = RevisionKind | 'sprout' | 'ask';

/** The SQL sum of every token on a use row. */
const TOTAL = '(r.input_tokens + r.output_tokens + r.cache_read_tokens + r.cache_write_tokens)';

/** A sum of costs, without the dust that adding fractions leaves. */
const dollars = (n: number): number => Number(n.toFixed(6));

/** US dollars spent since `since`, by one person or, with no person, by the whole organization. */
export async function spentSince(db: Db, orgId: string, userId: string | undefined, since: Date): Promise<number> {
  const rows = userId
    ? await db.query<{ n: string }>('select coalesce(sum(r.cost_usd), 0)::text as n from ai_use r where r.org_id = $1 and r.user_id = $2 and r.created_at >= $3', [orgId, userId, since])
    : await db.query<{ n: string }>('select coalesce(sum(r.cost_usd), 0)::text as n from ai_use r where r.org_id = $1 and r.created_at >= $2', [orgId, since]);
  return Number(rows[0]?.n ?? '0');
}

/** What one person spent today and this month. */
export interface PersonSpend {
  readonly userId: string;
  readonly day: number;
  readonly month: number;
}

/** Every person who used the model this month, with their US dollars today and this month. */
export async function spendByPerson(db: Db, now = new Date()): Promise<PersonSpend[]> {
  const rows = await db.query<{ user_id: string; day: string; month: string }>(
    `select r.user_id, coalesce(sum(r.cost_usd) filter (where r.created_at >= $2), 0)::text as day, sum(r.cost_usd)::text as month
       from ai_use r where r.created_at >= $1 group by r.user_id`,
    [monthStart(now), dayStart(now)],
  );
  return rows.map((r) => ({ userId: r.user_id, day: Number(r.day), month: Number(r.month) }));
}

export interface ModelUse {
  readonly model: string;
  /** What the requests were: revisions from comments, diagrams drawn from a description, Sprout's turns, or small asks on a page. */
  readonly kind: UseKind;
  /** Requests of this kind on this model. */
  readonly requests: number;
  readonly accepted: number;
  readonly input: number;
  readonly output: number;
  readonly cacheRead: number;
  readonly cacheWrite: number;
  readonly total: number;
  /** US dollars. */
  readonly cost: number;
}

export interface PersonUse {
  readonly userId: string;
  readonly name: string;
  readonly revisions: number;
  readonly generations: number;
  /** Sprout turns. */
  readonly turns: number;
  /** Small asks on a page. */
  readonly asks: number;
  readonly accepted: number;
  readonly input: number;
  readonly output: number;
  readonly cacheRead: number;
  readonly cacheWrite: number;
  readonly total: number;
  /** US dollars. */
  readonly cost: number;
  readonly lastAt: Date;
  /** The same, split by model and kind, the dearest first. */
  readonly models: readonly ModelUse[];
}

/** Each person's use in the month starting at `month`, split by model and kind, the biggest spender first. */
export async function usageForMonth(db: Db, orgId: string, month: Date): Promise<PersonUse[]> {
  const rows = await db.query<{ user_id: string; name: string; model: string; kind: UseKind; requests: string; accepted: string; input: string; output: string; cache_read: string; cache_write: string; cost: string; last_at: Date }>(
    `select r.user_id, coalesce(u.display_name, u.subject) as name, r.model, r.kind, count(*)::text as requests,
            count(*) filter (where r.accepted)::text as accepted,
            sum(r.input_tokens)::text as input, sum(r.output_tokens)::text as output,
            sum(r.cache_read_tokens)::text as cache_read, sum(r.cache_write_tokens)::text as cache_write, sum(r.cost_usd)::text as cost, max(r.created_at) as last_at
       from ai_use r join users u on u.id = r.user_id
      where r.org_id = $1 and r.created_at >= $2 and r.created_at < $3
      group by r.user_id, u.display_name, u.subject, r.model, r.kind`,
    [orgId, month, addMonths(month, 1)],
  );
  const people = new Map<string, { userId: string; name: string; lastAt: Date; models: ModelUse[] }>();
  for (const r of rows) {
    const m: ModelUse = { model: r.model, kind: r.kind, requests: Number(r.requests), accepted: Number(r.accepted), input: Number(r.input), output: Number(r.output), cacheRead: Number(r.cache_read), cacheWrite: Number(r.cache_write), total: 0, cost: Number(r.cost) };
    const use = { ...m, total: m.input + m.output + m.cacheRead + m.cacheWrite };
    const p = people.get(r.user_id) ?? { userId: r.user_id, name: r.name, lastAt: r.last_at, models: [] };
    p.models.push(use);
    if (r.last_at > p.lastAt) p.lastAt = r.last_at;
    people.set(r.user_id, p);
  }
  const sum = (ms: readonly ModelUse[], k: keyof Omit<ModelUse, 'model' | 'kind'>): number => ms.reduce((n, m) => n + m[k], 0);
  const count = (ms: readonly ModelUse[], kind: UseKind): number => ms.filter((m) => m.kind === kind).reduce((n, m) => n + m.requests, 0);
  return [...people.values()]
    .map((p) => ({ ...p, models: p.models.sort((a, b) => b.cost - a.cost || b.total - a.total), revisions: count(p.models, 'revise'), generations: count(p.models, 'generate'), turns: count(p.models, 'sprout'), asks: count(p.models, 'ask'), accepted: sum(p.models, 'accepted'), input: sum(p.models, 'input'), output: sum(p.models, 'output'), cacheRead: sum(p.models, 'cacheRead'), cacheWrite: sum(p.models, 'cacheWrite'), total: sum(p.models, 'total'), cost: dollars(sum(p.models, 'cost')) }))
    .sort((a, b) => b.cost - a.cost || b.total - a.total);
}

export interface MonthTotal {
  /** YYYY-MM. */
  readonly month: string;
  readonly tokens: number;
  /** US dollars. */
  readonly cost: number;
  readonly revisions: number;
  readonly generations: number;
  /** Sprout turns. */
  readonly turns: number;
  /** Small asks on a page. */
  readonly asks: number;
  readonly people: number;
}

/** The organization's tokens, money, revisions, generations, Sprout turns, and people for each of the `count` months ending with the one `last` starts, oldest first; a quiet month is zeros. */
export async function monthlyTotals(db: Db, orgId: string, last: Date, count: number): Promise<MonthTotal[]> {
  const first = addMonths(last, 1 - count);
  const rows = await db.query<{ month: string; tokens: string; cost: string; revisions: string; generations: string; turns: string; asks: string; people: string }>(
    `select to_char(date_trunc('month', r.created_at at time zone $4), 'YYYY-MM') as month, sum(${TOTAL})::text as tokens, sum(r.cost_usd)::text as cost,
            count(*) filter (where r.kind = 'revise')::text as revisions, count(*) filter (where r.kind = 'generate')::text as generations,
            count(*) filter (where r.kind = 'sprout')::text as turns, count(*) filter (where r.kind = 'ask')::text as asks, count(distinct r.user_id)::text as people
       from ai_use r where r.org_id = $1 and r.created_at >= $2 and r.created_at < $3 group by 1`,
    [orgId, first, addMonths(last, 1), timeZone()],
  );
  const by = new Map(rows.map((r) => [r.month, r]));
  return Array.from({ length: count }, (_, i) => {
    const key = monthKey(addMonths(first, i));
    const r = by.get(key);
    return { month: key, tokens: Number(r?.tokens ?? 0), cost: Number(r?.cost ?? 0), revisions: Number(r?.revisions ?? 0), generations: Number(r?.generations ?? 0), turns: Number(r?.turns ?? 0), asks: Number(r?.asks ?? 0), people: Number(r?.people ?? 0) };
  });
}

/** One line per person and model, for a spreadsheet or a chargeback. */
export function usageCsv(month: string, people: readonly PersonUse[]): string {
  const cell = (v: string | number): string => (typeof v === 'number' ? String(v) : /[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
  const lines = [['month', 'person', 'model', 'kind', 'requests', 'accepted', 'input_tokens', 'output_tokens', 'cache_read_tokens', 'cache_write_tokens', 'total_tokens', 'cost_usd']];
  for (const p of people) for (const m of p.models) lines.push([month, p.name, m.model, m.kind, m.requests, m.accepted, m.input, m.output, m.cacheRead, m.cacheWrite, m.total, m.cost.toFixed(6)].map(cell));
  return lines.map((l) => l.join(',')).join('\n') + '\n';
}
