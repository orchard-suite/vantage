/**
 * The hub at the size an estate's move off Jira leaves it (VAN-3077):
 * about 51,000 live mirrored items, 32,000 archived ones, 165,000 comments,
 * and 50 GB of files, made up from a seed (jira-scale/tickets.ts). Starts
 * a hub in the deployed shape on the Postgres in the container it is given
 * (hub-process.ts), and grows it in three steps, measuring after each:
 *
 *   today    a few hundred items, the size the hub is now
 *   live     every live project, mirrored in
 *   archived every closed project, copied once and archived
 *
 * After each step it times the reads people and agents make in a live
 * workspace (jira-scale/measure.ts). The difference between `live` and
 * `archived` is what archived workspaces cost a reader. At the end it
 * reads where the bytes are (database, file store), and times the nightly
 * backup and a restore of it. Loading is itself the measure of how fast
 * tickets and files come in. The hub's database and files are dropped
 * when the bench ends.
 *
 *   docker run -d --rm --name vantage-scale -e POSTGRES_PASSWORD=pw -p 55440:5432 postgres:17
 *   bun scripts/bench/jira-scale.ts --server postgres://postgres:pw@localhost:55440/postgres \
 *     --container vantage-scale [--files-gb 50] [--runs 20] [--fraction 1] [--json out.json] [--keep-dump hub.sql.gz]
 *
 * With --from-dump hub.sql.gz in place of a load, it starts from a dump a
 * full run kept, measures, drops the archived projects' work, and measures
 * again, so a change is measured in minutes.
 */
