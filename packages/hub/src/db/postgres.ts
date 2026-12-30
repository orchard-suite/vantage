/** The runtime Db over the `postgres` driver. */
import postgres, { type Row as DriverRow, type Sql, type TransactionSql } from 'postgres';
import { Notices, type Db, type Row } from './db.ts';
import { noticesOf, Teller, type Notice } from './tell.ts';
import { dropped, Lanes, turns, type Conn, type Split } from './lanes.ts';
import type { Logger } from '../log.ts';

/** A password asked for again each time a connection opens, for a credential that expires. */
export type PasswordSource = () => Promise<string>;

/** How a pool tells its caller each wait for a free connection, in milliseconds. */
export type OnPoolWait = (ms: number) => void;

/** The unit of work a statement is sent for, when one is running: its statements share at most two connections (lanes.ts). */
export type UnitOf = () => object | undefined;

/** How long the work running now lets a statement run, and wait for a connection, in milliseconds (VAN-3123 point 5). */
export interface Limits {
  readonly statementMs: number;
  readonly waitMs: number;
}

export interface PoolOptions {
  readonly max: number;
  readonly password?: PasswordSource | undefined;
  readonly onWait?: OnPoolWait | undefined;
  readonly unit?: UnitOf | undefined;
  /** The limits of the work running now; none leaves a statement unlimited. */
  readonly limits?: (() => Limits | undefined) | undefined;
  /** Every session's own limit on a statement, the net under a stop the hub could not send. */
  readonly backstopMs?: number | undefined;
  /** How the connections are split among the kinds of caller (shares.ts); none hands them out in the order asked. */
  readonly split?: Split | undefined;
}

export function connectPostgres(url: string, log: Logger, opts: PoolOptions = { max: 10 }): Db {
  const sql = postgres(url, {
    max: opts.max,
    ...(opts.password ? { password: opts.password } : {}),
    // A failover leaves the old address dead for some seconds; give up on a connection fast and retry.
    connect_timeout: 5,
    // Each parameter is typed from its JavaScript value, as the hub's statements were written for; left to
    // the server, a parameter no column or cast types (`$1 is null`) is refused.
    infer: true,
    // The hub's queries read few rows through many composed conditions. The planner prices such a query far above
    // what it does, and past a price Postgres compiles it first, which costs seconds where the query takes
    // milliseconds. So no session of the hub's compiles a query.
    // Planning such a query costs more than running it, and Postgres plans it again for each call until a
    // reused plan looks as cheap, which an id list or a reach never does. So a session plans each prepared
    // statement once and reuses that plan; a shipped word the plan must see is written into the text.
    connection: { jit: 'off', plan_cache_mode: 'force_generic_plan', ...(opts.backstopMs ? { statement_timeout: opts.backstopMs } : {}) },
    onnotice: (n) => log.debug('db.notice', { message: n.message }),
    // The hub passes json columns as already-encoded text; the driver's default would encode the string a second time.
    types: {
      json: { to: 114, from: [114, 3802], serialize: (v: unknown) => (typeof v === 'string' ? v : JSON.stringify(v)), parse: (v: string) => JSON.parse(v) as unknown },
      // A time passed as text goes to the server as it is; the driver's default makes it a Date, which keeps only milliseconds, so a time read back as text would never equal itself.
      date: { to: 1184, from: [1082, 1114, 1184], serialize: (v: unknown) => (typeof v === 'string' ? v : (v instanceof Date ? v : new Date(v as number)).toISOString()), parse: (v: string) => new Date(v) },
    },
  });
  log.info('db.connect', { driver: 'postgres', host: safeHost(url), pool: opts.max, ...(opts.split ? { floors: opts.split.share.floors, ceilings: opts.split.share.ceilings } : {}), auth: opts.password ? 'token' : 'password' });
  const pool = turns(opts.max, opts.onWait, opts.split);
  const lanes = new Lanes(sql, pool);
  const unit = opts.unit;
  const send: Send = <T>(fn: (s: Conn) => Promise<T>, waitMs?: number): Promise<T> => {
    const key = unit?.();
    return key ? lanes.send(key, fn, waitMs) : pool.run(() => fn(sql), waitMs);
  };
  const begin: Begin = <T>(fn: () => Promise<T>, waitMs?: number): Promise<T> => {
    const key = unit?.();
    return key ? lanes.transaction(key, fn, waitMs) : pool.run(fn, waitMs);
  };
  const teller = new Teller((channel, payload) => pool.run(() => sql.notify(channel, payload)), (err) => log.warn('db.tell.failed', { error: err as Error }));
  return wrap(sql, sql, log, { send, begin, limits: opts.limits ?? (() => undefined) }, teller);
}

/** Sends a plain statement on a connection the pool hands out: the unit's lane when one runs. */
type Send = <T>(fn: (sql: Conn) => Promise<T>, waitMs?: number) => Promise<T>;
/** Begins a transaction once its unit and the pool have room for it. */
type Begin = <T>(fn: () => Promise<T>, waitMs?: number) => Promise<T>;

/** How the root's statements and transactions reach a connection, and the limits they run under. */
interface Ways {
  readonly send: Send;
  readonly begin: Begin;
  readonly limits: () => Limits | undefined;
}

