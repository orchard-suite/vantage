/** The Db over PGlite: Postgres in the process's own memory, with LISTEN and NOTIFY, for a hub that must share nothing (`scratch.ts`). */
import { PGlite, type PGliteInterface, type Transaction } from '@electric-sql/pglite';
import { Notices, type Db, type Row } from './db.ts';
import { noticesOf, Teller, type Notice } from './tell.ts';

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
  const teller = new Teller((channel, payload) => (pg.closed ? Promise.resolve() : pg.query('select pg_notify($1, $2)', [channel, payload])), () => undefined);
  return wrap(pg, pg, teller);
}

/** Runs one call to the database, naming a failure to start. */
async function named<T>(call: () => Promise<T>): Promise<T> {
  try {
    return await call();
  } catch (e) {
    throw outOfRoom(e);
  }
}

/** A transaction's notices and tells, sent once it commits. */
interface Outgoing {
  readonly notices: Notices;
  readonly told: Notice[];
}

function wrap(root: PGliteInterface, exec: PGliteInterface | Transaction, teller: Teller, out?: Outgoing): Db {
  const told = (notices: readonly Notice[]): void => {
    if (out) out.told.push(...notices);
    else for (const [channel, payload] of notices) teller.tell(channel, payload);
  };
  return {
    query: async <T extends object>(text: string, params: readonly unknown[] = []) => {
      const res = await named(() => exec.query<T>(text, [...params]));
      told(noticesOf(text));
      return res.rows;
    },
    exec: async (text) => {
      await named(() => exec.exec(text));
      told(noticesOf(text));
    },
    transaction: async (fn) => {
      if (exec !== root) return fn(wrap(root, exec, teller, out));
      const mine: Outgoing = { notices: new Notices(), told: [] };
      const result = await root.transaction(async (tx) => fn(wrap(root, tx, teller, mine)));
      await mine.notices.send((text, params) => root.query(text, [...params]));
      for (const [channel, payload] of mine.told) teller.tell(channel, payload);
      return result;
    },
    // One process holds the database, so a subscription never drops.
    listen: async (channel, handler) => {
      const un = await root.listen(channel, (payload) => handler(payload));
      return async () => {
        await un();
      };
    },
    notify: async (channel, payload) => {
      if (out) out.notices.add(channel, payload);
      else await root.query('select pg_notify($1, $2)', [channel, payload]);
    },
    tell: (channel, payload = '') => told([[channel, payload]]),
    close: async () => {
      teller.stop();
      if (!root.closed) held.closed++;
      await root.close();
    },
  };
}
