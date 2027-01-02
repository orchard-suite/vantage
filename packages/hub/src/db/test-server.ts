/**
 * The one Postgres every test process on a machine shares, from every
 * checkout. A test process holds a client and no database of its own, so
 * what a run costs is its own code and not a server for each process.
 *
 * The first process that needs the server starts it, and the last run to
 * end stops it. It listens on a socket in this machine's cache folder and
 * on no port. Its files belong to one start of the machine, since nothing
 * is flushed to disk: a machine that lost power begins with new ones.
 *
 * Two advisory locks in the `postgres` database keep the processes apart.
 * Everyone who uses the server holds `IN_USE` shared, on a connection kept
 * for as long as the process lives. A run that ends asks for it alone, and
 * stops the server only when it is given it, so a server is never stopped
 * under a process that uses it. `MAKING` is held while a template is made.
 *
 * A database a process makes is named for the connection that holds the
 * server for it, so one whose process is gone is found and dropped.
 */
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, openSync, readdirSync, readFileSync, renameSync, rmSync, symlinkSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, relative } from 'node:path';
import postgres, { type Sql } from 'postgres';
import type { Db } from './db.ts';
import { connectPostgres } from './postgres.ts';
import { silentLogger } from '../log.ts';

/** The server's build: the major version the hub is proven on, as each platform's package and the hash npm lists for it. */
const VERSION = '17.12.0-beta.19';
const PACKAGES: Readonly<Record<string, string>> = {
  'darwin-arm64': '9JObUQ/ocZG31vGTi6dRppA98Y5SaYFs2xfyEtioMTs2V79aO+kb5l2U7ElnVNcmKr+/uXLzsVkAiNEwD81BMw==',
  'darwin-x64': 'zHseOdcPUfHkbUfvqSzsblUZYucSdPGUxDLOHUX4yGVpyD5r4UcWceQNaRd66URZYjhPGguL2FBRLLIQbT4C2g==',
  'linux-x64': '8N6O9R9fadbb8Fnab2DUwhjVr4zKck8+Z1kTuEKiMdPvlzySv1vVNZLCttsv3ErkIkDwvHq0eWBNi9kAmfrPcw==',
  'linux-arm64': 'bPk8zsRrSSTxWR8Hd2UMeurcEHVmebpA870mbHBkFLN8VoxRURrj3sZ0ab/KksI6AsBa0QTedHxjensGjyBokQ==',
};

const HOME = join(homedir(), '.cache', 'vantage', 'test-postgres');
/** Where servers keep their files. A server runs at the speed of whoever started it, so a run that must not wait on a slowed one names a folder of its own. Keep it short: a socket's path has a limit. */
const SERVERS = process.env['VANTAGE_TEST_POSTGRES'] ?? HOME;
/** What each server is started with. No test's database outlives a run, so nothing waits for the disk. */
const SETTINGS = {
  listen_addresses: '',
  fsync: 'off',
  synchronous_commit: 'off',
  full_page_writes: 'off',
  wal_level: 'minimal',
  max_wal_senders: '0',
  autovacuum: 'off',
  shared_buffers: '256MB',
  max_connections: '400',
  max_locks_per_transaction: '256',
  timezone: 'UTC',
} as const;

/** Held shared by every process that uses the server, and alone by the run that stops it. */
const IN_USE = 1;
/** Held while a template is made, so a machine makes each once. */
const MAKING = 2;
/** How long a server may take to answer after it was started, on a machine at its busiest. */
const START_MS = 60_000;

/** The names of databases this file makes: a process's own, and one half made. */
const OWN = /^t_(\d+)_/;

let booted: string | undefined;

/** Where this start of the machine keeps the server's files. */
function bootDir(): string {
  return (booted ??= readBoot());
}

function readBoot(): string {
  const read = (): string => (process.platform === 'linux' ? readFileSync('/proc/sys/kernel/random/boot_id', 'utf8') : Bun.spawnSync(['/usr/sbin/sysctl', '-n', 'kern.bootsessionuuid']).stdout.toString()).trim();
  // On a busy machine Bun now and then hands back nothing of what a short program printed. A run that took nothing for the id would use a server of its own.
  for (let tries = 0; tries < 50; tries++) {
    const boot = read();
    if (/^[0-9a-f-]{36}$/i.test(boot)) return join(SERVERS, `boot-${createHash('sha256').update(`${VERSION} ${boot}`).digest('hex').slice(0, 12)}`);
  }
  throw new Error('this machine did not say which start it is on, so the tests cannot find their Postgres');
}

/** Whether a server still runs on the files in `dir`: its own note names its process. */
function serves(dir: string): boolean {
  try {
    process.kill(Number(readFileSync(join(dir, 'data', 'postmaster.pid'), 'utf8').split('\n')[0]), 0);
    return true;
  } catch {
    return false;
  }
}

