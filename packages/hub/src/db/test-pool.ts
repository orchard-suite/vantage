/**
 * The test databases of one process, lent clean and taken back.
 *
 * Starting an in-memory Postgres from the migrated template costs over a
 * second on a busy machine, and seeding a hub through its own doors costs
 * about as much again. A pool starts one database and lends it to each
 * test in turn. Before a loan it wipes what the last test wrote: every
 * row is deleted, the template's own rows are put back, every sequence is
 * set back, and the session is cleared. A test that changed the schema
 * (a table, an index, a function's body) gets its database thrown away,
 * since rows are all a wipe undoes.
 *
 * A loan may name a world: rows a test built once and asked the pool to
 * keep. The pool copies them aside in the same database and puts them
 * back before each later loan that names the world, so a seeded hub is
 * built once in a process and every test still starts from the same rows.
 *
 * The template itself is kept on disk beside the machine's other test
 * state, named for what made it, so a process migrates only when a
 * migration, the engine, or the month has changed. Every checkout of the
 * same migrations shares one. A template no process has read for a day is
 * deleted when the next one is written, so the folder holds what is in use.
 */
import { createHash } from 'node:crypto';
import { mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, utimesSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import type { PGlite } from '@electric-sql/pglite';
import type { Db, Row } from './db.ts';
import { connectPglite } from './pglite.ts';
import { readMigrations } from './migrate.ts';
import { compiledPostgres, migratedCopy, migratedTemplate, type Template } from '../scratch.ts';

/** Where a machine keeps its migrated templates. */
const KEPT = join(homedir(), '.cache', 'vantage', 'test-template');
/** The schema that holds the template's own rows. */
const SEED = 'test_pool_seed';
/** How long a kept template stays after a process last read it. */
const KEPT_FOR_MS = 24 * 60 * 60 * 1000;
/** How many worlds one database keeps; the one asked for longest ago goes first. */
const WORLDS = 4;
/** How many wipes pass between checkpoints. A checkpoint lets the database drop its write log, which is held in memory. */
const CHECKPOINT_EVERY = 32;

/** Rows kept aside in a schema of their own, with where each sequence stood. */
interface Rows {
  readonly schema: string;
  /** The statements that put the rows back into emptied tables, and each sequence where it stood. */
  readonly restore: string;
}

interface World extends Rows {
  /** What the test that built it asked to keep beside the rows. */
  readonly kept: unknown;
}

interface Member {
  readonly pg: PGlite;
  readonly db: Db;
  readonly seed: Rows;
  readonly worlds: Map<string, World>;
  /** The count of schema changes when its schema was last known good; a test that changes the schema moves it. */
  shape: string;
  /** The world its rows are now, or none for the template's alone. */
  at: string | undefined;
  /** Where the write log stood when its rows were last set; a later place means a test wrote. */
  mark: string;
  wipes: number;
  /** Puts back what the planner believes of each table's size as it was when the database started. */
  readonly sizes: string;
}

/** One loan of a database. */
export interface Loan {
  /** The database, this loan's own until it is closed. Closing it gives it back; nothing reads it after. */
  readonly db: Db;
  /** What the named world's builder kept, when this database held the world; its rows are in place. */
  readonly kept: unknown | undefined;
  /** Keeps the rows the database holds now as the named world, with anything the builder wants back. */
  keep(kept: unknown): Promise<void>;
}

/** How many schema changes the database has seen. A trigger counts each one, so a function redefined in place moves it as a new table does. */
const SHAPE = `select last_value::text || is_called::text as shape from ${SEED}.changes`;
const COUNT_CHANGES = `
  create sequence ${SEED}.changes;
  create function ${SEED}.changed() returns event_trigger language plpgsql as $$ begin perform nextval('${SEED}.changes'); end $$;
  create event trigger test_pool_changes on ddl_command_end execute function ${SEED}.changed();
  create event trigger test_pool_drops on sql_drop execute function ${SEED}.changed();
`;
const WRITTEN = `select c.relname as t from pg_class c join pg_namespace n on n.oid = c.relnamespace where c.relkind = 'r' and n.nspname = 'public' and pg_relation_size(c.oid) > 0 order by c.relname`;
const MARK = 'select pg_current_wal_insert_lsn()::text as mark';
/** A statement that sets each table's size, as the planner reads it, back to what it is now. */
const SIZES = `select 'update pg_class c set relpages = v.p, reltuples = v.t, relallvisible = v.a from (values ' || string_agg(format('(%s, %s, %s::real, %s)', c.oid, c.relpages, c.reltuples, c.relallvisible), ', ') || ') v(o, p, t, a) where c.oid = v.o' as sizes from pg_class c join pg_namespace n on n.oid = c.relnamespace where c.relkind = 'r' and n.nspname = 'public'`;

/** The name a template takes on disk: every migration's text, the engine's version, and the month its partitions were made in. */
export function templateName(now: Date = new Date()): string {
  const hash = createHash('sha256');
  for (const m of readMigrations()) hash.update(m.name).update('\0').update(m.sql).update('\0');
  hash.update(engineVersion()).update(now.toISOString().slice(0, 7));
  return `${hash.digest('hex').slice(0, 32)}.tar`;
}

/** The installed engine's version, the same in every checkout that installs it. */
function engineVersion(): string {
  const manifest = new URL('../package.json', import.meta.resolve('@electric-sql/pglite'));
  return (JSON.parse(readFileSync(manifest, 'utf8')) as { version: string }).version;
}

/** Deletes every kept template, and every half-written one, that no process has read since the cutoff. */
export function pruneKept(dir: string, now: number = Date.now()): void {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    // Another process may finish or drop a half-written one between the listing and this look.
    const at = statSync(path, { throwIfNoEntry: false })?.mtimeMs;
    if (at !== undefined && at < now - KEPT_FOR_MS) rmSync(path, { force: true });
  }
}

