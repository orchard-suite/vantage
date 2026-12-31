/**
 * A whole hub in memory: its database a copy of one migrated PGlite
 * template per process, its files in memory, and no network of its own.
 * Sprout's evals run each case on one (VAN-5042 point 21), on the eval rig
 * and inside a running hub before an estate's instructions go live; the
 * tests build their contexts on it too.
 */
import { trace, type Meter } from '@opentelemetry/api';
import { PGlite, type PGliteOptions } from '@electric-sql/pglite';
import { pg_trgm } from '@electric-sql/pglite/contrib/pg_trgm';
import { createRegistry, type Connector } from '@vantage/connectors';
import { defaultTargets, IndexTargetRegistry, type IndexTarget } from '@vantage/publish';
import { syncBroker } from './events/outbox.ts';
import { syncCatalogPush } from './catalog/push.ts';
import { syncIndexPush } from './indexing/feed.ts';
import { connectPglite, outOfRoom } from './db/pglite.ts';
import { migrate } from './db/migrate.ts';
import { backfillActivity } from './tracking/active-backfill.ts';
import { memoryBlobStore } from './blob/blob.ts';
import { loadConfig, type Config } from './config.ts';
import { silentLogger } from './log.ts';
import { createHubMetrics, createLoadMetrics } from './metrics.ts';
import type { AppContext } from './context.ts';
import type { Db } from './db/db.ts';
import { createRenderPool } from './render/pool.ts';
import { providerFromConfig } from './revise/provider.ts';
import { Load } from './load/load.ts';
import { measuredBlob, measuredDb, measuredFetch, measuredRender } from './load/measure.ts';

/** What a hub in memory is set up with when its caller names nothing else. */
export const SCRATCH_ENV: Readonly<Record<string, string>> = {
  DATABASE_URL: 'pglite://memory',
  PUBLIC_URL: 'http://hub.test',
  AUTH_MODE: 'none',
  SESSION_SECRET: 'scratch-session-secret-scratch-session',
  SECRETS_KEY: 'scratch-secrets-key-scratch-secrets-k',
  RENDER_THREADS: '0',
};

export interface ScratchOptions {
  readonly env?: Readonly<Record<string, string>>;
  /** Connectors it registers; none when absent. */
  readonly connectors?: readonly Connector[];
  /** Every request it makes; each fails when absent. */
  readonly fetch?: typeof fetch;
  readonly indexTargets?: readonly IndexTarget[];
  /** A meter its metrics and timings record on; none records nothing. */
  readonly meter?: Meter;
  /** Wraps the database before anything reads it, as the tests do to hold each query to its scope. */
  readonly wrap?: (db: Db) => Db;
  /** The migrated database it runs on; a copy of the template, its own, when absent. */
  readonly db?: Db;
}

export interface Template {
  /** The migrated database's files, which every copy starts from. */
  readonly dump: Blob;
  /** Postgres compiled once, so a copy only loads the files. */
  readonly options: PGliteOptions;
}

let template: Promise<Template> | undefined;

/** Postgres compiled, for every database this process starts. */
export async function compiledPostgres(): Promise<PGliteOptions> {
  const file = (name: string) => Bun.file(new URL(name, import.meta.resolve('@electric-sql/pglite')));
  const [pglite, initdb, data] = await Promise.all([file('pglite.wasm').arrayBuffer(), file('initdb.wasm').arrayBuffer(), file('pglite.data').arrayBuffer()]);
  return { pgliteWasmModule: await WebAssembly.compile(pglite), initdbWasmModule: await WebAssembly.compile(initdb), fsBundle: new Blob([data]), extensions: { pg_trgm } };
}

/**
 * One migrated database per process, which each hub in memory starts a
 * copy of. A copy costs a fraction of starting a database and running every
 * migration.
 */
export function migratedTemplate(): Promise<Template> {
  template ??= (async () => {
    const options = await compiledPostgres();
    const pg = await PGlite.create(options);
    const db = connectPglite(pg);
    await migrate(db, silentLogger);
    await backfillActivity(db, silentLogger);
    // Tests set the clock back and back-date events, so the log's months reach a year behind (VAN-3122).
    await pg.query("select item_event_months(now() - interval '1 year', now() + interval '3 months')");
    // Written out, a copy starts without replaying the migrations' log.
    await pg.exec('checkpoint');
    const dump = await pg.dumpDataDir('none');
    await pg.close();
    return { dump, options };
  })();
  return template;
}

/** A database of its own, started from a migrated template. */
export async function migratedCopy(from: Promise<Template> = migratedTemplate()): Promise<PGlite> {
  const { dump, options } = await from;
  // A start with no room aborts the runtime, and every later start in the process fails; the error names what the process holds.
  return PGlite.create({ ...options, loadDataDir: dump }).catch((e: unknown) => Promise.reject(outOfRoom(e)));
}

/** A whole hub's context in memory. */
export async function scratchContext(opts: ScratchOptions = {}): Promise<AppContext> {
  const config: Config = loadConfig({ ...SCRATCH_ENV, ...(opts.env ?? {}) });
  const connected = opts.db ?? connectPglite(await migratedCopy());
  const raw = opts.wrap ? opts.wrap(connected) : connected;
  const load = new Load(raw, silentLogger, createLoadMetrics(opts.meter));
  const db = measuredDb(raw, load);
  await syncBroker(db, config);
  await syncCatalogPush(db, config);
  await syncIndexPush(db, config);
  const fetchImpl: typeof fetch = measuredFetch(opts.fetch ?? noNetwork(), load);
  const render = measuredRender(createRenderPool({ threads: config.RENDER_THREADS, timeoutMs: config.RENDER_TIMEOUT_SECONDS * 1000, maxQueue: config.RENDER_QUEUE, log: silentLogger }), load);
  return { config, db, dbRead: db, blob: measuredBlob(memoryBlobStore(), load), log: silentLogger, tracer: trace.getTracer('scratch'), metrics: createHubMetrics(opts.meter), load, connectors: createRegistry(opts.connectors ?? []), targets: defaultTargets(), indexTargets: (opts.indexTargets ?? []).reduce((r, x) => r.register(x), new IndexTargetRegistry()), fetch: fetchImpl, render, ai: providerFromConfig(config, fetchImpl, silentLogger) };
}

/** A fetch that answers every request with a failure, so a hub in memory that reaches the network fails loudly. */
export function noNetwork(): typeof fetch {
  return Object.assign(async (_input: string | URL | Request, _init?: RequestInit) => new Response('no network in a hub in memory', { status: 599 }), { preconnect: () => undefined });
}

/** From here on the hub holds a new item to the labels its kind requires, as a real one does; its world, made before, may have left them out. */
export function tighten(ctx: AppContext): void {
  delete (ctx as { loose?: true | undefined }).loose;
}
