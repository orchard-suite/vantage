#!/usr/bin/env bun
/** vantage-hub web|worker|migrate|restore|index-reconcile */
import { hostname } from 'node:os';
import { observeModels } from './models/models.ts';
import { syncBroker } from './events/outbox.ts';
import { syncCatalogPush } from './catalog/push.ts';
import { syncIndexPush } from './indexing/feed.ts';
import { reconcileIndex, UNSLICED } from './indexing/reconcile.ts';
import { ConfigError, loadConfig, type Config } from './config.ts';
import { setTimeZone } from './day.ts';
import { setHubDay } from './db/hub-day.ts';
import { createLogger, type Logger } from './log.ts';
import { startTelemetry } from './telemetry.ts';
import { createHubMetrics, hubMeter, observeIndex, observeProcess, observeQueue, observeBadges, observeCards, observeStarted, observePlans, observeSpend, observeSproutMeasures } from './metrics.ts';
import { sproutUpkeep } from './sprout/upkeep.ts';
import { connectPostgres, type PoolOptions } from './db/postgres.ts';
import { hubTotal, kindOf, PER_CORE, shareOf, type Role } from './db/shares.ts';
import { databasePassword } from './db/auth.ts';
import { migrate } from './db/migrate.ts';
import { loadDump, recordRestore, type Loaded } from './restore/restore.ts';
import { FILE_MAX } from './tracking/write.ts';
import { refreshBindSources } from './documents/save.ts';
import { relayKinds } from './tracking/register.ts';
import { claimKinds } from './tracking/kind-layer.ts';
import { rebandSizes } from './tracking/relabel.ts';
import { backfillGrades } from './tracking/store.ts';
import { backfillLines } from './tracking/open-lines.ts';
import { backfillActivity } from './tracking/active-backfill.ts';
import { takeOnFiled } from './tracking/took-on.ts';
import { watchAsked } from './tracking/asker-watch.ts';
import { backfillShares } from './tracking/goal-shares.ts';
import { retirePersonLines } from './tracking/person-lines.ts';
import { retireStepTasks } from './tracking/step-cards.ts';
import { settleSureConflicts } from './conflicts/settle.ts';
import { closeReplacedAll } from './conflicts/replaced.ts';
import { retireOwnerQuestions } from './tracking/mover-mend.ts';
import { backfillCitations } from './decisions/citations.ts';
import { backfillParts, backfillProposals } from './identity/backfill.ts';
import { backfillUpdated } from './pages/updated.ts';
import { backfillTurnThings } from './sprout/turn-things.ts';
import { retireNarrowing } from './access/retire.ts';
import { createRenderPool } from './render/pool.ts';
import { Load } from './load/load.ts';
import { gatedFetch } from './proving/gate.ts';
import { gaugeDb, measuredBlob, measuredDb, measuredFetch, measuredRender, sampleProcess } from './load/measure.ts';
import { gaugeTurn, turnMeter } from './load/gauge-reader.ts';
import { AREAS, currentWork, waitedForPool } from './load/work.ts';
import { openBlobStore } from './blob/index.ts';
import { heldBlob } from './blob/held.ts';
import { openSecretDrop } from './drop/index.ts';
import type { AppContext } from './context.ts';
import { createHubApp, sproutParts, type Lifecycle } from './web/app.ts';
import { createLive } from './live.ts';
import { createWorker } from './worker/loop.ts';
import { createOidcProvider } from './auth/oidc.ts';
import { createIssuerTokens } from './auth/issuer-token.ts';
import { createConnectorTokens } from './auth/connector-token.ts';
import { defaultRegistry } from '@vantage/connectors';
import { defaultIndexTargets, defaultTargets } from '@vantage/publish';
import { providerFromConfig } from './revise/provider.ts';
import { lanesHandler, lanesOf } from './worker/lanes.ts';
import { publishReleaseFiles } from './web/release-files.ts';
import { runScenario } from './scenario/command.ts';
import { endShared } from './files/session.ts';

