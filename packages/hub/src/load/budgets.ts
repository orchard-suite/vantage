/**
 * Budgets (VAN-3107): how many calls a caller may make and how many item
 * events a source may write in an hour, and how many items a workspace may
 * hold, before the Load page says so and before the hub refuses. The hub
 * ships none: an admin sets them from what the Load page shows. Past `warn`
 * the page raises it; past `limit` the hub refuses, with the reason and when
 * to ask again: a caller's calls and a source's writes until the hour turns,
 * a workspace's new items until it holds fewer. A person is never refused a
 * call, and the hub's own sources (people, agents, the hub) are held only by
 * a budget of their own name. What is counted is the ledger's own count, so
 * a budget and the Load page always agree.
 */
import { z } from 'zod';
import type { Db } from '../db/db.ts';
import type { Logger } from '../log.ts';
import { HttpError } from '../http.ts';
import { HOUR_MS, type Ledger, type LoadKind } from './ledger.ts';
import { isPerson } from './work.ts';

export const BUDGET_KINDS = ['calls', 'changes', 'items'] as const;
export type BudgetKind = (typeof BUDGET_KINDS)[number];

/** The name a budget is kept under when it is for every name with none of its own. */
export const EVERY = '*';
/** The hub's own sources: held only by a budget of their own name. */
const OWN_SOURCES: ReadonlySet<string> = new Set(['people', 'agents', 'hub']);
/** Past this share of its first threshold a name is near it. */
export const NEAR = 0.8;

const budgetSchema = z
  .object({ warn: z.number().int().positive().optional(), limit: z.number().int().positive().optional() })
  .strict()
  .refine((b) => b.warn !== undefined || b.limit !== undefined, 'a budget needs a warn or a limit')
  .refine((b) => b.warn === undefined || b.limit === undefined || b.warn <= b.limit, 'warn must not be above limit');
const named = z.record(z.string().min(1).max(200), budgetSchema);
export const BudgetsSchema = z.object({ calls: named.default({}), changes: named.default({}), items: named.default({}) }).strict();
export type Budget = z.infer<typeof budgetSchema>;
export type BudgetSet = z.infer<typeof BudgetsSchema>;

export const NO_BUDGETS: BudgetSet = { calls: {}, changes: {}, items: {} };
/** Where an organization's budgets are kept in its settings. */
const KEY = 'loadBudgets';
/** How long what was read of this hour, of what each workspace holds, and of the budgets is taken as current. */
const FRESH_MS = 30_000;

/** What each kind of budget costs the hub, and what can be done when a name nears it; the page, the text, and a refusal all say it from here. */
export const BUDGET_ADVICE: Record<BudgetKind, { readonly what: string; readonly why: string; readonly fixes: readonly string[] }> = {
  calls: {
    what: 'API calls a caller makes in an hour',
    why: 'Every call holds a database connection while it runs, and the web pods share a small pool. Past its limit a token or a connector client is refused until the hour turns; a person never is.',
    fixes: ['Ask whether a file is held once per batch, not once per file.', 'Follow the change feed instead of asking again.', 'If the calls are needed, give the caller a budget of its own.'],
  },
  changes: {
    what: 'item events a source writes in an hour',
    why: 'Every event is written, folded into its item, searched, and sent to whatever follows the feed, and it is kept for good. Past its limit the source is refused until the hour turns, and its run tries again.',
    fixes: ['Send only fields that changed: a mirror that restates every field on every run writes an event each time.', 'Run the source less often, or split a large import across hours.', 'If the changes are real, give the source a budget of its own.'],
  },
  items: {
    what: 'items a workspace holds',
    why: 'Every item is listed, searched, counted, and folded from its events. Past its limit the workspace takes no new item until it holds fewer.',
    fixes: ['Mirror only the projects people work in.', 'Archive or purge a workspace nobody reads.', 'Raise the budget if the workspace should hold this many.'],
  },
};

