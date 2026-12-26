/**
 * The nightly pass over the search index (VAN-3084): the net under the
 * feed. It works out every item the index should hold, compares it with
 * the hub's ledger and asks the index which of the ledger's items it
 * holds, then queues a feed row for each thing that is missing, gone, or
 * lost, so the next push mends it. An item the index gives no answer for
 * is counted unknown and asked again next pass; it never ends the pass.
 * Before the access lists, it asks the index's identity provider for the
 * object id of each person who has none yet, by email (`fillObjectIds`).
 * It brings every members group in step and pushes a workspace whose
 * access list changed. Each collection's three counts are kept for the
 * metrics.
 *
 * Asking the index costs one call an item, so the nightly pass asks one
 * round of the ledger in seven, and sends one round of members groups
 * whole: each item and group is checked once a week, and a night costs a
 * seventh of the calls. A pass someone asks for checks everything.
 *
 * Those calls are most of a pass's time, and an index that throttles makes
 * them slow, so they are asked in slices: once a job's slice is spent, it
 * queues a job of its own kind with where the check stands (`HeldCursor`),
 * and that job goes on from there. No pass holds a worker for long.
 */
import { createHash } from 'node:crypto';
import { z } from 'zod';
import type { WorkspaceKind } from '../authz.ts';
import type { IndexCollection } from '@vantage/publish';
import type { AppContext } from '../context.ts';
import { enqueue } from '../worker/jobs.ts';
import { accessCache, fillObjectIds, syncAccess } from './access.ts';
import { documentIndexIds, indexId, placed, type Leaf, type Thing } from './build.ts';
import { keptIndex, presentIn, SLICE_MS, type Kept } from './feed.ts';

/** How many ledger ids one question to the index names. */
export const HELD_BATCH = 500;

/** The nightly pass checks one round in this many, so each item and group is checked once a week. */
const ROUNDS = 7;

/** Which round an id falls in: stable, so every id comes up once in ROUNDS days. */
const roundOf = (id: string): number => parseInt(createHash('sha256').update(id).digest('hex').slice(0, 8), 16) % ROUNDS;

/** What one pass asks the index about: everything, or the round of the day it runs. */
export type Scope = 'whole' | 'round';

/** How long one job asks the index, and how many ids it names to it at a time. */
export interface Slice {
  readonly ms: number;
  readonly batch: number;
}

/** A job's slice; read when a pass runs, since this module and the feed's load each other. */
const slice = (): Slice => ({ ms: SLICE_MS, batch: HELD_BATCH });

/** One run that checks everything before it answers, for the command a person runs in a terminal. */
export const UNSLICED: Slice = { ms: Number.POSITIVE_INFINITY, batch: HELD_BATCH };

/** How many ledger rows one read takes while it looks for the round's ids. */
const LEDGER_PAGE = 2000;

const Collection = z.enum(['documents', 'work']);

/** Where a pass's check of the index's own side stands, carried from one job to the next. */
const HeldCursor = z.object({
  scope: z.enum(['whole', 'round']),
  round: z.number().int(),
  collection: Collection,
  /** The last ledger id this check read; the next reads after it. */
  after: z.string(),
  /** Of this collection's ledger items asked so far, those the index lacks or gave no answer for. */
  short: z.number().int(),
  lost: z.number().int(),
  unknown: z.number().int(),
  /** What Vantage says the index should hold of each collection, from the pass that began the check. */
  vantage: z.object({ documents: z.number().int(), work: z.number().int() }),
});
export type HeldCursor = z.output<typeof HeldCursor>;

export interface Parity {
  /** Items Vantage says the index should hold. */
  readonly vantage: number;
  /** Items the hub's ledger says it pushed. */
  readonly ledger: number;
  /** Of the ledger's items, those the index has not been found to lack or left unanswered; a nightly pass asks one round of them. */
  readonly held: number;
}