const HELP = `vantage-hub <command>

  web       Serve the hub (adds an in-process worker when WORKER_EMBEDDED=true; it
            stalls requests while it renders, so run worker beside it instead)
  worker    Run the render, connector, publication, and maintenance worker,
            and Sprout's upkeep
  migrate   Apply pending database migrations and exit
  scenario [--shape shape.json] [--scale n]
            Migrate an empty database and fill it with made-up data (DEV-3004):
            the small shape, or a census's shape, times the scale
  restore <dump>
            Load a nightly dump (.sql or .sql.gz) into an empty database, count
            every table against the dump, migrate, and record the restore
  index-reconcile [org]
            Run the pass over the search index now, for one organization or
            every one, and print what it found and queued; the worker pushes it
`;

/** The commands that do their work and exit; the rest serve until they are stopped. */
const ONCE: ReadonlySet<string> = new Set(['migrate', 'scenario', 'index-reconcile']);
/** How many bytes of a document's files a process holds in memory, its last read or written. */
const HELD_FILE_BYTES = 32 * 1024 * 1024;

/** A command's context, and the one way to end everything it opened. */
export interface HubContext extends AppContext {
  close(): Promise<void>;
}

/** Runs the worker, and what it keeps up for Sprout beside its jobs (sprout/upkeep.ts), until `stops` end them. */
async function runWorker(ctx: AppContext, stops: (() => Promise<void>)[]): Promise<void> {
  const worker = createWorker(ctx);
  await worker.start();
  stops.push(() => worker.stop());
  const upkeep = sproutUpkeep(ctx);
  await upkeep.start();
  stops.push(() => upkeep.stop());
}

/** The commands that serve people, agents, and jobs: each statement and wait has its caller's limit. A command that runs once, such as a release's migrate, keeps its own. */
const LIMITED: ReadonlySet<string> = new Set(['web', 'worker']);

/** The limits of the work running now, by its kind; work of no kind, or one that waits on purpose, has the longest. */
function limitsOf(config: Config): Pick<PoolOptions, 'limits' | 'backstopMs'> {
  const statement = config.DB_STATEMENT_LIMITS;
  const wait = config.DB_WAIT_LIMITS;
  const longest = { statementMs: Math.max(...Object.values(statement)), waitMs: Math.max(...Object.values(wait)) };
  const byArea = new Map(AREAS.map((a) => [a, { statementMs: statement[a], waitMs: wait[a] }]));
  return { backstopMs: longest.statementMs, limits: () => byArea.get(currentWork()?.area as (typeof AREAS)[number]) ?? longest };
}

/** The roles a serving command plays: a web that runs its worker itself plays its part too. */
function rolesOf(config: Config, cmd: string): Role[] {
  if (cmd === 'worker') return [cmd];
  return ['web', ...(config.WORKER_EMBEDDED ? (['worker'] as const) : [])];
}

/** A serving command's share of the hub's connections, split among its kinds of caller; a command that runs once takes DB_POOL. */
function sizeOf(config: Config, cmd: string): Pick<PoolOptions, 'max' | 'split'> {
  if (!LIMITED.has(cmd)) return { max: config.DB_POOL };
  const share = shareOf(config.DB_CORES, config.DB_PROCESSES, rolesOf(config, cmd));
  return { max: share.max, split: { share, kind: () => kindOf(currentWork()?.area) } };
}

