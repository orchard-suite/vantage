/**
 * The index feed (VAN-3084): every save of a page, a record, a journal day,
 * or a tracked item, and every archive or restore of a workspace, queues a
 * row in `index_feed` in the transaction that made it (the triggers in
 * migration 0084, and `queueIndex` for a store with no trigger). The
 * worker takes the rows in position order, builds what the index should
 * hold of each thing now, and sends the index the puts and the removals
 * that make it so. The index's ledger (`index_entries`) says what it holds,
 * so a page a save took away and an archived workspace's things become
 * removals. A failed push keeps its rows with a later try, longer each
 * time; nothing is dropped.
 *
 * A row for a whole workspace (a save that moved it, or a changed access
 * list) never pushes the workspace in its own pass: it queues a row for
 * each thing in it, behind it, so every pass holds at most a batch of
 * things. A job stops taking batches once its slice is spent and leaves
 * the rest to the next job, so no push holds a worker for long, however
 * slow the index answers.
 */
import { createHash } from 'node:crypto';
import { changeId, INDEX_SCHEMAS, type IndexChange, type IndexTarget } from '@vantage/publish';
import type { AppContext } from '../context.ts';
import type { Config } from '../config.ts';
import type { Db } from '../db/db.ts';
import { secretResolver } from '../secrets.ts';
import { enqueue } from '../worker/jobs.ts';
import { retryAfter } from '../events/outbox.ts';
import { buildThing, type Built, type Leaf, type Thing } from './build.ts';
import { accessCache, keepAccess, syncAccess } from './access.ts';
import { journalDaysIn, journalThing } from './journal.ts';
import { accessView } from '../access/narrowing.ts';

/** How many feed rows one pass takes at a time. */
export const FEED_BATCH = 100;

/** How long one index job takes batches before it leaves the rest to the next job, so no job holds a worker for long. */
export const SLICE_MS = 120_000;

/** Writes the hub's index setting where every trigger can see it: a row when it keeps an index, none when it does not. */
export async function syncIndexPush(db: Db, config: Pick<Config, 'INDEX_TARGET'>): Promise<void> {
  if (config.INDEX_TARGET) await db.query('insert into index_push (target) values ($1) on conflict (singleton) do update set target = excluded.target, updated_at = now()', [config.INDEX_TARGET]);
  else await db.query('delete from index_push');
}

/** Queues one thing's change inside the caller's transaction, for a store the triggers do not watch; does nothing when no index is kept. */
export async function queueIndex(tx: Db, orgId: string, thing: Thing, thingId: string): Promise<void> {
  const rows = await tx.query<{ position: string }>('insert into index_feed (org_id, thing, thing_id) select $1, $2, $3 where exists (select 1 from index_push) returning position', [orgId, thing, thingId]);
  if (rows.length) await enqueue(tx, { orgId, kind: 'index', payload: {}, dedupeKey: `index:${orgId}` });
}

/** The version of the schemas this hub registers; a change to them is registered again before the next push. */
export const SCHEMA_VERSION = createHash('sha256').update(JSON.stringify(INDEX_SCHEMAS)).digest('hex').slice(0, 16);

export interface Indexed {
  readonly status: 'off' | 'pushed';
  readonly put: number;
  readonly removed: number;
  readonly failed: number;
  /** When the next waiting row is due, if one waits. */
  readonly next: Date | null;
}

interface FeedRow {
  readonly position: string;
  readonly thing: Thing;
  readonly thing_id: string;
  readonly attempts: number;
}

/** Everything a workspace holds now that the index may: its documents, records, items, and journal days. */
export async function presentIn(ctx: AppContext, workspaceId: string): Promise<{ thing: Leaf; id: string }[]> {
  const rows = await ctx.db.query<{ thing: Leaf; id: string }>(
    `select 'document' as thing, d.id from documents d ${accessView('array[$1]', "''", "'{}'")} where d.workspace_id = $1 and not document_restricted(d.id, d.folder_id, av)
     union all select 'record', d.id from decisions d join decision_registries r on r.id = d.registry_id where r.workspace_id = $1
     union all select 'item', id from items where workspace_id = $1`,
    [workspaceId],
  );
  const days = (await journalDaysIn(ctx, workspaceId)).map((d) => ({ thing: 'journal' as const, id: journalThing(workspaceId, d) }));
  return [...rows, ...days];
}

/** What a workspace holds and whatever the ledger says the index holds of it. */
async function thingsIn(ctx: AppContext, orgId: string, workspaceId: string): Promise<{ thing: Leaf; id: string }[]> {
  const held = await ctx.db.query<{ thing: Leaf; id: string }>('select thing, thing_id as id from index_entries where org_id = $1 and workspace_id = $2', [orgId, workspaceId]);
  return [...(await presentIn(ctx, workspaceId)), ...held];
}

