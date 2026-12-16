/** The runtime Db over the `postgres` driver. */
import postgres, { type Sql, type TransactionSql } from 'postgres';
import { Notices, type Db, type Row } from './db.ts';
import type { Logger } from '../log.ts';

/** A password asked for again each time a connection opens, for a credential that expires. */
export type PasswordSource = () => Promise<string>;

/** How a pool tells its caller each wait for a free connection, in milliseconds. */
export type OnPoolWait = (ms: number) => void;

export function connectPostgres(url: string, log: Logger, opts: { max: number; password?: PasswordSource | undefined; onWait?: OnPoolWait | undefined } = { max: 10 }): Db {
  const sql = postgres(url, {
    max: opts.max,
    ...(opts.password ? { password: opts.password } : {}),
    // A failover leaves the old address dead for some seconds; give up on a connection fast and retry.
    connect_timeout: 5,
    // The hub's queries read few rows through many composed conditions. The planner prices such a query far above
    // what it does, and past a price Postgres compiles it first, which costs seconds where the query takes
    // milliseconds. So no session of the hub's compiles a query.
    // Planning such a query costs more than running it, and Postgres plans it again for each call until a
    // reused plan looks as cheap, which an id list or a reach never does. So a session plans each prepared
    // statement once and reuses that plan; a shipped word the plan must see is written into the text.
    connection: { jit: 'off', plan_cache_mode: 'force_generic_plan' },
    onnotice: (n) => log.debug('db.notice', { message: n.message }),
    // The hub passes json columns as already-encoded text; the driver's default would encode the string a second time.
    types: {
      json: { to: 114, from: [114, 3802], serialize: (v: unknown) => (typeof v === 'string' ? v : JSON.stringify(v)), parse: (v: string) => JSON.parse(v) as unknown },
      // A time passed as text goes to the server as it is; the driver's default makes it a Date, which keeps only milliseconds, so a time read back as text would never equal itself.
      date: { to: 1184, from: [1082, 1114, 1184], serialize: (v: unknown) => (typeof v === 'string' ? v : (v instanceof Date ? v : new Date(v as number)).toISOString()), parse: (v: string) => new Date(v) },
    },
  });
  log.info('db.connect', { driver: 'postgres', host: safeHost(url), pool: opts.max, auth: opts.password ? 'token' : 'password' });
  return wrap(sql, sql, log, turns(opts.max, opts.onWait));
}

/** Runs a statement or a transaction once one of the pool's connections is free. */
type Turn = <T>(fn: () => Promise<T>) => Promise<T>;

/**
 * Hands out the pool's connections in turn, as many at once as the pool
 * holds, so a wait for one is timed: the driver would queue it unseen,
 * and the wait would read as the statement's own time.
 */
export function turns(max: number, onWait?: OnPoolWait): Turn {
  let free = max;
  const waiting: (() => void)[] = [];
  return async (fn) => {
    if (free > 0) free--;
    else {
      const at = performance.now();
      await new Promise<void>((r) => waiting.push(r));
      onWait?.(performance.now() - at);
    }
    try {
      return await fn();
    } finally {
      const next = waiting.shift();
      if (next) next();
      else free++;
    }
  };
}

/** Inside a transaction: whether its connection has died, and the notices it sends once it commits. */
interface TxState {
  dead: boolean;
  readonly notices: Notices;
}