/** Everything a command of the hub works with, as that command needs it. */
export async function buildContext(config: Config, log: Logger, cmd: string): Promise<HubContext> {
  const telemetry = await startTelemetry(log);
  const password = await databasePassword(config);
  const pool = { ...sizeOf(config, cmd), password, onWait: waitedForPool, unit: currentWork, ...(LIMITED.has(cmd) ? limitsOf(config) : {}) };
  // Past this the database holds more connections than its cores answer well: each process took the least it works with.
  const most = config.DB_CORES * PER_CORE;
  if (LIMITED.has(cmd) && hubTotal(config.DB_CORES, config.DB_PROCESSES) > most) log.warn('db.shares.over', { cores: config.DB_CORES, processes: config.DB_PROCESSES, connections: hubTotal(config.DB_CORES, config.DB_PROCESSES), most });
  const primary = connectPostgres(config.DATABASE_URL, log, pool);
  // The ledger stores through the database as it is, so storing it is never counted as work (VAN-3107).
  const load = new Load(primary, log, undefined, config.LOAD_STORE_MS);
  const db = measuredDb(primary, load);
  // A command that runs once reads what it has just written, which a replica may not hold yet; it reads through the primary.
  const dbRead = config.DATABASE_READ_URL && !ONCE.has(cmd) ? measuredDb(connectPostgres(config.DATABASE_READ_URL, log, pool), load, true) : db;
  // A document's files are kept by their hash, so the last ones read or written are answered from memory.
  const blob = heldBlob(measuredBlob(await openBlobStore(config, log), load), { bytes: HELD_FILE_BYTES, holds: (key) => key.startsWith('assets/') });
  const fetchImpl = gatedFetch(measuredFetch(globalThis.fetch, load), config);
  // Only the web takes a typed secret, and only the worker takes an expired one away.
  const drop = cmd === 'web' || cmd === 'worker' ? await openSecretDrop(config, log, fetchImpl) : undefined;
  const connectors = defaultRegistry();
  const targets = defaultTargets();
  const indexTargets = defaultIndexTargets();
  // A gauge reads at every export of the metrics, with no request or job around it: its reads are the loop `gauges`.
  const gauges = gaugeDb(db, load);
  // What the whole hub holds is the same from every process, so the one that has the turn reads it (gauge-reader.ts).
  const turn = LIMITED.has(cmd) ? gaugeTurn(gauges, `${hostname()}:${process.pid}`) : undefined;
  if (turn) {
    const meter = turnMeter(hubMeter(), turn.mine);
    observeQueue(gauges, lanesOf(config), meter);
    observeModels(gauges, meter);
    observeSpend(gauges, meter);
    observeStarted(gauges, meter);
    observePlans(gauges, meter);
    observeCards(gauges, meter);
    observeBadges(gauges, meter);
    observeSproutMeasures(gauges, meter);
    if (config.INDEX_TARGET) observeIndex(gauges, meter);
  }
  observeProcess();
  log.info('hub.plugins', { connectors: connectors.list().map((c) => c.id), targets: targets.list().map((t) => t.id), indexTargets: indexTargets.list().map((t) => t.id) });
  // A command that runs once draws nothing, so it starts no threads.
  const render = measuredRender(createRenderPool({ threads: ONCE.has(cmd) ? 0 : config.RENDER_THREADS, timeoutMs: config.RENDER_TIMEOUT_SECONDS * 1000, maxQueue: config.RENDER_QUEUE, log }), load);
  // Only the web answers requests, so only it checks the issuer's tokens.
  const issuerTokens = cmd === 'web' ? await createIssuerTokens(config, log) : undefined;
  const connectorTokens = cmd === 'web' ? await createConnectorTokens(config, log) : undefined;
  // Ended in the order nothing reaches what is closed: the last metric export reads the database, the
  // ledger then stores what everything noted, and only then do the pools end. A pool left open keeps the
  // process alive, so a command that ran once would never exit.
  const ends: (() => Promise<void>)[] = [() => telemetry.shutdown(), ...(turn ? [turn.end] : []), () => render.close(), () => load.ledger.flush(), ...(dbRead !== db ? [() => dbRead.close()] : []), () => db.close()];
  const close = async (): Promise<void> => {
    for (const end of ends) await end().catch((err: Error) => log.error('hub.close.step.failed', { error: err }));
  };
  return { config, db, dbRead, blob, drop, log, tracer: telemetry.tracer, metrics: createHubMetrics(), load, connectors, targets, indexTargets, fetch: fetchImpl, render, ai: providerFromConfig(config, fetchImpl, log.child({ component: 'ai' })), issuerTokens, connectorTokens, close };
}