/** The budget a name is held to: its own, else the one for every name. */
export function budgetFor(set: BudgetSet, kind: BudgetKind, name: string): Budget | undefined {
  return set[kind][name] ?? (kind === 'changes' && OWN_SOURCES.has(name) ? undefined : set[kind][EVERY]);
}

/** How a number stands against its budget. */
export type BudgetState = 'limit' | 'warn' | 'near' | 'ok';

export function budgetState(used: number, b: Budget): BudgetState {
  if (b.limit !== undefined && used >= b.limit) return 'limit';
  if (b.warn !== undefined && used >= b.warn) return 'warn';
  return used >= NEAR * (b.warn ?? b.limit!) ? 'near' : 'ok';
}

const count = (n: number): string => Math.round(n).toLocaleString('en-US');

/** A refusal for being past a limit: 429, with how long until it is worth asking again when time alone lifts it. */
export function overBudget(message: string, retryAfter: number | null): HttpError {
  return new HttpError(429, message, { say: message, ...(retryAfter !== null ? { retryAfter } : {}) });
}

/** The ledger's count each hourly budget is held against. */
const COUNTED: Record<'calls' | 'changes', { kind: LoadKind; column: 'calls' }> = { calls: { kind: 'caller', column: 'calls' }, changes: { kind: 'write', column: 'calls' } };

export async function readBudgets(db: Db, orgId: string, log?: Logger): Promise<BudgetSet> {
  const row = (await db.query<{ value: unknown }>(`select settings->'${KEY}' as value from orgs where id = $1`, [orgId]))[0];
  const parsed = BudgetsSchema.safeParse(row?.value ?? {});
  if (!parsed.success) log?.warn('load.budgets.unreadable', { orgId, error: parsed.error.message });
  return parsed.success ? parsed.data : NO_BUDGETS;
}

export async function writeBudgets(db: Db, orgId: string, given: unknown): Promise<BudgetSet> {
  const r = BudgetsSchema.safeParse(given);
  if (!r.success) throw new HttpError(400, `budgets do not read: ${r.error.issues.map((i) => `${i.path.join('.') || 'budgets'}: ${i.message}`).join('; ')}`);
  await db.query(`update orgs set settings = jsonb_set(coalesce(settings, '{}'::jsonb), '{${KEY}}', $2::jsonb) where id = $1`, [orgId, JSON.stringify(r.data)]);
  return r.data;
}

/**
 * Holds callers, sources, and workspaces to their limits. It reads what is
 * kept in memory and never waits: the budgets, what every process stored of
 * this hour, and what each workspace holds are read again in the background
 * once stale, so a limit holds to within half a minute of traffic.
 */
export class Budgets {
  private sets = new Map<string, { set: BudgetSet; read: number }>();
  private hour = { at: -1, read: 0, flushes: -1, used: new Map<string, number>() };
  /** What each workspace holds, by its id, with the slug its budget is named by. */
  private held = new Map<string, { read: number; items: Map<string, { slug: string; n: number }> }>();
  private reading = new Set<string>();

  constructor(
    private readonly db: Db,
    private readonly ledger: Ledger,
    private readonly log: Logger,
  ) {}

  /** The budgets an organization holds, as last read; reads them again in the background once stale. */
  of(orgId: string): BudgetSet {
    const kept = this.sets.get(orgId);
    if (!kept || Date.now() - kept.read > FRESH_MS) this.background(`set:${orgId}`, async () => this.sets.set(orgId, { set: await readBudgets(this.db, orgId, this.log), read: Date.now() }));
    return kept?.set ?? NO_BUDGETS;
  }

  /** Reads an organization's budgets now, as a page or a write wants them. */
  async load(orgId: string): Promise<BudgetSet> {
    const set = await readBudgets(this.db, orgId, this.log);
    this.sets.set(orgId, { set, read: Date.now() });
    return set;
  }

  async save(orgId: string, given: unknown): Promise<BudgetSet> {
    const set = await writeBudgets(this.db, orgId, given);
    this.sets.set(orgId, { set, read: Date.now() });
    return set;
  }

