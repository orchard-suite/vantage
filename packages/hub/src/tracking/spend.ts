/**
 * What a run spent (VAN-3065). Every runtime reports it in one shape, the
 * suite's run record (ORC-4007): its tokens so far by kind for each model,
 * its peak, the most context one of its turns read since its report
 * before, how it was paid, and how often it changed files in each
 * repository, which says what it was for (spend-place.ts). The hub prices it at API prices and keeps each report; two
 * reports' difference is what the run spent between them. An item's
 * activity counts each difference against the items the run worked in that
 * time, shared evenly, so an agent's folded run says what it cost
 * (VAN-5017). Totals only: a report holds no words.
 */
import { z } from 'zod';
import type { AppContext } from '../context.ts';
import type { Db } from '../db/db.ts';
import { maybe } from '../db/db.ts';
import type { Principal } from '../auth/principal.ts';
import { aiOf } from '../auth/agent-shown.ts';
import { pricesOf } from '../revise/prices.ts';
import { keyed } from '../models/event-keys.ts';
import { ChangedSchema, placeRun, type Changed } from './spend-place.ts';

const Count = z.number().int().min(0).max(1e12);

/** One model's tokens so far, by kind. */
export const ModelUseSchema = z
  .object({ model: z.string().trim().min(1).max(100), input: Count, cacheWrite: Count, cacheWrite1h: Count.optional(), cacheRead: Count, output: Count })
  .strict();
export type ModelUse = z.output<typeof ModelUseSchema>;

/** How a run was paid: by the token, which a gateway counts, or by a subscription that meters none. */
const PaidSchema = z.enum(['tokens', 'subscription']);

/** A run's spend so far, as its runtime reports it. */
export const SpendSchema = z.object({ usage: z.array(ModelUseSchema).min(1).max(20), peak: z.number().int().min(0).max(1e9).optional(), paid: PaidSchema.optional(), changed: ChangedSchema.optional() }).strict();
export type SpendReport = z.output<typeof SpendSchema>;

const total = (u: readonly ModelUse[]): number => u.reduce((s, m) => s + m.input + m.cacheWrite + m.cacheRead + m.output, 0);

/** A run's reports counted again by its runtime: each its tokens so far, at the time it stood. */
export const RestateSchema = z
  .object({ reports: z.array(z.object({ at: z.string().datetime({ offset: true }), usage: z.array(ModelUseSchema).min(1).max(20), peak: z.number().int().min(0).max(1e9).optional(), changed: ChangedSchema.optional() }).strict()).min(1).max(2000), paid: PaidSchema.optional() })
  .strict();
export type Restatement = z.output<typeof RestateSchema>;

/**
 * Puts a run's reports in place of the ones it sent, when its runtime finds
 * it counted wrong: the reports it keeps are what the run spent from then
 * on, and every read of its spend reads them. Only the run's own person
 * restates it. A report in the future, or one that adds nothing to the one
 * before, is not kept.
 */
export async function restateSpend(ctx: AppContext, p: Principal, run: string, r: Restatement): Promise<{ readonly restated: boolean; readonly reports?: number; readonly usd?: number }> {
  const known = await maybe<{ id: string }>(ctx.db, 'select id from runs where org_id = $1 and id = $2 and user_id = $3', [p.orgId, run, p.userId]);
  if (!known) return { restated: false };
  const prices = pricesOf(ctx.config);
  const now = Date.now();
  const kept: { at: string; usage: readonly ModelUse[]; tokens: number; usd: number; peak?: number | undefined; changed?: Changed | undefined }[] = [];
  for (const x of [...r.reports].sort((a, b) => Date.parse(a.at) - Date.parse(b.at))) {
    const tokens = total(x.usage);
    if (Date.parse(x.at) > now || tokens <= (kept.at(-1)?.tokens ?? 0)) continue;
    const usd = x.usage.reduce((s, m) => s + prices.cost(m.model, { input: m.input, output: m.output, cacheRead: m.cacheRead, cacheWrite: m.cacheWrite, cacheWrite1h: m.cacheWrite1h ?? 0 }), 0);
    kept.push({ at: x.at, usage: x.usage, tokens, usd, peak: x.peak, changed: x.changed });
  }
  const before = await maybe<{ usd: string }>(ctx.db, 'select usd::text as usd from run_spend where org_id = $1 and run = $2 order by at desc limit 1', [p.orgId, run]);
  await ctx.db.transaction(async (tx) => {
    await tx.query('delete from run_spend where org_id = $1 and run = $2', [p.orgId, run]);
    for (const k of kept) await tx.query('insert into run_spend (org_id, run, at, usage, tokens, usd, peak, paid, changed) values ($1, $2, $3, $4, $5, $6, $7, $8, $9)', [p.orgId, run, k.at, JSON.stringify(k.usage), k.tokens, k.usd, k.peak ?? null, r.paid ?? null, k.changed ? JSON.stringify(k.changed) : null]);
    await placeRun(tx, p.orgId, run);
  });
  const usd = kept.at(-1)?.usd ?? 0;
  ctx.log.info('run.spend.restated', { run, reports: kept.length, usd: Number(usd.toFixed(6)), before: Number(before?.usd ?? 0) });
  return { restated: true, reports: kept.length, usd };
}