/**
 * Applies the migrations and the backfills that follow them; what `migrate` runs, and a restore after it loads.
 * Its work is the loop `migrate`, so none of a release's start is counted under no name (VAN-3107).
 */
function migrateHub(ctx: AppContext, config: Config, log: Logger): Promise<{ applied: string[] }> {
  return ctx.load.loop('migrate', async () => {
    // Taken before the wait for the migrations, so releases that waited together still count in the order they began.
    const started = new Date();
    const out = await migrate(ctx.db, log);
    await claimKinds(ctx.db, started);
    const active = await backfillActivity(ctx.db, log);
    const refreshed = await refreshBindSources(ctx.db, log);
    const cited = await backfillCitations(ctx);
    const named = await backfillParts(ctx);
    await backfillProposals(ctx);
    const dated = await backfillUpdated(ctx);
    const read = await backfillTurnThings(ctx);
    const relaid = await relayKinds(ctx.db, log);
    const rebanded = await rebandSizes(ctx.db, log);
    const graded = await backfillGrades(ctx.db);
    const counted = await backfillLines(ctx.db);
    const shared = await backfillShares(ctx.db);
    const retired = await retirePersonLines(ctx.db);
    const owned = await retireOwnerQuestions(ctx.db);
    const carded = await retireStepTasks(ctx.db);
    const tookOn = await takeOnFiled(ctx.db);
    const watched = await watchAsked(ctx.db);
    const settled = await settleSureConflicts(ctx);
    const moot = await closeReplacedAll(ctx);
    const narrowed = await retireNarrowing(ctx);
    await setHubDay(ctx.db, config.TIME_ZONE);
    await syncBroker(ctx.db, config);
    process.stdout.write(`applied ${out.applied.length}, skipped ${out.skipped}, dated ${active} items by their last write, refreshed sources of ${refreshed} documents, indexed citations of ${cited.documents} documents and ${cited.records} records, named the parts of ${named} documents, read when the pages of ${dated} last changed, kept what ${read} old Sprout turns read and named, laid ${relaid} kinds over their bases again, sized ${rebanded} items on the scale of agent time, graded ${graded} done items, counted the open lines of ${counted} items, gave ${shared} goal links their child's weight as a share, asked ${retired} person lines as questions, retired ${narrowed.lifted + narrowed.moved} narrowings (${narrowed.moved} moved into areas${narrowed.left ? `, ${narrowed.left} left with nowhere to go` : ''}), took back ${owned} questions of who owns an item, moved ${carded} step tasks onto their work as cards, took on ${tookOn} items their own team filed, set ${watched} requests to tell their askers, settled ${settled} conflicts an agent was sure of, closed ${moot} over a record that no longer stands\n`);
    return out;
  });
}

/** Waits for the database to answer: on a first install it may still be starting, and a pod that waits beats one that fails. */
async function reachable(ctx: HubContext, log: Logger): Promise<void> {
  for (let attempt = 1; ; attempt++) {
    try {
      await ctx.db.query('select 1 as ok');
      return;
    } catch (err) {
      if (attempt >= 60) throw err;
      log.info('migrate.waiting', { attempt, error: (err as Error).message });
      await sleep(2000);
    }
  }
}