export interface Reconciled {
  readonly status: 'off' | 'checked';
  readonly parity: Readonly<Record<IndexCollection, Parity>>;
  /** Things queued because the index lacks them, holds what is gone, or lost them. */
  readonly missing: number;
  readonly gone: number;
  readonly lost: number;
  /** Ledger items the index gave no answer for; asked again next pass. */
  readonly unknown: number;
  /** People whose object id the identity provider gave this pass. */
  readonly found: number;
  /** Workspaces whose members group the index would not take. */
  readonly membersFailed: number;
}

const ZERO: Parity = { vantage: 0, ledger: 0, held: 0 };

/** The ids the index should hold of one thing in a workspace the index serves, by the rule that builds them (build.ts). */
async function expectedIds(ctx: AppContext, thing: Leaf, id: string): Promise<{ id: string; collection: IndexCollection }[]> {
  if (thing === 'record') return [{ id: indexId('record', id), collection: 'documents' }];
  if (thing === 'item') return [{ id: indexId('item', id), collection: 'work' }];
  if (thing === 'journal') {
    const [workspaceId, day] = id.split('/');
    return [{ id: indexId('journal', workspaceId!, day!), collection: 'documents' }];
  }
  return (await documentIndexIds(ctx, id)).map((page) => ({ id: page, collection: 'documents' as const }));
}

/** Queues a feed row for each thing, and the push that takes them. */
async function queueThings(ctx: AppContext, orgId: string, queue: readonly { thing: Thing; id: string }[]): Promise<number> {
  const rows = [...new Map(queue.map((q) => [`${q.thing}:${q.id}`, q])).values()];
  if (!rows.length) return 0;
  await ctx.db.query('insert into index_feed (org_id, thing, thing_id) select $1, unnest($2::text[]), unnest($3::text[])', [orgId, rows.map((r) => r.thing), rows.map((r) => r.id)]);
  await enqueue(ctx.db, { orgId, kind: 'index', payload: {}, dedupeKey: `index:${orgId}` });
  return rows.length;
}

/** The next ids of one collection's ledger this check asks the index about, after the cursor, and whether the ledger ends there. */
async function nextAsked(ctx: AppContext, orgId: string, c: HeldCursor, batch: number): Promise<{ rows: { id: string; thing: Leaf; thing_id: string }[]; after: string; end: boolean }> {
  const out: { id: string; thing: Leaf; thing_id: string }[] = [];
  let after = c.after;
  for (;;) {
    const page = await ctx.dbRead.query<{ id: string; thing: Leaf; thing_id: string }>('select id, thing, thing_id from index_entries where org_id = $1 and collection = $2 and id > $3 order by id limit $4', [orgId, c.collection, after, LEDGER_PAGE]);
    for (const row of page) {
      after = row.id;
      if (c.scope === 'whole' || roundOf(row.id) === c.round) out.push(row);
      if (out.length >= batch) return { rows: out, after, end: false };
    }
    if (page.length < LEDGER_PAGE) return { rows: out, after, end: true };
  }
}

/**
 * Asks the index which of the ledger's items it holds, from the cursor on,
 * until the slice is spent: queues what it lost, keeps each collection's
 * counts once its check ends, and queues a job with the cursor for what
 * is left. Answers the counts of the collections it finished.
 */
