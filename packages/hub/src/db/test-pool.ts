/**
 * The test databases of one process, lent clean and taken back.
 *
 * Every database is on the one server the machine's test processes share
 * (`test-server.ts`), copied from a migrated template the machine makes
 * once. A pool makes one copy and lends it to each test in turn. Before a
 * loan it wipes what the last test wrote: every row is deleted, the
 * template's own rows are put back, and every sequence is set back. A test
 * that changed the schema (a table, an index, a function's body) gets its
 * database thrown away, since rows are all a wipe undoes. A test that
 * changed a session (a setting, a lock, a temporary table) gets its
 * connections closed, and the next loan opens new ones.
 *
 * A loan may name a world: rows a test built once and asked the pool to
 * keep. The pool copies them aside in the same database and puts them
 * back before each later loan that names the world, so a seeded hub is
 * built once in a process and every test still starts from the same rows.
 *
 * The template is named for what made it, so a machine migrates only when
 * a migration, this file, or the month has changed, and every checkout of
 * the same migrations shares one.
 */
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import type { Db, Row } from './db.ts';
import { migrate, readMigrations } from './migrate.ts';
import { connectTo, copyOf, drop, templateOf, type Template } from './test-server.ts';
import { moveClock, onOwnClock, ownClock } from './test-clock.ts';
import { backfillActivity } from '../tracking/active-backfill.ts';
import { silentLogger } from '../log.ts';