/** A statement the driver is told to cancel once it has run `ms`: the database stops it, and its connection is free at once. */
export function stopAfter<T>(q: Promise<T> & { cancel(): Promise<void> }, ms: number | undefined): Promise<T> {
  if (ms === undefined) return q;
  // A cancel goes on a connection of its own, so it can fail where the statement has not: the statement answers for both, and a rejection nobody holds ends the process.
  const timer = setTimeout(() => void q.cancel().catch(() => undefined), ms);
  return q.finally(() => clearTimeout(timer));
}

/** Inside a transaction: whether its connection has died, and the notices and tells it sends once it commits. */
interface TxState {
  dead: boolean;
  readonly notices: Notices;
  readonly told: Notice[];
}

function wrap(root: Sql, sql: Sql | TransactionSql, log: Logger, ways: Ways, teller: Teller, tx?: TxState): Db {
  const told = (notices: readonly Notice[]): void => {
    if (tx) tx.told.push(...notices);
    else for (const [channel, payload] of notices) teller.tell(channel, payload);
  };
  // Inside a transaction its own connection is held already; waiting for another would wait on itself.
  const send: Send = sql === root ? ways.send : (fn) => fn(sql);
  const db: Db = {
    query: async <T extends object>(text: string, params: readonly unknown[] = []) => {
      // The driver crashes the process when asked to write on a connection it has closed.
      if (tx?.dead) throw Object.assign(new Error('write CONNECTION_CLOSED (transaction connection lost)'), { code: 'CONNECTION_CLOSED' });
      // Outside a transaction a query is sent again when it never reached the server, or when it
      // only reads; a database failing over refuses or drops connections for a few seconds.
      const read = READ.test(text);
      const limit = ways.limits();
      for (let attempt = 1; ; attempt++) {
        try {
          // Prepared, so each connection keeps a statement's parse and, once the server finds a generic plan as good, its
          // plan too: the hub's composed reads cost more to plan than to run, and planning each call again filled the CPU.
          // A statement stopped at its limit is never sent again: neither code below names it.
          const rows = await send((s) => stopAfter(s.unsafe(text, params.map(bindable) as never[], { prepare: true }), limit?.statementMs), limit?.waitMs);
          told(noticesOf(text));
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
      const limit = ways.limits();
      await send((s) => stopAfter(s.unsafe(text), limit?.statementMs), limit?.waitMs);
      told(noticesOf(text));
    },
    transaction: async (fn) => {
      // A transaction whose connection died before its commit went out was rolled back by the
      // server, so it runs again whole; one that died during its commit may have landed and does not.
      let stale = 0;
      for (let attempt = 1; ; attempt++) {
        let committing = false;
        try {
          const state: TxState = { dead: false, notices: new Notices(), told: [] };
          const out = await (sql === root ? ways.begin : <T>(f: () => Promise<T>) => f())(() => (sql as Sql).begin(async (t) => {
            let result: Awaited<ReturnType<typeof fn>>;
            try {
              result = await fn(wrap(root, t, log, ways, teller, state));
            } catch (err) {
              // On a lost connection the driver would write a rollback on the dead socket and crash
              // the process. The server has rolled back already, and the driver's own close handler
              // rejects this transaction, so this callback is left unsettled instead.
              if (state.dead) return new Promise<never>(() => undefined);
              throw err;
            }
            committing = true;
            return result;
          }), ways.limits()?.waitMs);
          if (state.notices.size) await send((s) => sendAfter(s, state.notices, log));
          told(state.told);
          return out as Awaited<ReturnType<typeof fn>>;
        } catch (err) {
          // The driver has dropped the statement a release made stale, so the next run is past it, at once.
          if (sql === root && !committing && outdated(err) && stale++ < STALE) {
            log.info('db.stale', { transaction: true, statements: stale });
            attempt--;
            continue;
          }
          if (sql !== root || committing || attempt >= RETRIES || !(neverSent(err) || dropped(err))) throw err;
          log.warn('db.retry', { attempt, transaction: true, code: (err as { code?: string }).code ?? null, error: (err as Error).message });
          await pause(attempt);
        }
      }
    },
    listen: async (channel, handler, again) => {
      // A first subscription the database does not answer is refused, so a start during a
      // failover first waits, through a retried read, for the database to answer.
      await db.query('select 1');
      let first = true;
      // The driver subscribes again after its connection drops; what was sent meanwhile is lost, so the listener reads it.
      const back = (): void => {
        if (first) return void (first = false);
        log.info('db.listen.again', { channel });
        again?.();
      };
      // The driver subscribes again until the database answers, however long it is down.
      const req = await root.listen(channel, (payload: string) => handler(payload), back);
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
    tell: (channel, payload = '') => told([[channel, payload]]),
    close: async () => {
      teller.stop();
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
async function sendAfter(sql: Conn, notices: Notices, log: Logger): Promise<void> {
  const n = notices.size;
  try {
    await notices.send((text, params) => sql.unsafe(text, params.map(bindable) as never[]));
  } catch (err) {
    log.warn('db.notify.failed', { notices: n, error: err as Error });
  }
}

const RETRIES = 5;
/** The most statements of one transaction that may be found stale: each is found by a run of its own. */
const STALE = 50;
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
 * A release changed what a prepared statement answers, such as a column more
 * of a `select *`, while this process ran on. Outside a transaction the
 * driver prepares it again and sends it; inside one the server has already
 * undone the transaction, so it is run again whole.
 */
const outdated = (err: unknown): boolean => (err as { routine?: string }).routine === 'RevalidateCachedQuery';

function safeHost(url: string): string {
  try {
    return new URL(url).host;
  } catch {
    return 'unparseable';
  }
}