async function askHeld(ctx: AppContext, orgId: string, kept: Kept, from: HeldCursor, within: Slice): Promise<{ cursor: HeldCursor; parity: Partial<Record<IndexCollection, Parity>>; rest: boolean }> {
  const until = Date.now() + within.ms;
  const parity: Partial<Record<IndexCollection, Parity>> = {};
  let c = from;
  for (;;) {
    const next = await nextAsked(ctx, orgId, c, within.batch);
    if (next.rows.length) {
      const has = await kept.target.held(kept.tctx, c.collection, next.rows.map((r) => r.id));
      const lost = next.rows.filter((r) => !has.held.has(r.id) && !has.unknown.has(r.id));
      await queueThings(ctx, orgId, lost.map((r) => ({ thing: r.thing, id: r.thing_id })));
      c = { ...c, short: c.short + next.rows.length - has.held.size, lost: c.lost + lost.length, unknown: c.unknown + has.unknown.size };
    }
    c = { ...c, after: next.after };
    if (next.end) {
      // An item not asked this pass counts as held until its round says otherwise.
      const ledger = (await ctx.dbRead.query<{ n: number }>('select count(*)::int as n from index_entries where org_id = $1 and collection = $2', [orgId, c.collection]))[0]?.n ?? 0;
      const p: Parity = { vantage: c.vantage[c.collection], ledger, held: Math.max(0, ledger - c.short) };
      parity[c.collection] = p;
      await ctx.db.query('insert into index_parity (org_id, collection, vantage, ledger, held, checked_at) values ($1, $2, $3, $4, $5, now()) on conflict (org_id, collection) do update set vantage = excluded.vantage, ledger = excluded.ledger, held = excluded.held, checked_at = excluded.checked_at', [orgId, c.collection, p.vantage, p.ledger, p.held]);
      if (c.collection === 'work') return { cursor: c, parity, rest: false };
      c = { ...c, collection: 'work', after: '', short: 0 };
    }
    if (Date.now() >= until) {
      await enqueue(ctx.db, { orgId, kind: 'index-reconcile', payload: { held: c }, dedupeKey: `${passKey(orgId)}:held` });
      kept.log.info('index.reconcile.slice', { collection: c.collection, after: c.after, lost: c.lost, unknown: c.unknown });
      return { cursor: c, parity, rest: true };
    }
  }
}

/** Goes on with a pass's check of the index's own side where the job before it left off. */
export async function continueHeld(ctx: AppContext, orgId: string, payload: unknown, within: Slice = slice()): Promise<void> {
  const kept = keptIndex(ctx, orgId, 'index-reconcile');
  if (!kept) return;
  const r = await askHeld(ctx, orgId, kept, HeldCursor.parse(payload), within);
  if (r.rest) return;
  if (r.cursor.unknown) kept.log.warn('index.reconcile.unknown', { unknown: r.cursor.unknown });
  kept.log.info('index.reconcile.held', { scope: r.cursor.scope, round: r.cursor.round, lost: r.cursor.lost, unknown: r.cursor.unknown });
}