export async function main(argv: string[]): Promise<number> {
  const cmd = argv[0] ?? 'help';
  if (cmd === 'help' || cmd === '--help') {
    process.stdout.write(HELP);
    return 0;
  }
  let config: Config;
  try {
    config = loadConfig();
  } catch (err) {
    if (err instanceof ConfigError) {
      process.stderr.write(`${err.message}\n`);
      return 2;
    }
    throw err;
  }
  setTimeZone(config.TIME_ZONE);
  const log = createLogger(config.LOG_LEVEL, undefined, { service: 'vantage-hub', cmd });
  log.info('hub.start', { cmd, timeZone: config.TIME_ZONE, authMode: config.AUTH_MODE, blob: config.BLOB_DRIVER, workerEmbedded: config.WORKER_EMBEDDED, port: config.PORT });
  // A restore loads the dump before anything else opens the database.
  let loaded: Loaded | undefined;
  if (cmd === 'restore') {
    const file = argv[1];
    if (!file) {
      process.stderr.write(`restore needs the dump file\n${HELP}`);
      return 1;
    }
    loaded = await loadDump(config.DATABASE_URL, file, log, await databasePassword(config));
  }
  const ctx = await buildContext(config, log, cmd === 'restore' ? 'migrate' : cmd);
  // A process that serves or works says how it is each minute; what it noted is stored before it stops.
  if (cmd === 'web' || cmd === 'worker') sampleProcess(ctx.load.ledger, cmd);
  // Run last to first: what a command adds stops before the context it works in closes.
  const stops: (() => Promise<void>)[] = [() => ctx.close(), () => endShared(ctx)];
  const shutdown = async (signal: string): Promise<void> => {
    log.info('hub.shutdown.start', { signal });
    for (const stop of stops.reverse()) await stop().catch((err: Error) => log.error('hub.shutdown.step.failed', { error: err }));
    log.info('hub.shutdown.end', {});
    process.exit(0);
  };
  // An error nobody waited on ends the process, as Bun would, but leaves a log line first.
  for (const event of ['uncaughtException', 'unhandledRejection'] as const) {
    process.on(event, (err: unknown) => {
      log.error('process.crash', { event, error: err instanceof Error ? err : new Error(String(err)) });
      process.exit(1);
    });
  }
  process.on('SIGINT', () => void shutdown('SIGINT'));
  process.on('SIGTERM', () => void shutdown('SIGTERM'));

  switch (cmd) {
    case 'migrate': {
      await reachable(ctx, log);
      await migrateHub(ctx, config, log);
      await ctx.close();
      return 0;
    }
    case 'scenario': {
      await reachable(ctx, log);
      await migrateHub(ctx, config, log);
      try {
        process.stdout.write(await runScenario(ctx.db, argv.slice(1), log));
      } catch (err) {
        process.stderr.write(`${(err as Error).message}\n`);
        await ctx.close();
        return 1;
      }
      await ctx.close();
      return 0;
    }
    case 'restore': {
      const out = await migrateHub(ctx, config, log);
      const r = await recordRestore(ctx.db, loaded!, out.applied, log);
      // A dump carries no planner statistics; without them the first reads after a restore plan blind until autovacuum gets round to it.
      const analyzed = Date.now();
      await ctx.db.exec('analyze');
      log.info('restore.analyzed', { seconds: (Date.now() - analyzed) / 1000 });
      process.stdout.write(`restore ${r.id}: ${r.tables} tables, ${r.rows} rows from ${r.source}, ${r.matched ? 'every table matched the dump' : `${r.mismatches.length} tables did not match: ${r.mismatches.map((m) => `${m.table} ${m.database} of ${m.dump}`).join(', ')}`}\n`);
      await ctx.close();
      return r.matched ? 0 : 1;
    }
    case 'index-reconcile': {
      const orgs = argv[1] ? [argv[1]] : (await ctx.db.query<{ id: string }>('select id from orgs order by id')).map((o) => o.id);
      let off = false;
      for (const orgId of orgs) {
        const r = await ctx.load.loop('index reconcile', () => reconcileIndex(ctx, orgId, 'whole', new Date(), UNSLICED));
        off ||= r.status === 'off';
        const counts = (['documents', 'work'] as const).map((c) => `${c} vantage=${r.parity[c].vantage} ledger=${r.parity[c].ledger} held=${r.parity[c].held}`).join(', ');
        process.stdout.write(`${orgId}: ${r.status}; ${counts}; missing=${r.missing} gone=${r.gone} lost=${r.lost} unknown=${r.unknown} objectIdsFound=${r.found} membersFailed=${r.membersFailed}\n`);
      }
      await ctx.close();
      return off ? 1 : 0;
    }
    case 'worker': {
      await syncBroker(ctx.db, config);
      await syncCatalogPush(ctx.db, config);
      await syncIndexPush(ctx.db, config);
      await runWorker(ctx, stops);
      return await new Promise<number>(() => undefined);
    }
    case 'web': {
      const oidc = config.AUTH_MODE === 'oidc' ? await createOidcProvider(config, log) : undefined;
      // Each commit keeps its broker event only while a broker is set (VAN-6002).
      await syncBroker(ctx.db, config);
      log.info('hub.broker', { broker: config.BROKER ?? null });
      // Each change queues a catalog push only while the hub pushes to one (VAN-3021).
      await syncCatalogPush(ctx.db, config);
      log.info('hub.catalog', { push: Boolean(config.CATALOG_PUSH) });
      // Each change queues an index push only while the hub keeps a search index (VAN-3084).
      await syncIndexPush(ctx.db, config);
      log.info('hub.index', { target: config.INDEX_TARGET ?? null });
      const lifecycle: Lifecycle = { draining: false };
      const live = createLive(ctx.db, log);
      // Sprout's conversations run on their hosts: a web copy only hands each its messages, stops, and answers.
      const sprout = sproutParts(ctx);
      // This release's browser files go where every copy reads them before this copy takes a request,
      // so no release takes an open page's code away, and no copy lacks a newer page's.
      try {
        const r = await publishReleaseFiles(ctx.db, ctx.blob);
        log.info('hub.release-files', { put: r.put, cleared: r.cleared });
      } catch (err) {
        log.warn('hub.release-files.failed', { error: err as Error });
      }
      const app = createHubApp(ctx, { oidc, live, lifecycle, sprout });
      if (config.WORKER_EMBEDDED) await runWorker(ctx, stops);
      // A request body may be as large as the largest file an item takes, streamed (FILE_MAX).
      const server = Bun.serve({ port: config.PORT, fetch: (req, server) => app.fetch(req, { peer: server.requestIP(req)?.address }), idleTimeout: 0, maxRequestBodySize: FILE_MAX + 1024 ** 2 });
      // Drain: fail readiness so new requests go elsewhere, end the live streams so their
      // clients reconnect to another pod, let requests in flight finish, then close.
      stops.push(async () => {
        lifecycle.draining = true;
        log.info('hub.drain.start', { drainSeconds: config.DRAIN_SECONDS, graceSeconds: config.SHUTDOWN_GRACE_SECONDS });
        await sleep(config.DRAIN_SECONDS * 1000);
        const streams = live.closeAll() + sprout.conversations.closeAll() + sprout.lists.closeAll();
        const finished = await Promise.race([server.stop(false).then(() => true), sleep(config.SHUTDOWN_GRACE_SECONDS * 1000).then(() => false)]);
        if (!finished) await server.stop(true);
        log.info('hub.drain.end', { streams, finished, pending: server.pendingRequests });
      });
      // Each lane's wait, on a port only the cluster reaches, for the autoscaler (VAN-4002).
      if (config.LANES_PORT) {
        const lanesServer = Bun.serve({ port: config.LANES_PORT, fetch: lanesHandler(ctx.db, lanesOf(config)) });
        stops.push(() => lanesServer.stop(true));
      }
      log.info('hub.listening', { url: config.PUBLIC_URL, port: config.PORT, lanesPort: config.LANES_PORT || null });
      return await new Promise<number>(() => undefined);
    }
    default:
      process.stderr.write(`unknown command ${cmd}\n${HELP}`);
      return 1;
  }
}

if (import.meta.main) {
  main(process.argv.slice(2)).then((code) => {
    if (code !== 0) process.exit(code);
  });
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