let kept: Promise<Template> | undefined;

/** The migrated template, read from disk when this machine has made it before. */
export function keptTemplate(dir: string = KEPT): Promise<Template> {
  kept ??= (async () => {
    const path = join(dir, templateName());
    const file = Bun.file(path);
    if (await file.exists()) {
      const dump = new Blob([await file.arrayBuffer()]);
      const now = new Date();
      utimesSync(path, now, now);
      return { dump, options: await compiledPostgres() };
    }
    const made = await migratedTemplate();
    mkdirSync(dir, { recursive: true });
    // Written beside its name and moved onto it, so a process that reads at the same moment sees all of it or none.
    const part = `${path}.${process.pid}.part`;
    await Bun.write(part, made.dump);
    renameSync(part, path);
    pruneKept(dir);
    return made;
  })();
  return kept;
}

export class TestPool {
  private readonly idle: Member[] = [];
  private schemas = 0;
  private plans: Promise<Db> | undefined;

  constructor(private readonly template: () => Promise<Template> = keptTemplate) {}

  /** A database holding the template's rows, or the named world's when it has them. */
  async take(world?: string): Promise<Loan> {
    const at = world === undefined ? -1 : this.idle.findIndex((m) => m.worlds.has(world));
    const member = at >= 0 ? this.idle.splice(at, 1)[0]! : (this.idle.pop() ?? (await this.start()));
    const ready = (await this.set(member, world)) ? member : await this.start();
    const has = world === undefined ? undefined : ready.worlds.get(world);
    return this.lend(ready, world, has?.kept);
  }

  /** A database of this pool that is never lent and never written to, with sequential scans priced out: where a statement is planned the same in every run. */
  planning(): Promise<Db> {
    this.plans ??= migratedCopy(this.template()).then(async (pg) => {
      await pg.exec('set enable_seqscan = off');
      return connectPglite(pg);
    });
    return this.plans;
  }

  /** How many databases wait to be lent. */
  get waiting(): number {
    return this.idle.length;
  }

  private async start(): Promise<Member> {
    const pg = await migratedCopy(this.template());
    const seed = await rowsAside(pg, SEED);
    await pg.exec(COUNT_CHANGES);
    return { pg, db: connectPglite(pg), seed, worlds: new Map(), shape: await one(pg, SHAPE, 'shape'), at: undefined, mark: await one(pg, MARK, 'mark'), wipes: 0, sizes: await one(pg, SIZES, 'sizes') };
  }

  /** Sets a member's rows to the world's, or the template's; false when it cannot be made clean. */
  private async set(member: Member, world: string | undefined): Promise<boolean> {
    const { pg } = member;
    try {
      const has = world === undefined ? undefined : member.worlds.get(world);
      const want = has ? world : undefined;
      if (has) {
        // Asked for again, so it is the last to go.
        member.worlds.delete(world!);
        member.worlds.set(world!, has);
      }
      if (member.at === want && (await one(pg, MARK, 'mark')) === member.mark) return true;
      if ((await one(pg, SHAPE, 'shape')) !== member.shape) throw new Error('the schema moved');
      const written = (await pg.query<{ t: string }>(WRITTEN)).rows.map((r) => r.t);
      if (written.length) {
        // No trigger and no foreign key runs for the wipe: an append-only table empties like any other, in any order.
        await pg.exec(['set session_replication_role = replica', ...written.map((t) => `delete from public.${ident(t)}`), 'set session_replication_role = default'].join('; '));
        // Emptied files, so the next rows land where a new database would put them.
        await pg.query(`vacuum ${written.map((t) => `public.${ident(t)}`).join(', ')}`);
        // Vacuum records each table as empty, and the planner then plans a read for an empty table, unlike a new database's.
        await pg.exec(member.sizes);
      }
      await pg.exec((has ?? member.seed).restore);
      if (++member.wipes % CHECKPOINT_EVERY === 0) await pg.exec('checkpoint');
      member.at = want;
      member.mark = await one(pg, MARK, 'mark');
      return true;
    } catch {
      // A database that cannot be made clean is not lent again.
      await pg.close().catch(() => undefined);
      return false;
    }
  }

