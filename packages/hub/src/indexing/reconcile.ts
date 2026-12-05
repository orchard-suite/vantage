/**
 * The nightly pass over the search index (VAN-3084): the net under the
 * feed. It works out every item the index should hold, compares it with
 * the hub's ledger and asks the index which of the ledger's items it
 * holds, then queues a feed row for each thing that is missing, gone, or
 * lost, so the next push mends it. An item the index gives no answer for
 * is counted unknown and asked again next pass; it never ends the pass.
 * Before the access lists, it asks the index's identity provider for the
 * object id of each person who has none yet, by email (`fillObjectIds`).
 * It sends every members group whole again and pushes a workspace whose
 * access list changed. Each collection's three counts are kept for the
 * metrics.
 */
import type { WorkspaceKind } from '../authz.ts';
import type { IndexCollection } from '@vantage/publish';
import type { AppContext } from '../context.ts';
import { documentById, headVersion } from '../documents/repo.ts';
import { pagePaths } from '../text/things.ts';
import { enqueue } from '../worker/jobs.ts';
import { accessCache, fillObjectIds, syncAccess } from './access.ts';
import { indexId, type Leaf, type Thing } from './build.ts';
import { keptIndex, presentIn } from './feed.ts';

/** How many ledger ids one question to the index names. */
export const HELD_BATCH = 500;

export interface Parity {
  /** Items Vantage says the index should hold. */
  readonly vantage: number;
  /** Items the hub's ledger says it pushed. */
  readonly ledger: number;
  /** Of the ledger's items, those the index says it holds. */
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

/** The ids the index should hold of one thing, and their collection. */
async function expectedIds(ctx: AppContext, thing: Leaf, id: string): Promise<{ id: string; collection: IndexCollection }[]> {
  if (thing === 'record') return [{ id: indexId('record', id), collection: 'documents' }];
  if (thing === 'item') return [{ id: indexId('item', id), collection: 'work' }];
  if (thing === 'journal') {
    const [workspaceId, day] = id.split('/');
    return [{ id: indexId('journal', workspaceId!, day!), collection: 'documents' }];
  }
  const doc = await documentById(ctx.dbRead, id);
  const head = doc ? await headVersion(ctx.dbRead, doc) : undefined;
  return head ? pagePaths(head).map((path) => ({ id: indexId('page', id, path), collection: 'documents' as const })) : [];
}

export async function reconcileIndex(ctx: AppContext, orgId: string): Promise<Reconciled> {
  const kept = keptIndex(ctx, orgId, 'index-reconcile');
  if (!kept) return { status: 'off', parity: { documents: ZERO, work: ZERO }, missing: 0, gone: 0, lost: 0, unknown: 0, found: 0, membersFailed: 0 };
  const { target, tctx, log } = kept;
  const started = Date.now();
  log.info('index.reconcile.start', {});
  const found = await fillObjectIds(ctx.db, orgId, target, tctx, log);
  const access = accessCache(ctx.dbRead);
  const live = await ctx.dbRead.query<{ id: string; org_id: string; kind: WorkspaceKind; owner_user_id: string | null }>('select id, org_id, kind, owner_user_id from workspaces where org_id = $1 and disabled_at is null', [orgId]);

  // Every access list again, every members group sent whole; a list that changed pushes its workspace again.
  const known = await ctx.dbRead.query<{ workspace_id: string }>('select workspace_id from index_access where org_id = $1 union select workspace_id from index_members where org_id = $1', [orgId]);
  const synced = await syncAccess(ctx.db, orgId, target, tctx, [...live.map((w) => w.id), ...known.map((k) => k.workspace_id)], access, true);
  const queue: { thing: Thing; id: string }[] = [...synced.changed.keys()].map((id) => ({ thing: 'workspace' as const, id }));

  // What Vantage says the index should hold, by id, with the thing it comes from.
  const expected = new Map<string, { collection: IndexCollection; thing: Leaf; thingId: string }>();
  for (const ws of live) {
    if (!(await access(ws)).acl.length) continue;
    for (const t of await presentIn(ctx, ws.id)) {
      for (const e of await expectedIds(ctx, t.thing, t.id)) expected.set(e.id, { collection: e.collection, thing: t.thing, thingId: t.id });
    }
  }
  const ledger = await ctx.dbRead.query<{ id: string; collection: IndexCollection; thing: Leaf; thing_id: string }>('select id, collection, thing, thing_id from index_entries where org_id = $1', [orgId]);
  const inLedger = new Set(ledger.map((l) => l.id));
  let missing = 0;
  let gone = 0;
  let lost = 0;
  let unknown = 0;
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

  // The index's own side: which of the ledger's items it holds.
  const parity: Record<IndexCollection, Parity> = { documents: { ...ZERO }, work: { ...ZERO } };
  for (const collection of ['documents', 'work'] as const) {
    const ids = ledger.filter((l) => l.collection === collection);
    let held = 0;
    for (let i = 0; i < ids.length; i += HELD_BATCH) {
      const batch = ids.slice(i, i + HELD_BATCH);
      const has = await target.held(tctx, collection, batch.map((b) => b.id));
      held += has.held.size;
      unknown += has.unknown.size;
      for (const b of batch) {
        if (has.held.has(b.id) || has.unknown.has(b.id)) continue;
        queue.push({ thing: b.thing, id: b.thing_id });
        lost++;
      }
    }
    parity[collection] = { vantage: [...expected.values()].filter((e) => e.collection === collection).length, ledger: ids.length, held };
    await ctx.db.query('insert into index_parity (org_id, collection, vantage, ledger, held, checked_at) values ($1, $2, $3, $4, $5, now()) on conflict (org_id, collection) do update set vantage = excluded.vantage, ledger = excluded.ledger, held = excluded.held, checked_at = excluded.checked_at', [orgId, collection, parity[collection].vantage, ids.length, held]);
  }

  const rows = [...new Map(queue.map((q) => [`${q.thing}:${q.id}`, q])).values()];
  if (rows.length) {
    await ctx.db.query('insert into index_feed (org_id, thing, thing_id) select $1, unnest($2::text[]), unnest($3::text[])', [orgId, rows.map((r) => r.thing), rows.map((r) => r.id)]);
    await enqueue(ctx.db, { orgId, kind: 'index', payload: {}, dedupeKey: `index:${orgId}` });
  }
  if (unknown) log.warn('index.reconcile.unknown', { unknown });
  log.info('index.reconcile.end', { parity, missing, gone, lost, unknown, found, queued: rows.length, accessChanged: synced.changed.size, membersFailed: synced.failed.size, ms: Date.now() - started });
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