/** One pass over what is due: bring access in step, build, push in order, keep the ledger, and say when the rest is due. */
async function pass(ctx: AppContext, orgId: string, target: IndexTarget, tctx: Parameters<IndexTarget['apply']>[0], now: Date, rows: readonly FeedRow[]): Promise<{ put: number; removed: number; failed: number; done: number }> {
  const access = accessCache(ctx.dbRead);
  // Who may find a workspace's things first, so a members group holds its people before an item grants it.
  const synced = await syncAccess(ctx.db, orgId, target, tctx, rows.filter((r) => r.thing === 'access' || r.thing === 'workspace').map((r) => r.thing_id), access);
  // A workspace row stands for every thing in it, and an access row too when the list changed: each thing is queued behind it, for the passes after this one. One whose members group failed waits, and queues them on its next try.
  for (const r of rows) {
    if (synced.failed.has(r.thing_id) || !(r.thing === 'workspace' || (r.thing === 'access' && synced.changed.has(r.thing_id)))) continue;
    const inside = [...new Map((await thingsIn(ctx, orgId, r.thing_id)).map((t) => [`${t.thing}:${t.id}`, t])).values()];
    // Due at the pass's own time, so this job takes them while its slice lasts.
    if (inside.length) await ctx.db.query('insert into index_feed (org_id, thing, thing_id, next_at) select $1, unnest($2::text[]), unnest($3::text[]), $4', [orgId, inside.map((t) => t.thing), inside.map((t) => t.id), now]);
  }
  // Each thing once, at the place of its first row.
  const things = new Map<string, { thing: Leaf; id: string; rows: Set<string> }>();
  for (const r of rows) {
    if (r.thing === 'access' || r.thing === 'workspace') continue;
    const key = `${r.thing}:${r.thing_id}`;
    const at = things.get(key) ?? { thing: r.thing, id: r.thing_id, rows: new Set<string>() };
    at.rows.add(r.position);
    things.set(key, at);
  }
  const changes: IndexChange[] = [];
  const plan: { key: string; built: Built[]; ids: string[] }[] = [];
  for (const [key, t] of things) {
    const built = await buildThing(ctx, t.thing, t.id, access);
    const held = await ctx.db.query<{ id: string; collection: 'documents' | 'work' }>('select id, collection from index_entries where org_id = $1 and thing = $2 and thing_id = $3', [orgId, t.thing, t.id]);
    const keep = new Set(built.map((b) => b.item.id));
    const mine: IndexChange[] = [...built.map((b) => ({ op: 'put' as const, item: b.item })), ...held.filter((h) => !keep.has(h.id)).map((h) => ({ op: 'remove' as const, id: h.id, collection: h.collection }))];
    changes.push(...mine);
    plan.push({ key, built, ids: mine.map(changeId) });
  }
  let done = new Set<string>();
  let reason = '';
  try {
    const r = changes.length ? await target.apply(tctx, changes) : { done: [], failed: [] };
    done = new Set(r.done);
    reason = r.failed.map((f) => `${f.id}: ${f.reason}`).join('; ');
  } catch (err) {
    reason = (err as Error).message;
  }
  const ok = new Set<string>();
  let put = 0;
  let removed = 0;
  for (const p of plan) {
    if (!p.ids.every((id) => done.has(id))) continue;
    ok.add(p.key);
    const t = things.get(p.key)!;
    const keep = p.built.map((b) => b.item.id);
    removed += (await ctx.db.query<{ id: string }>('delete from index_entries where org_id = $1 and thing = $2 and thing_id = $3 and not (id = any($4::text[])) returning id', [orgId, t.thing, t.id, keep])).length;
    for (const b of p.built) {
      await ctx.db.query('insert into index_entries (org_id, id, collection, thing, thing_id, workspace_id, pushed_at) values ($1, $2, $3, $4, $5, $6, $7) on conflict (org_id, id) do update set collection = excluded.collection, thing = excluded.thing, thing_id = excluded.thing_id, workspace_id = excluded.workspace_id, pushed_at = excluded.pushed_at', [orgId, b.item.id, b.item.collection, b.thing, b.thingId, b.workspaceId, now]);
      put++;
    }
  }
  // A row is done once every thing it stood for is, and its members group; the rest wait for their next try.
  const failedRows = new Set<string>();
  for (const [key, t] of things) if (!ok.has(key)) for (const r of t.rows) failedRows.add(r);
  for (const r of rows) if ((r.thing === 'access' || r.thing === 'workspace') && synced.failed.has(r.thing_id)) failedRows.add(r.position);
  if (synced.failed.size) reason = [reason, ...[...synced.failed].map(([id, why]) => `members of ${id}: ${why}`)].filter(Boolean).join('; ');
  // A changed access list is the index's once its things are queued behind it: their rows are kept until the index takes them.
  for (const [ws, acl] of synced.changed) {
    if (!rows.some((r) => r.thing_id === ws && (r.thing === 'access' || r.thing === 'workspace') && failedRows.has(r.position))) await keepAccess(ctx.db, orgId, ws, acl);
  }
  const settled = rows.filter((r) => !failedRows.has(r.position)).map((r) => r.position);
  if (settled.length) await ctx.db.query('delete from index_feed where position = any($1::bigint[])', [settled]);
  for (const r of rows.filter((x) => failedRows.has(x.position))) {
    const attempts = r.attempts + 1;
    await ctx.db.query('update index_feed set attempts = $2, next_at = $3, last_error = $4 where position = $1', [r.position, attempts, new Date(now.getTime() + retryAfter(attempts) * 1000), (reason || 'the index did not take it').slice(0, 500)]);
  }
  return { put, removed, failed: failedRows.size, done: settled.length };
}

