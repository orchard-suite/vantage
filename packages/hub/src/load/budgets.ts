/**
 * Budgets (VAN-3107): how many calls a caller may make and how many item
 * events a source may write in an hour, and how many items a workspace may
 * hold, before the Health room says so and before the hub refuses. The hub
 * ships none of these: an admin sets them from what the Health room shows.
 * Past `warn` the page raises it; past `limit` the hub refuses, with the
 * reason and when to ask again: a caller's calls and a source's writes
 * until the hour turns, a workspace's new items until it holds fewer. A
 * person is never refused a call, and the hub's own sources (people,
 * agents, the hub) are held only by a budget of their own name. What is
 * counted is the ledger's own count, so a budget and the Health room
 * always agree.
 *
 * Three more kinds only warn, and turn a check red in the Health room: how
 * long 99 in 100 answers of a route or a tool may take (`p99`, which ships
 * with one number for every name, the bar every answer is held to), how
 * many statements one call may send (`statements`), and what share of the
 * database's time one kind of work may take (`share`, in percent).
 */
import { z } from 'zod';
import type { Db } from '../db/db.ts';
import type { Logger } from '../log.ts';
import { HttpError } from '../http.ts';
import { HOUR_MS, type Ledger, type LoadKind } from './ledger.ts';
import { isPerson } from './work.ts';
import { orgSetting, setOrgSetting } from '../org-settings.ts';

export const BUDGET_KINDS = ['calls', 'changes', 'items', 'p99', 'statements', 'share'] as const;
export type BudgetKind = (typeof BUDGET_KINDS)[number];
/** The kinds that only warn: nothing is refused for them. */
export const WARN_ONLY: ReadonlySet<BudgetKind> = new Set(['p99', 'statements', 'share']);
/** What an answer is held to when no budget names it: 99 in 100 within a second. */
export const P99_MS = 1000;

/** The name a budget is kept under when it is for every name with none of its own. */
export const EVERY = '*';
/** The hub's own sources: held only by a budget of their own name. */
const OWN_SOURCES: ReadonlySet<string> = new Set(['people', 'agents', 'hub']);

const budgetSchema = z
  .object({ warn: z.number().int().positive().optional(), limit: z.number().int().positive().optional() })
  .strict()
  .refine((b) => b.warn !== undefined || b.limit !== undefined, 'a budget needs a warn or a limit')
  .refine((b) => b.warn === undefined || b.limit === undefined || b.warn <= b.limit, 'warn must not be above limit');
const named = z.record(z.string().min(1).max(200), budgetSchema);
const warned = z.record(z.string().min(1).max(200), z.object({ warn: z.number().int().positive() }).strict());
export const BudgetsSchema = z.object({ calls: named.default({}), changes: named.default({}), items: named.default({}), p99: warned.default({}), statements: warned.default({}), share: warned.default({}) }).strict();
export type Budget = z.infer<typeof budgetSchema>;
export type BudgetSet = z.infer<typeof BudgetsSchema>;

export const NO_BUDGETS: BudgetSet = { calls: {}, changes: {}, items: {}, p99: {}, statements: {}, share: {} };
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
    what: 'items a space holds',
    why: 'Every item is listed, searched, counted, and folded from its events. Past its limit the space takes no new item until it holds fewer.',
    fixes: ['Mirror only the projects people work in.', 'Archive or purge a space nobody reads.', 'Raise the budget if the space should hold this many.'],
  },
  p99: {
    what: 'milliseconds within which 99 in 100 answers of a route or a tool must come',
    why: 'A slow call holds a database connection while it runs, and the pool each web pod has is small, so one slow call makes others wait.',
    fixes: ['Open the row to see where its time goes, then its block under Where the time goes for its statements.', 'If the database takes the time, look for a statement run once per row, or one that reads a whole table.'],
  },
  statements: {
    what: 'database statements one call of a route, a tool, or a job may send',
    why: 'Each statement waits for a connection and a round trip, so a call that sends hundreds is slow however fast each one is, and it grows with the data.',
    fixes: ['Read many rows in one statement where the code reads them one by one.', 'Keep the fact when the data changes, so the call reads it and never counts.'],
  },
  share: {
    what: 'percent of all database time one loop, listener, job, route, or tool may take',
    why: 'The database is shared: what one kind of work takes, every page and every agent waits behind.',
    fixes: ['Open its block under Where the time goes for its statements.', 'Have a pass read only what changed since its last one, and rest when nothing did.'],
  },
};

/** The budget a name is held to: its own, else the one for every name. */
export function budgetFor(set: BudgetSet, kind: BudgetKind, name: string): Budget | undefined {
  return set[kind][name] ?? (kind === 'changes' && OWN_SOURCES.has(name) ? undefined : set[kind][EVERY]);
}

/** How a number stands against its budget. */
export type BudgetState = 'limit' | 'warn' | 'ok';

export function budgetState(used: number, b: Budget): BudgetState {
  if (b.limit !== undefined && used >= b.limit) return 'limit';
  return b.warn !== undefined && used >= b.warn ? 'warn' : 'ok';
}

const count = (n: number): string => Math.round(n).toLocaleString('en-US');

/** A refusal for being past a limit: 429, with how long until it is worth asking again when time alone lifts it. */
export function overBudget(message: string, retryAfter: number | null): HttpError {
  return new HttpError(429, message, { say: message, ...(retryAfter !== null ? { retryAfter } : {}) });
}

/** The ledger's count each hourly budget is held against. */
const COUNTED: Record<'calls' | 'changes', { kind: LoadKind; column: 'calls' }> = { calls: { kind: 'caller', column: 'calls' }, changes: { kind: 'write', column: 'calls' } };

export async function readBudgets(db: Db, orgId: string, log?: Logger): Promise<BudgetSet> {
  const stored = await orgSetting(db, orgId, KEY);
  const parsed = BudgetsSchema.safeParse(stored ?? {});
  if (!parsed.success) log?.warn('load.budgets.unreadable', { orgId, error: parsed.error.message });
  return parsed.success ? parsed.data : NO_BUDGETS;
}

export async function writeBudgets(db: Db, orgId: string, given: unknown): Promise<BudgetSet> {
  const r = BudgetsSchema.safeParse(given);
  if (!r.success) throw new HttpError(400, `budgets do not read: ${r.error.issues.map((i) => `${i.path.join('.') || 'budgets'}: ${i.message}`).join('; ')}`);
  await setOrgSetting(db, orgId, KEY, r.data);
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
        ? `${name} made ${count(used)} API calls this hour; its budget is ${count(limit)}. The hub answers it again when the hour turns. Ask less often, or have an admin raise the budget in the Health room.`
        : `Source ${name} wrote ${count(used)} item events this hour; its budget is ${count(limit)}. The hub takes its writes again when the hour turns. Send only what changed, or have an admin raise the budget in the Health room.`,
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
    if (holds >= limit) throw overBudget(`This space holds ${count(holds)} items; its budget is ${count(limit)}. It takes no new item until it holds fewer, or an admin raises the budget in the Health room.`, null);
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