function wrap(root: Sql, sql: Sql | TransactionSql, log: Logger, turn: Turn, tx?: TxState): Db {
  // Inside a transaction its own connection is held already; waiting for another would wait on itself.
  const take: Turn = sql === root ? turn : (fn) => fn();
  const db: Db = {
    query: async <T extends object>(text: string, params: readonly unknown[] = []) => {
      // The driver crashes the process when asked to write on a connection it has closed.
      if (tx?.dead) throw Object.assign(new Error('write CONNECTION_CLOSED (transaction connection lost)'), { code: 'CONNECTION_CLOSED' });
      // Outside a transaction a query is sent again when it never reached the server, or when it
      // only reads; a database failing over refuses or drops connections for a few seconds.
      const read = READ.test(text);
      for (let attempt = 1; ; attempt++) {
        try {
          // Prepared, so each connection keeps a statement's parse and, once the server finds a generic plan as good, its
          // plan too: the hub's composed reads cost more to plan than to run, and planning each call again filled the CPU.
          const rows = await take(() => sql.unsafe(text, params.map(bindable) as never[], { prepare: true }));
          return rows as unknown as T[];
        } catch (err) {
          if (tx && dropped(err)) tx.dead = true;
          if (sql !== root || attempt >= RETRIES || !(neverSent(err) || (read && dropped(err)))) throw err;
          log.warn('db.retry', { attempt, code: (err as { code?: string }).code ?? null, error: (err as Error).message });
          await pause(attempt);
        }
      }
    },
    exec: async (text) => {
      await take(() => sql.unsafe(text));
    },
    transaction: async (fn) => {
      // A transaction whose connection died before its commit went out was rolled back by the
      // server, so it runs again whole; one that died during its commit may have landed and does not.
      for (let attempt = 1; ; attempt++) {
        let committing = false;
        try {
          const state: TxState = { dead: false, notices: new Notices() };
          const out = await take(() => (sql as Sql).begin(async (t) => {
            let result: Awaited<ReturnType<typeof fn>>;
            try {
              result = await fn(wrap(root, t, log, turn, state));
            } catch (err) {
              // On a lost connection the driver would write a rollback on the dead socket and crash
              // the process. The server has rolled back already, and the driver's own close handler
              // rejects this transaction, so this callback is left unsettled instead.
              if (state.dead) return new Promise<never>(() => undefined);
              throw err;
            }
            committing = true;
            return result;
          }));
          if (state.notices.size) await take(() => sendAfter(root, state.notices, log));
          return out as Awaited<ReturnType<typeof fn>>;
        } catch (err) {
          if (sql !== root || committing || attempt >= RETRIES || !(neverSent(err) || dropped(err))) throw err;
          log.warn('db.retry', { attempt, transaction: true, code: (err as { code?: string }).code ?? null, error: (err as Error).message });
          await pause(attempt);
        }
      }
    },
    listen: async (channel, handler) => {
      // The driver keeps a failed subscription and fails every later one on that channel, so a
      // start during a failover first waits, through a retried read, for the database to answer.
      await db.query('select 1');
      const req = await root.listen(channel, (payload) => handler(payload));
      log.debug('db.listen', { channel });
      return async () => {
        await req.unlisten();
        log.debug('db.unlisten', { channel });
      };
    },
    notify: async (channel, payload) => {
      // Inside a transaction the notice waits for the commit: a listener told sooner looks for rows it cannot see yet.
      if (tx) tx.notices.add(channel, payload);
      else await root.notify(channel, payload);
    },
    close: async () => {
      await root.end({ timeout: 5 });
      log.info('db.close', { driver: 'postgres' });
    },
  };
  return db;
}

/**
 * The driver names an array parameter's type by its first element, so a
 * list of dates goes to the server as one timestamp and `$1::timestamptz[]`
 * fails. Dates and big integers inside an array go as text: the parameter
 * is then untyped, and the query's own cast decides.
 */
export function bindable(param: unknown): unknown {
  if (!Array.isArray(param)) return param;
  return param.map((x: unknown) => (x instanceof Date ? x.toISOString() : typeof x === 'bigint' ? String(x) : Array.isArray(x) ? bindable(x) : x));
}

/** A committed transaction's notices; the write stands whether or not they go out, so a failure is only logged. */
async function sendAfter(root: Sql, notices: Notices, log: Logger): Promise<void> {
  const n = notices.size;
  try {
    await notices.send((text, params) => root.unsafe(text, params.map(bindable) as never[]));
  } catch (err) {
    log.warn('db.notify.failed', { notices: n, error: err as Error });
  }
}

const RETRIES = 5;
const READ = /^\s*select\b(?![\s\S]*\bfor\s+(update|share|no\s+key\s+update|key\s+share)\b)/i;

function pause(attempt: number): Promise<void> {
  return new Promise((r) => setTimeout(r, 500 * 2 ** (attempt - 1)));
}

/** No connection could be made, or the server refused it while starting: the query never left the client. */
export function neverSent(err: unknown): boolean {
  const { code } = err as { code?: string };
  return code === 'CONNECT_TIMEOUT' || code === 'ECONNREFUSED' || code === 'ENOTFOUND' || code === 'EAI_AGAIN' || code === '57P03';
}

/**
 * The connection died under a query, or the server shut the session down:
 * the query may have run, so only a read or an uncommitted transaction is
 * safe to send again.
 */
export function dropped(err: unknown): boolean {
  const { code } = err as { code?: string };
  return code === 'CONNECTION_CLOSED' || code === 'CONNECTION_ENDED' || code === 'CONNECTION_DESTROYED' || code === '57P01';
}

function safeHost(url: string): string {
  try {
    return new URL(url).host;
  } catch {
    return 'unparseable';
  }
}
