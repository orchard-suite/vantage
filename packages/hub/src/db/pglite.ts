/** The test Db over PGlite: in-memory Postgres with LISTEN and NOTIFY. */
import { PGlite, type PGliteInterface, type Transaction } from '@electric-sql/pglite';
import { Notices, type Db, type Row } from './db.ts';

/** The in-memory databases this process has started, closed, and seen the collector free. */
export interface Held {
  readonly started: number;
  readonly closed: number;
  readonly freed: number;
}

const held = { started: 0, closed: 0, freed: 0 };
const collected = new FinalizationRegistry<undefined>(() => {
  held.freed++;
});

/**
 * An error from a database that could not start for lack of memory, named
 * with what the process holds. A bun process holds only about a hundred of
 * these at once, and a closed one counts until the collector frees it. A
 * start with no memory left aborts the WebAssembly runtime. The counts
 * tell a process that ran out of room from a test that broke.
 * Any other error passes through as it was.
 */
export function outOfRoom(e: unknown, now: Held = held): unknown {
  const text = String(e);
  if (!/out of memory|failed to initialize|aborted\(\)/i.test(text)) return e;
  return new Error(`an in-memory Postgres could not start (${text}): this process has started ${now.started} in-memory databases, closed ${now.closed}, and the collector has freed ${now.freed}`, { cause: e });
}

export function connectPglite(pg: PGliteInterface = new PGlite()): Db {
  held.started++;
  collected.register(pg, undefined);
  return wrap(pg, pg);
}

/** Runs one call to the database, naming a failure to start. */
async function named<T>(call: () => Promise<T>): Promise<T> {
  try {
    return await call();
  } catch (e) {
    throw outOfRoom(e);
  }
}

function wrap(root: PGliteInterface, exec: PGliteInterface | Transaction, notices?: Notices): Db {
  return {
    query: async <T extends object>(text: string, params: readonly unknown[] = []) => {
      const res = await named(() => exec.query<T>(text, [...params]));
      return res.rows;
    },
    exec: async (text) => {
      await named(() => exec.exec(text));
    },
    transaction: async (fn) => {
      if (exec !== root) return fn(wrap(root, exec, notices));
      const held = new Notices();
      const out = await root.transaction(async (tx) => fn(wrap(root, tx, held)));
      await held.send((text, params) => root.query(text, [...params]));
      return out;
    },
    listen: async (channel, handler) => {
      const un = await root.listen(channel, (payload) => handler(payload));
      return async () => {
        await un();
      };
    },
    notify: async (channel, payload) => {
      if (notices) notices.add(channel, payload);
      else await root.query('select pg_notify($1, $2)', [channel, payload]);
    },
    close: async () => {
      if (!root.closed) held.closed++;
      await root.close();
    },
  };
}