/** The schema that holds the template's own rows. */
const SEED = 'test_pool_seed';
/** How many worlds one database keeps; the one asked for longest ago goes first. */
const WORLDS = 4;
/** A statement that leaves something on its session, which outlives the test unless the connection closes. */
const ON_SESSION = /\bset\s+(?!local\b)(session\s+)?\w+\s*(=|to\b)|\bset_config\s*\([^)]*false|\bpg_(try_)?advisory_lock(_shared)?\s*\(|\bcreate\s+temp/i;
/** How long a database given back waits for work its test left running, before it is thrown away. */
const LEFT_RUNNING_MS = 5_000;

/** How long a database may take to be made ready before the run says which step it waits on. */
const SLOW_MS = 10_000;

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
  readonly name: string;
  /** Its connections: new ones after a test changed a session. */
  db: Db;
  readonly worlds: Map<string, World>;
  /** The count of schema changes when its schema was last known good; a test that changes the schema moves it. */
  shape: string;
  /** Puts the template's own rows back. */
  readonly restore: string;
  /** Puts back what the planner believes of each table's size as it was when the database was made. */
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
const SHAPE = `select last_value::text || is_called::text as v from ${SEED}.changes`;
const COUNT_CHANGES = `
  create sequence ${SEED}.changes;
  create function ${SEED}.changed() returns event_trigger language plpgsql as $$ begin perform nextval('${SEED}.changes'); end $$;
  create event trigger test_pool_changes on ddl_command_end execute function ${SEED}.changed();
  create event trigger test_pool_drops on sql_drop execute function ${SEED}.changed();
`;
/** Where the template keeps the statements that put its own rows back. */
const RESTORE = `select restore as v from ${SEED}.how`;
const WRITTEN = `select c.relname as t from pg_class c join pg_namespace n on n.oid = c.relnamespace where c.relkind = 'r' and n.nspname = 'public' and pg_relation_size(c.oid) > 0 order by c.relname`;
/** A statement that sets each table's size, as the planner reads it, back to what it is now. */
const SIZES = `select 'update pg_class c set relpages = v.p, reltuples = v.t, relallvisible = v.a from (values ' || string_agg(format('(%s, %s, %s::real, %s)', c.oid, c.relpages, c.reltuples, c.relallvisible), ', ') || ') v(o, p, t, a) where c.oid = v.o' as v from pg_class c join pg_namespace n on n.oid = c.relnamespace where c.relkind = 'r' and n.nspname = 'public'`;

/** What names the template: every migration's text, how this file prepares it, and the month its partitions are made in. */
function templateKey(now: Date = new Date()): string {
  const hash = createHash('sha256');
  for (const m of readMigrations()) hash.update(m.name).update('\0').update(m.sql).update('\0');
  hash.update(readFileSync(import.meta.path)).update(now.toISOString().slice(0, 7));
  return hash.digest('hex').slice(0, 24);
}

let template: Promise<Template> | undefined;

/**
 * Makes the event log look a busy hub's size to the planner: a few rows in
 * each month to learn its shape from, and a count of two million. A
 * statement is then planned as a busy hub plans it. Pricing whole reads out
 * with the planner's `enable_` settings does not do that: one read that has
 * no other way, such as a sequence's, adds so much to every plan's price
 * that the planner takes a search and a read by item for the same.
 */
async function busyLog(db: Db): Promise<void> {
  await db.transaction(async (tx) => {
    // A replica's writes run no triggers and check no foreign keys.
    await tx.exec(`set local session_replication_role = replica;
      insert into item_events (id, org_id, item_id, kind_id, type, actor_kind, surface, at, data, answer)
      select 'log-' || m || '-' || n, 'log', 'item-' || n % 400, 'kind', 'moved', 'person', 'web', date_trunc('month', now()) + make_interval(months => m, mins => n), '{}', ''
      from generate_series(-12, 3) m, generate_series(1, 2000) n`);
  });
  await db.exec(`analyze item_events;
    update pg_class set reltuples = 2000000 where oid in (
      select inhrelid from pg_inherits where inhparent = 'item_events'::regclass
      union all select i.indexrelid from pg_index i join pg_inherits p on p.inhrelid = i.indrelid where p.inhparent = 'item_events'::regclass)`);
}

/** The migrated template, with its own rows kept aside and its schema changes counted, so a copy is ready to lend. */
function migrated(): Promise<Template> {
  template ??= templateOf(templateKey(), async (db) => {
    await migrate(db, silentLogger);
    await backfillActivity(db, silentLogger);
    // Tests set the clock back and back-date events, so the log's months reach a year behind (VAN-3122).
    await db.query("select item_event_months(now() - interval '1 year', now() + interval '3 months')");
    const seed = await rowsAside(db, SEED);
    await db.query(`create table ${SEED}.how as select $1::text as restore`, [seed.restore]);
    await db.exec(COUNT_CHANGES);
  }, busyLog);
  return template;
}

/** Makes the template when this machine has none for these migrations. A run calls it before its tests, so no test's own time pays for every migration. */
export async function makeTemplate(): Promise<void> {
  await migrated();
}

export class TestPool {
  private readonly idle: Member[] = [];
  private schemas = 0;
  /** What the loan being made waits on now. */
  private step = '';
  private plans: Promise<Db> | undefined;

  /** A database holding the template's rows, or the named world's when it has them. */
  async take(world?: string): Promise<Loan> {
    const slow = setInterval(() => console.error(`a test database is not ready after ${SLOW_MS / 1000}s: ${this.step}`), SLOW_MS);
    try {
      return await this.ready(world);
    } finally {
      clearInterval(slow);
    }
  }

  private async ready(world: string | undefined): Promise<Loan> {
    const at = world === undefined ? -1 : this.idle.findIndex((m) => m.worlds.has(world));
    const member = at >= 0 ? this.idle.splice(at, 1)[0]! : (this.idle.pop() ?? (await this.start()));
    const ready = (await this.set(member, world)) ? member : await this.start();
    const has = world === undefined ? undefined : ready.worlds.get(world);
    return this.lend(ready, world, has?.kept);
  }

  /** The database beside the template that nothing is written to: where a statement is planned the same in every run. */
  planning(): Promise<Db> {
    this.plans ??= migrated().then((t) => connectTo(t.plans));
    return this.plans;
  }

  /** How many databases wait to be lent. */
  get waiting(): number {
    return this.idle.length;
  }

  private async start(): Promise<Member> {
    this.step = 'the template';
    const from = (await migrated()).rows;
    this.step = 'a copy of the template';
    const name = await copyOf(from);
    this.step = `the first reads of ${name}`;
    const clock = ownClock();
    if (clock) {
      const first = connectTo(name);
      await moveClock(first, clock);
      await first.close();
    }
    const db = clock ? onOwnClock(connectTo(name)) : connectTo(name);
    return { name, db, worlds: new Map(), shape: await one(db, SHAPE), restore: await one(db, RESTORE), sizes: await one(db, SIZES) };
  }

  /** Sets a member's rows to the world's, or the template's; false when it cannot be made clean. */
  private async set(member: Member, world: string | undefined): Promise<boolean> {
    const { db } = member;
    try {
      const has = world === undefined ? undefined : member.worlds.get(world);
      if (has) {
        // Asked for again, so it is the last to go.
        member.worlds.delete(world!);
        member.worlds.set(world!, has);
      }
      this.step = `the shape of ${member.name}`;
      if ((await one(db, SHAPE)) !== member.shape) throw new Error('the schema moved');
      const written = (await db.query<{ t: string }>(WRITTEN)).map((r) => r.t);
      if (written.length) {
        this.step = `the wipe of ${member.name}`;
        // No trigger and no foreign key runs for the wipe: an append-only table empties like any other, in any order.
        await db.exec(['set session_replication_role = replica', ...written.map((t) => `delete from public.${ident(t)}`), 'set session_replication_role = default'].join('; '));
        // Emptied files, so the next rows land where a new database would put them.
        this.step = `the vacuum of ${member.name}`;
        await db.exec(`vacuum ${written.map((t) => `public.${ident(t)}`).join(', ')}`);
        // Vacuum records each table as empty, and the planner then plans a read for an empty table, unlike a new database's.
        await db.exec(member.sizes);
      }
      this.step = `the rows put back in ${member.name}`;
      await db.exec((has ?? member).restore);
      return true;
    } catch {
      // A database that cannot be made clean is not lent again.
      await this.discard(member);
      return false;
    }
  }

  private async discard(member: Member): Promise<void> {
    this.step = `the drop of ${member.name}`;
    await drop(member.name).catch(() => undefined);
    await member.db.close().catch(() => undefined);
  }

  private lend(member: Member, world: string | undefined, kept: unknown | undefined): Loan {
    const heard: (() => Promise<void>)[] = [];
    /** The work not yet answered, and what it is. */
    const running = new Map<Promise<unknown>, string>();
    let lent = true;
    let marked = false;
    // Refused a moment later, as a real database fails: a promise made already rejected has no handler for a moment, and the runner fails whichever test waits on a rejection of its own just then.
    const gone = async (): Promise<never> => {
      await Promise.resolve();
      throw new Error('this test database was given back; a test that ended still reads it');
    };
    /** Follows a piece of work until it ends, so the database is not wiped under it. */
    const follow = <T>(what: string, work: Promise<T>): Promise<T> => {
      const ended = work.then(() => undefined, () => undefined).finally(() => running.delete(ended));
      running.set(ended, what);
      return work;
    };
    /** The member's connections with each statement read, inside a transaction too. */
    const read = (on: Db): Db => ({
      ...on,
      query: <T extends object = Row>(text: string, params?: readonly unknown[]) => {
        marked ||= ON_SESSION.test(text);
        return on.query<T>(text, params);
      },
      exec: (text) => {
        marked ||= ON_SESSION.test(text);
        return on.exec(text);
      },
      transaction: (fn) => on.transaction((tx) => fn(read(tx))),
    });
    const db = read(member.db);
    return {
      kept,
      keep: async (what) => {
        if (world === undefined) throw new Error('a loan that named no world keeps none');
        for (const [name, old] of member.worlds) {
          if (member.worlds.size < WORLDS) break;
          await member.db.exec(`drop schema ${old.schema} cascade`);
          member.worlds.delete(name);
        }
        const rows = await rowsAside(member.db, `test_pool_world_${++this.schemas}`);
        member.worlds.set(world, { ...rows, kept: what });
        member.shape = await one(member.db, SHAPE);
      },
      db: {
        query: <T extends object = Row>(text: string, params?: readonly unknown[]) => (lent ? follow(text, db.query<T>(text, params)) : gone()),
        exec: (text) => (lent ? follow(text, db.exec(text)) : gone()),
        transaction: (fn) => (lent ? follow('a transaction', db.transaction(fn)) : gone()),
        notify: (channel, payload) => (lent ? follow(`a notice on ${channel}`, db.notify(channel, payload)) : gone()),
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
          const quiet = await Promise.race([Promise.all(running.keys()).then(() => true), Bun.sleep(LEFT_RUNNING_MS).then(() => false)]);
          if (!quiet) {
            console.error(`a test left work running on ${member.name}, which is thrown away: ${[...running.values()].map((w) => w.replace(/\s+/g, ' ').slice(0, 300)).join('; ')}`);
            return this.discard(member);
          }
          if (marked) {
            await member.db.close();
            member.db = connectTo(member.name);
          }
          this.idle.push(member);
        },
      },
    };
  }
}