/** The server's programs, fetched once for a machine and checked against the hash above. */
async function programs(): Promise<string> {
  const dir = join(HOME, VERSION);
  if (existsSync(dir)) return dir;
  const platform = `${process.platform}-${process.arch}`;
  const want = PACKAGES[platform];
  if (!want) throw new Error(`the tests have no Postgres for ${platform}; ${Object.keys(PACKAGES).join(', ')} have one`);
  const url = `https://registry.npmjs.org/@embedded-postgres/${platform}/-/${platform}-${VERSION}.tgz`;
  const res = await fetch(url);
  if (!res.ok) throw new Error(`the tests' Postgres could not be fetched: ${url} answered ${res.status}`);
  const file = new Uint8Array(await res.arrayBuffer());
  if (createHash('sha512').update(file).digest('base64') !== want) throw new Error(`the tests' Postgres from ${url} is not the file its hash names`);
  mkdirSync(HOME, { recursive: true });
  const part = mkdtempSync(join(HOME, 'part-'));
  const tar = Bun.spawn(['tar', 'xz', '-C', part], { stdin: file, stderr: 'pipe' });
  if ((await tar.exited) !== 0) throw new Error(`the tests' Postgres could not be unpacked: ${await new Response(tar.stderr).text()}`);
  // npm carries no links, so the package lists the ones its libraries need.
  const links = JSON.parse(readFileSync(join(part, 'package/native/pg-symlinks.json'), 'utf8')) as { source: string; target: string }[];
  for (const { source, target } of links) {
    const at = join(part, 'package', target);
    if (!existsSync(at)) symlinkSync(relative(dirname(at), join(part, 'package', source)), at);
  }
  moveInto(join(part, 'package/native'), dir);
  rmSync(part, { recursive: true, force: true });
  return dir;
}

/** Moves a finished folder to its name; another process that finished the same one first keeps it. */
function moveInto(from: string, to: string): void {
  try {
    renameSync(from, to);
  } catch (e) {
    if (!existsSync(to)) throw e;
  }
}

/** A database's address on the server. */
function urlOf(database: string): string {
  return `postgres://postgres@localhost/${database}?host=${encodeURIComponent(bootDir())}`;
}

/** One connection to the server's own database, for what is done to databases. */
function admin(): Sql {
  return postgres(urlOf('postgres'), { host: bootDir(), max: 1, max_lifetime: null, connect_timeout: 30, onnotice: () => undefined });
}

/** Whether a server listens on this machine's socket. Asked plainly: the driver reports a socket that is not there where no caller can catch it. */
async function answers(): Promise<boolean> {
  try {
    const socket = await Bun.connect({ unix: join(bootDir(), '.s.PGSQL.5432'), socket: { data: () => undefined, error: () => undefined } });
    socket.end();
    return true;
  } catch {
    return false;
  }
}

/** Starts the server when none answers. Two processes may both try: the second finds the first's lock on the files and gives way. */
async function start(): Promise<void> {
  const bin = join(await programs(), 'bin');
  const dir = bootDir();
  const data = join(dir, 'data');
  if (!existsSync(data)) {
    mkdirSync(dir, { recursive: true });
    const part = mkdtempSync(join(dir, 'part-'));
    const made = Bun.spawnSync([join(bin, 'initdb'), '-D', part, '-U', 'postgres', '-A', 'trust', '--no-sync', '-E', 'UTF8', '--locale=C', '--locale-provider=builtin', '--builtin-locale=C.UTF-8']);
    if (made.exitCode !== 0) throw new Error(`the tests' Postgres could not make its files: ${made.stderr.toString()}`);
    moveInto(part, data);
    rmSync(part, { recursive: true, force: true });
    for (const old of readdirSync(SERVERS)) if (old.startsWith('boot-') && join(SERVERS, old) !== dir && !serves(join(SERVERS, old))) rmSync(join(SERVERS, old), { recursive: true, force: true });
  }
  const log = openSync(join(dir, 'log'), 'a');
  const settings = Object.entries({ ...SETTINGS, unix_socket_directories: dir }).flatMap(([k, v]) => ['-c', `${k}=${v}`]);
  // Its own process group, so the signal that stops a run never reaches it.
  spawn(join(bin, 'postgres'), ['-D', data, ...settings], { detached: true, stdio: ['ignore', log, log] }).unref();
}

/** This process's hold on the server: the connection that keeps it, and what its databases are named for. */
interface Hold {
  readonly sql: Sql;
  readonly prefix: string;
}

let held: Promise<Hold> | undefined;
let made = 0;

/** Takes hold of the server for as long as this process lives, starting it when none runs. */
function hold(): Promise<Hold> {
  held ??= (async () => {
    const until = Date.now() + START_MS;
    for (let tries = 0; ; tries++) {
      if (!(await answers())) {
        if (Date.now() > until) throw new Error(`the tests' Postgres never answered; its log is ${join(bootDir(), 'log')}`);
        if (tries % 40 === 0) await start();
        await Bun.sleep(50);
        continue;
      }
      const sql = admin();
      try {
        const [row] = await sql<{ pid: number }[]>`select pg_backend_pid() as pid, pg_advisory_lock_shared(${IN_USE})`;
        return { sql, prefix: `t_${row!.pid}_${crypto.randomUUID().slice(0, 8)}` };
      } catch (e) {
        // It is still starting, or was being stopped as this asked.
        await sql.end({ timeout: 0 }).catch(() => undefined);
        if (Date.now() > until) throw new Error(`the tests' Postgres let no one in; its log is ${join(bootDir(), 'log')}`, { cause: e });
        await Bun.sleep(50);
      }
    }
  })();
  return held;
}