/**
 * Keeps a run's report. Only the run's own person, or an agent for them,
 * reports it; a run the hub never saw, or a report that adds nothing since
 * the one before, is not kept.
 */
export async function reportSpend(ctx: AppContext, p: Principal, run: string, report: SpendReport): Promise<{ readonly kept: boolean; readonly usd?: number }> {
  const known = await maybe<{ id: string }>(ctx.db, 'select id from runs where org_id = $1 and id = $2 and user_id = $3', [p.orgId, run, p.userId]);
  if (!known) return { kept: false };
  const tokens = total(report.usage);
  const last = await maybe<{ tokens: string }>(ctx.db, 'select tokens from run_spend where org_id = $1 and run = $2 order by at desc limit 1', [p.orgId, run]);
  if (last && Number(last.tokens) >= tokens) return { kept: false };
  const prices = pricesOf(ctx.config);
  const usd = report.usage.reduce((s, m) => s + prices.cost(m.model, { input: m.input, output: m.output, cacheRead: m.cacheRead, cacheWrite: m.cacheWrite, cacheWrite1h: m.cacheWrite1h ?? 0 }), 0);
  await ctx.db.query('insert into run_spend (org_id, run, usage, tokens, usd, peak, paid, changed) values ($1, $2, $3, $4, $5, $6, $7, $8) on conflict do nothing', [p.orgId, run, JSON.stringify(report.usage), tokens, usd, report.peak ?? null, report.paid ?? null, report.changed ? JSON.stringify(report.changed) : null]);
  // A session that never said which AI it is says it with the first model it reports.
  const ai = aiOf(report.usage[0]?.model);
  if (ai) await ctx.db.query('update runs set ai = $3 where org_id = $1 and id = $2 and ai is null', [p.orgId, run, ai]);
  await placeRun(ctx.db, p.orgId, run);
  ctx.log.info('run.spend', { run, tokens, usd: Number(usd.toFixed(6)), peak: report.peak, paid: report.paid, models: report.usage.map((m) => m.model) });
  return { kept: true, usd };
}

/** What a run spent at one place: money at API prices, tokens, and the most context a turn read. */
export interface Spent {
  readonly usd: number;
  readonly tokens: number;
  readonly peak: number;
}

/** One report, as the hub keeps it. */
export interface SpendRow {
  readonly at: string;
  readonly tokens: number;
  readonly usd: number;
  readonly peak: number | null;
}

/** When a run's events on one item began and ended. */
export interface Span {
  readonly item: string;
  readonly first: string;
  readonly last: string;
}

/**
 * Each report's share on one item: what the run spent since its report
 * before, shared evenly among the items whose span of its events meets that
 * time, set at the report's time. A report no span meets belongs to no item.
 */
export function sharesOn(item: string, rows: readonly SpendRow[], spans: readonly Span[], started: string): { readonly at: string; readonly spent: Spent }[] {
  const out: { at: string; spent: Spent }[] = [];
  let before: SpendRow | undefined;
  for (const r of [...rows].sort((a, b) => a.at.localeCompare(b.at))) {
    const from = before?.at ?? started;
    const meets = spans.filter((s) => Date.parse(s.first) <= Date.parse(r.at) && Date.parse(s.last) >= Date.parse(from));
    if (meets.some((s) => s.item === item)) {
      const k = meets.length;
      out.push({ at: r.at, spent: { usd: (r.usd - (before?.usd ?? 0)) / k, tokens: (r.tokens - (before?.tokens ?? 0)) / k, peak: r.peak ?? 0 } });
    }
    before = r;
  }
  return out;
}