  /** Refuses a caller's call or a source's write when it is past its limit for the hour. A person's call is never refused. */
  hold(orgId: string, kind: 'calls' | 'changes', name: string): void {
    if (kind === 'calls' && isPerson(name)) return;
    const limit = budgetFor(this.of(orgId), kind, name)?.limit;
    if (limit === undefined) return;
    const used = this.usedThisHour(kind, name);
    if (used < limit) return;
    const left = Math.max(1, Math.ceil((HOUR_MS - (Date.now() % HOUR_MS)) / 1000));
    throw overBudget(
      kind === 'calls'
        ? `${name} made ${count(used)} API calls this hour; its budget is ${count(limit)}. The hub answers it again when the hour turns. Ask less often, or have an admin raise the budget on the Load page.`
        : `Source ${name} wrote ${count(used)} item events this hour; its budget is ${count(limit)}. The hub takes its writes again when the hour turns. Send only what changed, or have an admin raise the budget on the Load page.`,
      left,
    );
  }

  /** Refuses a new item in a workspace that holds its limit. */
  room(orgId: string, workspaceId: string): void {
    const set = this.of(orgId);
    if (!Object.keys(set.items).length) return;
    const kept = this.held.get(orgId);
    if (!kept || Date.now() - kept.read > FRESH_MS) this.background(`items:${orgId}`, () => this.readHeld(orgId));
    const space = kept?.items.get(workspaceId);
    const limit = budgetFor(set, 'items', space?.slug ?? '')?.limit;
    if (limit === undefined) return;
    const holds = space?.n ?? 0;
    if (holds >= limit) throw overBudget(`This workspace holds ${count(holds)} items; its budget is ${count(limit)}. It takes no new item until it holds fewer, or an admin raises the budget on the Load page.`, null);
  }

  private usedThisHour(kind: 'calls' | 'changes', name: string): number {
    const hour = Math.floor(Date.now() / HOUR_MS);
    const { kind: lk, column } = COUNTED[kind];
    if (this.hour.at !== hour || Date.now() - this.hour.read > FRESH_MS || this.hour.flushes !== this.ledger.flushes) this.background('hour', () => this.readHour());
    const stored = this.hour.at === hour ? (this.hour.used.get(`${lk}\t${name}`) ?? 0) : 0;
    return stored + (this.ledger.noted(lk, name)?.[column] ?? 0);
  }

  private async readHour(): Promise<void> {
    const hour = Math.floor(Date.now() / HOUR_MS);
    const flushes = this.ledger.flushes;
    const rows = await this.db.query<{ kind: string; name: string; n: number }>(`select kind, name, calls::float8 as n from load_hours where hour = $1 and kind in ('caller', 'write')`, [new Date(hour * HOUR_MS)]);
    this.hour = { at: hour, read: Date.now(), flushes, used: new Map(rows.map((r) => [`${r.kind}\t${r.name}`, Number(r.n)])) };
  }

  private async readHeld(orgId: string): Promise<void> {
    const rows = await this.db.query<{ id: string; slug: string; n: number }>('select w.id, w.slug, (select count(*) from items i where i.workspace_id = w.id)::int as n from workspaces w where w.org_id = $1', [orgId]);
    this.held.set(orgId, { read: Date.now(), items: new Map(rows.map((r) => [r.id, { slug: r.slug, n: Number(r.n) }])) });
  }

  private background(key: string, read: () => Promise<unknown>): void {
    if (this.reading.has(key)) return;
    this.reading.add(key);
    read()
      .catch((error: unknown) => this.log.warn('load.budgets.read.failed', { key, error: error as Error }))
      .finally(() => this.reading.delete(key));
  }

  /** Reads now everything a limit is held against; for tests and for a write that must hold at once. */
  async settle(orgId: string): Promise<void> {
    await this.ledger.flush();
    await Promise.all([this.load(orgId), this.readHour(), this.readHeld(orgId)]);
  }
}