/** Makes a database of this process's own from the one named, and answers its name. `template0` is an empty one. */
export async function copyOf(from: string): Promise<string> {
  const { sql, prefix } = await hold();
  const name = `${prefix}_${++made}`;
  await sql.unsafe(copying(name, from));
  return name;
}

/** The files are copied as files: written through the log, a copy would cost every page twice. */
const copying = (name: string, from: string): string => `create database ${name} template ${from} strategy file_copy`;

/** Drops one of this process's databases, whoever still reads it. */
export async function drop(name: string): Promise<void> {
  const { sql } = await hold();
  await sql.unsafe(`drop database if exists ${name} with (force)`);
}

/** A database every process copies, and one beside it that is never written to, where statements are planned. */
export interface Template {
  readonly rows: string;
  readonly plans: string;
}

/**
 * The template of this key, made by the first process on the machine that
 * asks for it. `fill` writes its rows, and `plan` what the planner is to
 * believe of the one beside it. A template no process asked for in
 * a day is dropped when the next one is made.
 */
export async function templateOf(key: string, fill: (db: Db) => Promise<void>, plan: (db: Db) => Promise<void>): Promise<Template> {
  const { sql } = await hold();
  const names: Template = { rows: `tmpl_${key}`, plans: `plan_${key}` };
  const ready = async (): Promise<boolean> => (await sql`update templates set used_at = now() where key = ${key} returning key`).length > 0;
  const [list] = await sql<{ made: boolean }[]>`select to_regclass('templates') is not null as made`;
  if (list?.made && (await ready())) return names;
  await sql`select pg_advisory_lock(${MAKING})`;
  try {
    // Made under the lock: two processes on a new server that make it at once are not kept apart by `if not exists`, and one of them fails.
    await sql.unsafe('create table if not exists templates (key text primary key, used_at timestamptz not null default now())');
    if (await ready()) return names;
    for (const { old } of await sql<{ old: string }[]>`delete from templates where used_at < now() - interval '1 day' returning key as old`) for (const kind of ['tmpl', 'plan']) await sql.unsafe(`drop database if exists ${kind}_${old} with (force)`);
    // One a process died in the middle of is in no list, so its name is cleared first.
    for (const name of [names.rows, names.plans]) await sql.unsafe(`drop database if exists ${name} with (force)`);
    for (const [name, from, write] of [[names.rows, 'template0', fill], [names.plans, names.rows, plan]] as const) {
      await sql.unsafe(copying(name, from));
      const db = connectTo(name);
      try {
        await write(db);
      } finally {
        await db.close();
      }
    }
    await sql`insert into templates (key) values (${key})`;
    return names;
  } finally {
    await sql`select pg_advisory_unlock(${MAKING})`;
  }
}

/** The hub's own driver on one of the server's databases, as a running hub reads it. */
export function connectTo(database: string): Db {
  return connectPostgres(urlOf(database), silentLogger, { max: 4 });
}

/** An empty database of this process's own, for a test of the migrations themselves. */
export async function blankDatabase(): Promise<Db> {
  return connectTo(await copyOf('template0'));
}

/** Drops the databases whose process is gone, and stops the server when no process uses it. A run calls it once its test processes have ended. */
export async function leaveServer(): Promise<void> {
  // This run's own hold goes first: it would keep the server up as any other's does.
  await held?.then((h) => h.sql.end({ timeout: 1 })).catch(() => undefined);
  held = undefined;
  if (!(await answers())) return;
  const sql = admin();
  try {
    // The databases first: one made since, by a process that came since, is in neither list.
    const names = await sql<{ name: string }[]>`select datname as name from pg_database`;
    const live = new Set((await sql<{ pid: number }[]>`select pid from pg_stat_activity`).map((r) => r.pid));
    for (const { name } of names) {
      const owner = OWN.exec(name)?.[1];
      if (owner !== undefined && !live.has(Number(owner))) await sql.unsafe(`drop database if exists ${name} with (force)`);
    }
    const [alone] = await sql<{ got: boolean }[]>`select pg_try_advisory_lock(${IN_USE}) as got`;
    const pid = Number(readFileSync(join(bootDir(), 'data', 'postmaster.pid'), 'utf8').split('\n')[0]);
    if (alone?.got) process.kill(pid, 'SIGINT');
  } catch {
    // Another run is stopping it, or dropped the same database first.
  } finally {
    await sql.end({ timeout: 1 }).catch(() => undefined);
  }
}
