/**
 * A hub for a bench, started the way it runs in production: `migrate`,
 * then `web` and `worker` as processes of their own against one Postgres
 * and one blob directory, signing in nobody (AUTH_MODE=none). Each hub
 * gets a database of its own on the server it is given, dropped when it
 * stops, so no run reuses another run's renders. The worker
 * sends its metrics to a small OTLP receiver here, so the bench can read
 * the hub's own histograms once the worker has stopped and flushed them.
 * A bench that names its database keeps it, its files, and its keys when
 * the hub stops, and a later hub on the same name takes it up as it
 * stands. The deployed shape runs more than one web process (`webs`),
 * each on its own port, and the bench spreads its people across them.
 * A hub can run from another checkout of the repository (`root`), such as
 * the last release, so a bench can compare two builds on one machine.
 */
import { createHash, randomBytes } from 'node:crypto';
import { mkdirSync, mkdtempSync, openSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Subprocess } from 'bun';
import { connectPostgres } from '../../packages/hub/src/db/postgres.ts';
import { silentLogger } from '../../packages/hub/src/log.ts';

const HERE = join(import.meta.dir, '..', '..');

/** How many requests Bun's own client holds open at once (256 unless set): a bench of many people raises its own, and never the hub's. */
export const CLIENT_LIMIT = 'BUN_CONFIG_MAX_HTTP_REQUESTS';

/** One histogram as the hub exported it, summed over its data points. */
export interface Histogram {
  readonly count: number;
  readonly sum: number;
  readonly max: number;
  readonly bounds: readonly number[];
  readonly buckets: readonly number[];
}

export interface BenchHub {
  readonly url: string;
  /** Every web process's address; one in front by default, more when the bench asks for the deployed shape. */
  readonly urls: readonly string[];
  /** The hub's own database, for a bench that reads its size or dumps it. */
  readonly databaseUrl: string;
  /** The settings its processes run with, for a bench that starts one more of them beside it. */
  readonly env: Readonly<Record<string, string>>;
  readonly logs: string;
  /** Its processes by name (web, web-2, worker), for a bench that reads what each uses. */
  readonly pids: Readonly<Record<string, number>>;
  /** Never resolves; rejects when one of its processes ends before the bench ends it, with the last it logged. */
  readonly fell: Promise<never>;
  /** Stops the worker and the web, and returns the histograms the worker flushed on its way out. */
  stop(): Promise<Map<string, Histogram>>;
  /** Ends both processes at once, for a bench that exits early. */
  kill(): void;
}

interface OtlpPoint { count?: number | string; sum?: number; max?: number; bucketCounts?: (number | string)[]; explicitBounds?: number[] }
interface OtlpBody { resourceMetrics?: { scopeMetrics?: { metrics?: { name: string; histogram?: { dataPoints?: OtlpPoint[] } }[] }[] }[] }

export interface HubOptions {
  /** A dump the hub's database is restored from before it starts, in place of an empty one. */
  readonly restore?: string;
  /** Web processes behind no balancer, each on its own port; the deployed shape runs two. */
  readonly webs?: number;
  /** A database name: made when it is missing, used as it stands when it is there, and kept when the hub stops. */
  readonly database?: string;
  /** Where a named database's files and logs are kept, in place of the machine's temporary folder. */
  readonly files?: string;
  /** The server the hub migrates on when `serverUrl` is a relay in front of it, so only its work pays the relay's delay. */
  readonly straight?: string;
}