import { mkdirSync, mkdtempSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { startHub } from './hub-process.ts';
import { Person } from './tracking/load.ts';
import { Door } from './tracking/tasks.ts';
import { MOVE, personOf, projects, type Plan } from './jira-scale/tickets.ts';
import { loadProject, type LoadedProject, type Throughput } from './jira-scale/load.ts';
import { benchIssuer, BENCH_AUDIENCE, mirrorSync, type MirrorThroughput } from './jira-scale/mirror.ts';
import { folderBytes, reads, shell, type Timing } from './jira-scale/measure.ts';
import { connectPostgres } from '../../packages/hub/src/db/postgres.ts';
import { silentLogger } from '../../packages/hub/src/log.ts';
import { dropTrackedWork } from '../../packages/hub/src/workspace-lifecycle.ts';

const args = process.argv.slice(2);
const opt = (name: string, fallback?: string): string => {
  const i = args.indexOf(`--${name}`);
  const v = i >= 0 ? args[i + 1] : fallback;
  if (v === undefined) throw new Error(`--${name} is needed`);
  return v;
};
const RUNS = Number(opt('runs', '20'));
/** A share of the full plan, to try the bench small: projects stay, their tickets, comments, and files shrink. */
const FRACTION = Number(opt('fraction', '1'));
const PLAN: Plan = { ...MOVE, live: { projects: MOVE.live.projects, tickets: Math.round(MOVE.live.tickets * FRACTION) }, archived: { projects: MOVE.archived.projects, tickets: Math.round(MOVE.archived.tickets * FRACTION) }, comments: Math.round(MOVE.comments * FRACTION), fileBytes: Number(opt('files-gb', '50')) * FRACTION * 1024 ** 3 };
/** The hub as it is now: a few hundred items in a few workspaces. */
const TODAY: Plan = { ...PLAN, seed: 11, live: { projects: 3, tickets: 400 }, archived: { projects: 0, tickets: 0 }, names: { live: 'TD', archived: 'TA', title: 'Today' }, comments: 800, fileBytes: PLAN.fileBytes * (400 / (PLAN.live.tickets + PLAN.archived.tickets)) };
const container = opt('container');
const log = (line: string): void => console.error(`${new Date().toISOString().slice(11, 19)} ${line}`);

const scratch = mkdtempSync(join(tmpdir(), 'vantage-scale-'));
const blobs = join(scratch, 'blobs');
mkdirSync(blobs);
/** A dump a full run kept: the hub starts from it, measures with its archived projects, drops their work, and measures again. */
const FROM = args.includes('--from-dump') ? opt('from-dump') : undefined;
const issuer = await benchIssuer(BENCH_AUDIENCE);
const hub = await startHub(opt('server'), { AUTH_MODE: 'proxy', LOG_LEVEL: 'warn', BLOB_DRIVER: 'fs', BLOB_PATH: blobs, CONNECTOR_ISSUER: issuer.url, CONNECTOR_AUDIENCE: BENCH_AUDIENCE }, undefined, FROM ? { restore: FROM } : {});
const db = connectPostgres(hub.databaseUrl, silentLogger, { max: 2 });
const pool = new Uint8Array(randomBytes(64 * 1024 ** 2));

interface Step {
  readonly name: string;
  readonly items: number;
  readonly archivedItems: number;
  readonly reads: Record<string, readonly Timing[]>;
}

const steps: Step[] = [];
const throughput: (Throughput & { readonly project: string; readonly archived: boolean })[] = [];
let failed = false;
try {
  const lead = new Person(hub.url, 'lead@example.com');
  await lead.call('GET', '/me');
  const reader = new Person(hub.url, 'reader@example.com');
  await reader.call('GET', '/me');
  for (let i = 1; i <= PLAN.people; i++) await new Person(hub.url, personOf(i)).call('GET', '/me');
  const door = new Door(hub.url, (await reader.call<{ token: string }>('POST', '/tokens', { name: 'scale bench', kind: 'personal' })).token, `scale-${Date.now().toString(36)}`);

  const load = async (plan: Plan, which: (p: ReturnType<typeof projects>[number]) => boolean): Promise<LoadedProject[]> => {
    const out: LoadedProject[] = [];
    for (const p of projects(plan).filter(which)) {
      const r = await loadProject(lead, p.archived ? undefined : reader, plan, p, pool, log);
      out.push(r.loaded);
      throughput.push({ ...r.throughput, project: p.key, archived: p.archived });
    }
    return out;
  };
  const count = async (): Promise<{ items: number; archivedItems: number }> => {
    const [r] = await db.query<{ items: number; archived: number }>('select count(*)::int as items, count(*) filter (where w.disabled_at is not null)::int as archived from items i join workspaces w on w.id = i.workspace_id');
    return { items: r!.items, archivedItems: r!.archived };
  };
  const measure = async (name: string, subjects: Record<string, LoadedProject>): Promise<void> => {
    const out: Record<string, readonly Timing[]> = {};
    for (const [label, s] of Object.entries(subjects)) {
      out[label] = await reads(hub.url, reader, door, { workspace: s.workspace, kind: s.kind, keys: s.keys, words: s.words }, RUNS);
      for (const t of out[label]!) if (t.failures) failed = true;
    }
    const c = await count();
    steps.push({ name, ...c, reads: out });
    log(`${name}: ${c.items} items (${c.archivedItems} archived) measured`);
  };

  if (FROM) {
    // The loaded hub again: its subjects are read back from it.
    const subject = async (prefix: string): Promise<LoadedProject> => {
      const rows = await db.query<{ key: string; title: string; ws: string }>('select i.key, i.title, w.slug as ws from items i join item_kinds k on k.id = i.kind_id join workspaces w on w.id = i.workspace_id where k.prefix = $1 order by i.number limit 200', [prefix]);
      const project = projects(prefix.startsWith('TD') ? TODAY : PLAN).find((p) => p.key === prefix)!;
      return { project, workspace: rows[0]!.ws, kind: prefix, keys: rows.map((r) => r.key), words: [...new Set(rows.slice(0, 50).flatMap((r) => r.title.toLowerCase().split(' ')))].slice(0, 20) };
    };
    const small = await subject('TD001');
    const large = await subject('LV001');
    await measure('archived', { small, large });
    // The same hub with no archived work at all: what the archived projects cost a reader is the difference.
    for (const w of await db.query<{ id: string }>('select id from workspaces where disabled_at is not null')) await db.transaction((tx) => dropTrackedWork(tx, w.id));
    await measure('live', { small, large });
  } else {
    const today = await load(TODAY, () => true);
    const small = today[0]!;
    await measure('today', { small });
    const live = await load(PLAN, (p) => !p.archived);
    const large = live[0]!;
    await measure('live', { small, large });
    await load(PLAN, (p) => p.archived);
    await measure('archived', { small, large });
  }

  // A live mirror syncing into the full hub: a project of 5,000 tickets through the connector door, then 500 of them changed.
  const SYNC: Plan = { ...PLAN, seed: 13, live: { projects: 1, tickets: 5_000 }, archived: { projects: 0, tickets: 0 }, comments: Math.round(PLAN.comments * (5_000 / (PLAN.live.tickets + PLAN.archived.tickets))), fileBytes: PLAN.fileBytes * (5_000 / (PLAN.live.tickets + PLAN.archived.tickets)), names: { live: 'MS', archived: 'MA', title: 'Mirror sync' } };
  const sync: MirrorThroughput = await mirrorSync(hub.url, lead, db, issuer, SYNC, projects(SYNC)[0]!, pool, 500);
  log(`mirror sync: ${sync.tickets} tickets in ${sync.ticketSeconds.toFixed(1)} s over ${sync.pushes} pushes; ${sync.files} files, ${(sync.fileBytes / 1024 ** 3).toFixed(2)} GB in ${sync.fileSeconds.toFixed(1)} s; ${sync.changed} changed in ${sync.changeSeconds.toFixed(1)} s`);

  // Where the bytes are: the database, by table, and the file store.
  const [size] = await db.query<{ bytes: string }>('select pg_database_size(current_database()) as bytes');
  const tables = await db.query<{ name: string; bytes: string; rows: string }>("select c.relname as name, pg_total_relation_size(c.oid) as bytes, c.reltuples::bigint as rows from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'public' and c.relkind = 'r' order by 2 desc limit 12");
  const [files] = await db.query<{ n: number; bytes: string }>('select count(*)::int as n, coalesce(sum(size), 0) as bytes from item_files');
  const store = folderBytes(blobs);

  // The nightly backup, as the chart's dump job takes it, and a restore of it into a database of its own.
  const dbName = new URL(hub.databaseUrl).pathname.slice(1);
  const dump = join(scratch, 'hub.sql.gz');
  const dumpSeconds = shell(`docker exec ${container} pg_dump -U postgres --no-owner --no-acl ${dbName} | gzip > ${dump}`);
  const restoreName = `${dbName}_restore`;
  shell(`docker exec ${container} psql -U postgres -c "create database ${restoreName}"`);
  const restoreUrl = Object.assign(new URL(hub.databaseUrl), { pathname: `/${restoreName}` }).toString();
  const restoreSeconds = shell(`bun packages/hub/src/main.ts restore ${dump}`, { DATABASE_URL: restoreUrl, PUBLIC_URL: 'http://127.0.0.1:1', AUTH_MODE: 'none', SESSION_SECRET: randomBytes(32).toString('hex'), SECRETS_KEY: randomBytes(32).toString('hex'), BLOB_PATH: blobs, LOG_LEVEL: 'warn' });
  shell(`docker exec ${container} psql -U postgres -c "drop database ${restoreName} with (force)"`);

  // Kept for a later look: a restore of it is the loaded hub again in seconds.
  if (args.includes('--keep-dump')) shell(`cp ${dump} ${opt('keep-dump')}`);
  const result = {
    plan: PLAN,
    steps,
    mirror: sync,
    throughput,
    storage: { databaseBytes: Number(size!.bytes), tables: tables.map((t) => ({ name: t.name, bytes: Number(t.bytes), rows: Number(t.rows) })), itemFiles: { count: files!.n, bytes: Number(files!.bytes) }, fileStore: store },
    backup: { dumpBytes: statSync(dump).size, dumpSeconds, restoreSeconds },
  };
  const gb = (b: number): string => `${(b / 1024 ** 3).toFixed(2)} GB`;
  console.log(`\ndatabase ${gb(result.storage.databaseBytes)}; files ${gb(store.bytes)} in ${store.files} files; item_files rows say ${gb(result.storage.itemFiles.bytes)}`);
  console.log(`backup ${gb(result.backup.dumpBytes)} in ${dumpSeconds.toFixed(0)} s; restore ${restoreSeconds.toFixed(0)} s`);
  for (const s of steps)
    for (const [label, ts] of Object.entries(s.reads)) {
      console.log(`\n${s.name} (${s.items} items, ${s.archivedItems} archived), ${label} workspace`);
      for (const t of ts) console.log(`  ${(t.failures ? 'FAIL ' : 'ok   ') + t.name.padEnd(58)} p50 ${t.p50.toFixed(0).padStart(6)} ms  p95 ${t.p95.toFixed(0).padStart(6)} ms`);
    }
  if (args.includes('--json')) writeFileSync(opt('json'), JSON.stringify(result, null, 2));
} catch (err) {
  failed = true;
  console.error(err);
  console.error(`hub logs: ${hub.logs}`);
} finally {
  await db.close();
  await hub.stop();
  issuer.stop();
  rmSync(scratch, { recursive: true, force: true });
}
process.exit(failed ? 1 : 0);