/** What each of these runs spent on one item, report by report, oldest first. */
export async function spendOnItem(db: Db, orgId: string, item: string, runs: readonly string[]): Promise<ReadonlyMap<string, readonly { readonly at: string; readonly spent: Spent }[]>> {
  if (!runs.length) return new Map();
  const [rows, spans, starts] = await Promise.all([
    db.query<{ run: string; at: Date; tokens: string; usd: string; peak: number | null }>('select run, at, tokens, usd, peak from run_spend where org_id = $1 and run = any($2::text[]) order by at', [orgId, runs]),
    // A run's events across items, found by the run's key (VAN-3122).
    Promise.all(runs.map(async (run) => (await db.query<{ item: string; first: Date; last: Date }>(`select k.item_id as item, min(k.at) as first, max(k.at) as last from ${keyed('$1', "'run:' || $2::text")} k group by k.item_id`, [orgId, run])).map((r) => ({ ...r, run })))).then((x) => x.flat()),
    db.query<{ id: string; started_at: Date }>('select id, started_at from runs where org_id = $1 and id = any($2::text[])', [orgId, runs]),
  ]);
  const iso = (d: Date): string => new Date(d).toISOString();
  const out = new Map<string, { at: string; spent: Spent }[]>();
  for (const run of runs) {
    const mine = rows.filter((r) => r.run === run).map((r) => ({ at: iso(r.at), tokens: Number(r.tokens), usd: Number(r.usd), peak: r.peak }));
    if (!mine.length) continue;
    const started = starts.find((s) => s.id === run);
    const shares = sharesOn(item, mine, spans.filter((s) => s.run === run).map((s) => ({ item: s.item, first: iso(s.first), last: iso(s.last) })), started ? iso(started.started_at) : mine[0]!.at);
    if (shares.length) out.set(run, shares);
  }
  return out;
}

/** A run's whole spend: its newest report. */
export async function runSpent(db: Db, orgId: string, run: string): Promise<Spent | undefined> {
  const r = await maybe<{ tokens: string; usd: string; peak: number | null }>(db, 'select tokens, usd, (select max(peak) from run_spend where org_id = $1 and run = $2) as peak from run_spend where org_id = $1 and run = $2 order by at desc limit 1', [orgId, run]);
  return r ? { usd: Number(r.usd), tokens: Number(r.tokens), peak: r.peak ?? 0 } : undefined;
}

/** What each of these runs spent so far, in US dollars at API prices: its newest report. */
export async function spentByRun(db: Db, orgId: string, runs: readonly string[]): Promise<ReadonlyMap<string, number>> {
  if (!runs.length) return new Map();
  const rows = await db.query<{ run: string; usd: string }>('select distinct on (run) run, usd from run_spend where org_id = $1 and run = any($2::text[]) order by run, at desc', [orgId, runs]);
  return new Map(rows.map((r) => [r.run, Number(r.usd)]));
}

/** What each of these agents' runs spent since then, in US dollars at API prices, by agent and by day in `zone`: each report's difference from the one before. */
export async function spentByAgent(db: Db, orgId: string, agents: readonly string[], since: Date, zone: string): Promise<readonly { readonly agent: string; readonly day: string; readonly usd: number }[]> {
  if (!agents.length) return [];
  const rows = await db.query<{ agent: string; day: string; usd: string }>(
    `select r.agent_id as agent, to_char(s.at at time zone $4, 'YYYY-MM-DD') as day, sum(s.usd - coalesce(s.before, 0)) as usd
       from (select run, at, usd, lag(usd) over (partition by run order by at) as before from run_spend where org_id = $1) s
       join runs r on r.org_id = $1 and r.id = s.run
      where r.agent_id = any($2::text[]) and s.at >= $3 group by 1, 2`,
    [orgId, agents, since, zone],
  );
  return rows.map((r) => ({ agent: r.agent, day: r.day, usd: Number(r.usd) }));
}