export async function startHub(serverUrl: string, env: Record<string, string> = {}, root = HERE, opts: HubOptions = {}): Promise<BenchHub> {
  const main = join(root, 'packages', 'hub', 'src', 'main.ts');
  const name = opts.database ?? `vantage_bench_${Date.now().toString(36)}`;
  // A kept database keeps its files and its keys beside it, so a later hub on it reads what an earlier one wrote.
  const dir = opts.database === undefined ? mkdtempSync(join(tmpdir(), 'vantage-bench-')) : (opts.files ?? join(tmpdir(), `vantage-bench-${name}`));
  mkdirSync(dir, { recursive: true });
  const secret = (what: string): string => (opts.database === undefined ? randomBytes(32).toString('hex') : createHash('sha256').update(`${name}:${what}`).digest('hex'));
  const admin = connectPostgres(serverUrl, silentLogger, { max: 1 });
  const exists = opts.database !== undefined && (await admin.query<{ n: number }>('select count(*)::int as n from pg_database where datname = $1', [name]))[0]!.n > 0;
  if (!exists) await admin.exec(`create database ${name}`);
  const databaseUrl = Object.assign(new URL(serverUrl), { pathname: `/${name}` }).toString();
  const histograms = new Map<string, Histogram>();
  const otlp = Bun.serve({
    port: 0,
    async fetch(req) {
      if (new URL(req.url).pathname === '/v1/metrics') collect(histograms, (await req.json()) as OtlpBody);
      return new Response('{}', { headers: { 'content-type': 'application/json' } });
    },
  });
  const ports: number[] = [];
  for (let i = 0; i < Math.max(1, opts.webs ?? 1); i++) ports.push(await freePort());
  const port = ports[0]!;
  const base: Record<string, string> = {
    DATABASE_URL: databaseUrl,
    PORT: String(port),
    PUBLIC_URL: `http://127.0.0.1:${port}`,
    AUTH_MODE: 'none',
    SESSION_SECRET: secret('session'),
    SECRETS_KEY: secret('secrets'),
    BLOB_PATH: join(dir, 'blobs'),
    // Old versions stay, so every save the bench makes can be ordered and found.
    RETENTION_VERSIONS: '1000',
    // No load balancer waits on this hub, so it stops without draining.
    DRAIN_SECONDS: '0',
    ...env,
  };
  const spawn = (cmd: string, extra: Record<string, string> = {}, args: readonly string[] = [], log = cmd): Subprocess => {
    const out = openSync(join(dir, `${log}.log`), 'a');
    return Bun.spawn([process.execPath, main, cmd, ...args], { cwd: root, env: { ...process.env, [CLIENT_LIMIT]: undefined, ...base, ...extra }, stdout: out, stderr: out });
  };
  const straight = opts.straight ? { DATABASE_URL: Object.assign(new URL(opts.straight), { pathname: `/${name}` }).toString() } : {};
  const migrate = opts.restore && !exists ? spawn('restore', straight, [opts.restore]) : spawn('migrate', straight);
  if ((await migrate.exited) !== 0) throw new Error(`${opts.restore ? 'restore' : 'migrate'} failed:\n${tail(join(dir, `${opts.restore ? 'restore' : 'migrate'}.log`))}`);
  // Every process exports its metrics, as a deployed hub's do, so each reads its gauges from the database at every export.
  // The web processes sample no spans: a deployed process has its own cores for them, and here they would take the cores the bench's people and its database share.
  const metrics = { OTEL_EXPORTER_OTLP_ENDPOINT: `http://127.0.0.1:${otlp.port}`, OTEL_EXPORTER_OTLP_PROTOCOL: 'http/json' };
  const webs = ports.map((p, i) => spawn('web', { PORT: String(p), ...metrics, OTEL_TRACES_SAMPLER: 'always_off' }, [], i ? `web-${i + 1}` : 'web'));
  const worker = spawn('worker', metrics);
  const url = base['PUBLIC_URL']!;
  const urls = ports.map((p) => `http://127.0.0.1:${p}`);
  try {
    for (const [i, u] of urls.entries()) await ready(u, webs[i]!, dir);
  } catch (err) {
    // A hub that never became ready is no one's to stop: left running, it holds the database a later run copies.
    for (const p of [worker, ...webs]) p.kill('SIGKILL');
    await otlp.stop(true);
    await admin.close();
    throw err;
  }
  const processes = [...webs.map((p, i) => [i ? `web-${i + 1}` : 'web', p] as const), ['worker', worker] as const];
  let ending = false;
  const fell = new Promise<never>((_, reject) => {
    for (const [name, p] of processes) void p.exited.then((code) => {
      if (!ending) reject(new Error(`the hub's ${name} process ended by itself with ${p.signalCode ?? code}:\n${tail(join(dir, `${name}.log`))}`));
    });
  });
  // A bench that never waits on this still hears of it from its own failed calls.
  fell.catch(() => undefined);
  return {
    fell,
    url,
    urls,
    databaseUrl,
    env: base,
    logs: dir,
    pids: Object.fromEntries(processes.map(([name, p]) => [name, p.pid])),
    async stop() {
      ending = true;
      worker.kill('SIGTERM');
      await worker.exited;
      for (const web of webs) web.kill('SIGTERM');
      for (const web of webs) await web.exited;
      await otlp.stop(true);
      if (opts.database === undefined) await admin.exec(`drop database ${name} with (force)`);
      await admin.close();
      return histograms;
    },
    kill() {
      ending = true;
      worker.kill('SIGKILL');
      for (const web of webs) web.kill('SIGKILL');
    },
  };
}

function collect(into: Map<string, Histogram>, body: OtlpBody): void {
  for (const rm of body.resourceMetrics ?? [])
    for (const sm of rm.scopeMetrics ?? [])
      for (const m of sm.metrics ?? []) {
        for (const p of m.histogram?.dataPoints ?? []) {
          const buckets = (p.bucketCounts ?? []).map(Number);
          // Exports are cumulative, so the newest point is the whole run.
          into.set(m.name, { count: Number(p.count ?? 0), sum: p.sum ?? 0, max: p.max ?? 0, bounds: p.explicitBounds ?? [], buckets });
        }
      }
}

async function freePort(): Promise<number> {
  const probe = Bun.serve({ port: 0, fetch: () => new Response() });
  const port = probe.port;
  await probe.stop(true);
  if (port === undefined) throw new Error('no free port');
  return port;
}

/** The last lines a process wrote, for an error a CI log shows: the run's temporary folder is gone when it ends. */
function tail(file: string, lines = 40): string {
  try {
    return readFileSync(file, 'utf8').trimEnd().split('\n').slice(-lines).join('\n');
  } catch {
    return `(no ${file})`;
  }
}

async function ready(url: string, web: Subprocess, dir: string): Promise<void> {
  for (let i = 0; i < 300; i++) {
    if (web.exitCode !== null) throw new Error(`the web exited with ${web.exitCode}:\n${tail(join(dir, 'web.log'))}`);
    const ok = await fetch(`${url}/readyz`).then((r) => r.ok, () => false);
    if (ok) return;
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error(`the web never became ready:\n${tail(join(dir, 'web.log'))}`);
}