/** Registers the schemas once per version, before the first push that needs them. */
async function registered(ctx: AppContext, target: IndexTarget, tctx: Parameters<IndexTarget['register']>[0]): Promise<void> {
  const row = (await ctx.db.query<{ version: string }>('select version from index_schemas where target = $1', [target.id]))[0];
  if (row?.version === SCHEMA_VERSION) return;
  await target.register(tctx, Object.values(INDEX_SCHEMAS));
  await ctx.db.query('insert into index_schemas (target, version) values ($1, $2) on conflict (target) do update set version = excluded.version, registered_at = now()', [target.id, SCHEMA_VERSION]);
}

export interface Kept {
  readonly target: IndexTarget;
  readonly tctx: Parameters<IndexTarget['apply']>[0];
  readonly log: AppContext['log'];
}

/** The index the hub keeps for an organization and how to reach it; none, logged, when INDEX_TARGET names none. */
export function keptIndex(ctx: AppContext, orgId: string, task: string): Kept | undefined {
  const target = ctx.config.INDEX_TARGET ? ctx.indexTargets.get(ctx.config.INDEX_TARGET) : undefined;
  const log = ctx.log.child({ task, orgId, target: ctx.config.INDEX_TARGET ?? null });
  if (!target) {
    log.info('index.off', { reason: ctx.config.INDEX_TARGET ? `no index target ${ctx.config.INDEX_TARGET}` : 'INDEX_TARGET is not set' });
    return undefined;
  }
  return { target, log, tctx: { config: target.configSchema.parse(JSON.parse(ctx.config.INDEX_TARGET_CONFIG)), secrets: secretResolver(ctx.db, ctx.config.SECRETS_KEY, orgId, log), log, now: () => new Date(), fetch: ctx.fetch } };
}

/** Sends an organization's due feed rows to the index, in order, until its slice is spent, and queues the next job for the earliest row that waits. */
export async function runIndex(ctx: AppContext, orgId: string, now = new Date(), sliceMs = SLICE_MS): Promise<Indexed> {
  const kept = keptIndex(ctx, orgId, 'index');
  if (!kept) return { status: 'off', put: 0, removed: 0, failed: 0, next: null };
  const { target, tctx, log } = kept;
  let put = 0;
  let removed = 0;
  let failed = 0;
  const until = Date.now() + sliceMs;
  try {
    await registered(ctx, target, tctx);
    for (;;) {
      // The hub's clock tells milliseconds and the database's microseconds, so `now` stands for the whole of its millisecond: a row queued just before this job is due.
      const rows = await ctx.db.query<FeedRow>("select position, thing, thing_id, attempts from index_feed where org_id = $1 and next_at < $2::timestamptz + interval '1 millisecond' order by position limit $3", [orgId, now, FEED_BATCH]);
      if (!rows.length) break;
      const r = await pass(ctx, orgId, target, tctx, now, rows);
      put += r.put;
      removed += r.removed;
      failed += r.failed;
      // A batch the index refused whole waits for its next try rather than spinning.
      if (!r.done) break;
      // The slice is spent: the rows still due are the next job's, queued below.
      if (Date.now() >= until) break;
    }
  } catch (err) {
    // The schemas did not register: every due row waits for the next try.
    log.warn('index.register.failed', { error: (err as Error).message });
    await ctx.db.query("update index_feed set attempts = attempts + 1, next_at = $2 + make_interval(secs => least(3600, 15 * power(2, attempts))), last_error = $3 where org_id = $1 and next_at <= $2", [orgId, now, (err as Error).message.slice(0, 500)]);
  }
  const wait = (await ctx.db.query<{ next: Date | null }>('select min(next_at) as next from index_feed where org_id = $1', [orgId]))[0]?.next ?? null;
  const next = wait ? new Date(wait) : null;
  if (next) await enqueue(ctx.db, { orgId, kind: 'index', payload: {}, runAt: next, dedupeKey: `index:${orgId}` });
  ctx.metrics.indexPushes.add(put, { outcome: 'put' });
  ctx.metrics.indexPushes.add(removed, { outcome: 'removed' });
  ctx.metrics.indexPushes.add(failed, { outcome: 'failed' });
  log.info('index.pushed', { put, removed, failed, next: next?.toISOString() ?? null });
  return { status: 'pushed', put, removed, failed, next };
}