/** Copies every table that holds rows into a schema of its own, and reads where each sequence stands. */
async function rowsAside(db: Db, schema: string): Promise<Rows> {
  const tables = (await db.query<{ t: string }>(WRITTEN)).map((r) => r.t);
  await db.exec([`create schema ${schema}`, ...tables.map((t) => `create table ${schema}.${ident(t)} as table public.${ident(t)}`)].join('; '));
  // A generated column is worked out again on the way back, so it is left out of the copy.
  const columns = await db.query<{ t: string; cols: string }>(
    "select c.relname as t, string_agg(quote_ident(a.attname), ', ' order by a.attnum) as cols from pg_attribute a join pg_class c on c.oid = a.attrelid join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'public' and c.relname = any($1::text[]) and a.attnum > 0 and not a.attisdropped and a.attgenerated = '' group by c.relname",
    [tables],
  );
  const copies = columns.map((r) => `insert into public.${ident(r.t)} (${r.cols}) overriding system value select ${r.cols} from ${schema}.${ident(r.t)}`);
  const sequences = await db.query<{ s: string; last: string | null; start: string }>("select quote_ident(schemaname) || '.' || quote_ident(sequencename) as s, last_value::text as last, start_value::text as start from pg_sequences where schemaname = 'public'");
  // Set by value, never altered: altering a sequence is a schema change, and the pool counts those.
  const stood = sequences.map((q) => (q.last === null ? `select setval('${q.s}', ${q.start}, false)` : `select setval('${q.s}', ${q.last}, true)`));
  // No trigger and no foreign key runs for the copy: the rows went in by the rules once, and come back in any order.
  return { schema, restore: ['set session_replication_role = replica', ...copies, 'set session_replication_role = default', ...stood].join('; ') };
}

function ident(name: string): string {
  return `"${name.replace(/"/g, '""')}"`;
}

/** The one value, named `v`, a statement answers. */
async function one(db: Db, text: string): Promise<string> {
  return String((await db.query<{ v: unknown }>(text))[0]!.v);
}

/** The pool every hub test in this process draws from. */
export const testPool = new TestPool();