  private lend(member: Member, world: string | undefined, kept: unknown | undefined): Loan {
    const { db } = member;
    const heard: (() => Promise<void>)[] = [];
    let lent = true;
    // Refused a moment later, as a real database fails: a promise made already rejected has no handler for a moment, and the runner fails whichever test waits on a rejection of its own just then.
    const gone = async (): Promise<never> => {
      await Promise.resolve();
      throw new Error('this test database was given back; a test that ended still reads it');
    };
    return {
      kept,
      keep: async (what) => {
        if (world === undefined) throw new Error('a loan that named no world keeps none');
        for (const [name, old] of member.worlds) {
          if (member.worlds.size < WORLDS) break;
          await member.pg.exec(`drop schema ${old.schema} cascade`);
          member.worlds.delete(name);
        }
        const rows = await rowsAside(member.pg, `test_pool_world_${++this.schemas}`);
        member.worlds.set(world, { ...rows, kept: what });
        member.shape = await one(member.pg, SHAPE, 'shape');
        member.at = world;
        member.mark = await one(member.pg, MARK, 'mark');
      },
      db: {
        query: <T extends object = Row>(text: string, params?: readonly unknown[]) => (lent ? db.query<T>(text, params) : gone()),
        exec: (text) => (lent ? db.exec(text) : gone()),
        transaction: (fn) => (lent ? db.transaction(fn) : gone()),
        notify: (channel, payload) => (lent ? db.notify(channel, payload) : gone()),
        tell: (channel, payload) => {
          if (lent) db.tell(channel, payload);
        },
        listen: async (channel, handler, again) => {
          if (!lent) return gone();
          const un = await db.listen(channel, (payload) => {
            if (lent) handler(payload);
          }, again);
          heard.push(un);
          return un;
        },
        close: async () => {
          if (!lent) return;
          lent = false;
          await Promise.all(heard.map((un) => un().catch(() => undefined)));
          await member.pg.exec('discard all').catch(() => undefined);
          this.idle.push(member);
        },
      },
    };
  }
}

/** Copies every table that holds rows into a schema of its own, and reads where each sequence stands. */
async function rowsAside(pg: PGlite, schema: string): Promise<Rows> {
  const tables = (await pg.query<{ t: string }>(WRITTEN)).rows.map((r) => r.t);
  await pg.exec([`create schema ${schema}`, ...tables.map((t) => `create table ${schema}.${ident(t)} as table public.${ident(t)}`)].join('; '));
  // A generated column is worked out again on the way back, so it is left out of the copy.
  const columns = await pg.query<{ t: string; cols: string }>(
    "select c.relname as t, string_agg(quote_ident(a.attname), ', ' order by a.attnum) as cols from pg_attribute a join pg_class c on c.oid = a.attrelid join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'public' and c.relname = any($1) and a.attnum > 0 and not a.attisdropped and a.attgenerated = '' group by c.relname",
    [tables],
  );
  const copies = columns.rows.map((r) => `insert into public.${ident(r.t)} (${r.cols}) overriding system value select ${r.cols} from ${schema}.${ident(r.t)}`);
  const sequences = (await pg.query<{ s: string; last: string | null; start: string }>("select quote_ident(schemaname) || '.' || quote_ident(sequencename) as s, last_value::text as last, start_value::text as start from pg_sequences where schemaname = 'public'")).rows;
  // Set by value, never altered: altering a sequence is a schema change, and the pool counts those.
  const stood = sequences.map((q) => (q.last === null ? `select setval('${q.s}', ${q.start}, false)` : `select setval('${q.s}', ${q.last}, true)`));
  // No trigger and no foreign key runs for the copy: the rows went in by the rules once, and come back in any order.
  return { schema, restore: ['set session_replication_role = replica', ...copies, 'set session_replication_role = default', ...stood].join('; ') };
}

function ident(name: string): string {
  return `"${name.replace(/"/g, '""')}"`;
}

async function one(pg: PGlite, text: string, column: string): Promise<string> {
  return String((await pg.query<Record<string, unknown>>(text)).rows[0]![column]);
}

/** The pool every hub test in this process draws from. */
export const testPool = new TestPool();