export async function reconcileIndex(ctx: AppContext, orgId: string, scope: Scope = 'whole', now: Date = new Date(), within: Slice = slice()): Promise<Reconciled> {
  const kept = keptIndex(ctx, orgId, 'index-reconcile');
  if (!kept) return { status: 'off', parity: { documents: ZERO, work: ZERO }, missing: 0, gone: 0, lost: 0, unknown: 0, found: 0, membersFailed: 0 };
  const { target, tctx, log } = kept;
  const started = Date.now();
  log.info('index.reconcile.start', {});
  const found = await fillObjectIds(ctx.db, orgId, target, tctx, log);
  const access = accessCache(ctx.dbRead);
  const live = await ctx.dbRead.query<{ id: string; org_id: string; kind: WorkspaceKind; owner_user_id: string | null }>('select id, org_id, kind, owner_user_id from workspaces where org_id = $1 and disabled_at is null', [orgId]);

  const round = Math.floor(now.getTime() / 86_400_000) % ROUNDS;
  const asked = (id: string): boolean => scope === 'whole' || roundOf(id) === round;
  // Every access list again and every members group in step; the round's groups are sent whole, so one the index lost is mended within a week. A list that changed pushes its workspace again.
  const known = await ctx.dbRead.query<{ workspace_id: string }>('select workspace_id from index_access where org_id = $1 union select workspace_id from index_members where org_id = $1', [orgId]);
  const all = [...new Set([...live.map((w) => w.id), ...known.map((k) => k.workspace_id)])];
  const synced = await syncAccess(ctx.db, orgId, target, tctx, all, access, new Set(all.filter(asked)));
  const queue: { thing: Thing; id: string }[] = [...synced.changed.keys()].map((id) => ({ thing: 'workspace' as const, id }));

  // What Vantage says the index should hold, by id, with the thing it comes from.
  const expected = new Map<string, { collection: IndexCollection; thing: Leaf; thingId: string }>();
  // Only a workspace the index serves: a restricted one (VAN-2012), or one nobody may find, holds nothing there, so what the ledger has of it is gone.
  for (const ws of live) {
    if (!(await placed(ctx, ws.id, access))) continue;
    for (const t of await presentIn(ctx, ws.id)) {
      for (const e of await expectedIds(ctx, t.thing, t.id)) expected.set(e.id, { collection: e.collection, thing: t.thing, thingId: t.id });
    }
  }
  const ledger = await ctx.dbRead.query<{ id: string; collection: IndexCollection; thing: Leaf; thing_id: string }>('select id, collection, thing, thing_id from index_entries where org_id = $1', [orgId]);
  const inLedger = new Set(ledger.map((l) => l.id));
  let missing = 0;
  let gone = 0;
  for (const [id, e] of expected) {
    if (inLedger.has(id)) continue;
    queue.push({ thing: e.thing, id: e.thingId });
    missing++;
  }
  for (const l of ledger) {
    if (expected.has(l.id)) continue;
    queue.push({ thing: l.thing, id: l.thing_id });
    gone++;
  }
  const queued = await queueThings(ctx, orgId, queue);

  // The index's own side, in slices: a collection whose check a later job finishes counts every ledger item held until then.
  const vantage = { documents: 0, work: 0 };
  for (const e of expected.values()) vantage[e.collection]++;
  const held = await askHeld(ctx, orgId, kept, { scope, round, collection: 'documents', after: '', short: 0, lost: 0, unknown: 0, vantage }, within);
  const counted = (collection: IndexCollection): Parity => held.parity[collection] ?? { vantage: vantage[collection], ledger: ledger.filter((l) => l.collection === collection).length, held: ledger.filter((l) => l.collection === collection).length };
  const parity: Record<IndexCollection, Parity> = { documents: counted('documents'), work: counted('work') };
  const { lost, unknown } = held.cursor;
  if (unknown && !held.rest) log.warn('index.reconcile.unknown', { unknown });
  log.info('index.reconcile.end', { scope, round, parity, missing, gone, lost, unknown, found, queued, checking: held.rest, accessChanged: synced.changed.size, membersFailed: synced.failed.size, ms: Date.now() - started });
  return { status: 'checked', parity, missing, gone, lost, unknown, found, membersFailed: synced.failed.size };
}

/** The key every pass of one organization shares, so two never wait or run at once. */
const passKey = (orgId: string): string => `index-reconcile:${orgId}`;

/**
 * Queues an organization's pass: from the schedule once in each minute its
 * cron names, or now, for an operator or an agent. A pass that already
 * waits stands for this one. Returns the job that will run, or undefined
 * when one already waits or the minute was already queued.
 */
export async function queueReconcile(ctx: AppContext, orgId: string, by: { readonly minute: string } | { readonly who: string }): Promise<string | undefined> {
  const id = await enqueue(ctx.db, { orgId, kind: 'index-reconcile', payload: 'who' in by ? { who: by.who } : {}, dedupeKey: passKey(orgId), ...('minute' in by ? { scheduleKey: `${passKey(orgId)}:${by.minute}` } : {}) });
  if ('who' in by) ctx.log.info('index.reconcile.queued', { orgId, who: by.who, jobId: id ?? null });
  return id;
}

/** The last pass of an organization, as its job says it ended, or undefined when none ran. */
export async function lastReconcile(ctx: AppContext, orgId: string): Promise<{ id: string; state: string; attempts: number; at: Date; error: string | null } | undefined> {
  return (await ctx.db.query<{ id: string; state: string; attempts: number; at: Date; error: string | null }>("select id, state, attempts, updated_at as at, last_error as error from all_jobs where org_id = $1 and kind = 'index-reconcile' order by created_at desc limit 1", [orgId]))[0];
}
