/**
 * How one unit of work (a request, a job, a pass) uses the pool (VAN-3123
 * point 6). It holds at most `PER_UNIT` connections at once, so one page
 * that asks many things side by side never takes every connection its
 * process has. The statements it sends in one turn of the event loop go
 * on one of its connections together, and the driver writes them before
 * it reads any answer, so they reach the database in one trip; each still
 * gets its own answer or its own error. A connection a unit holds for its
 * plain statements is a lane, given back the moment nothing waits on it.
 *
 * A transaction is one of the unit's connections too, and one runs at a
 * time. What a transaction's callback sends past its own transaction (a
 * plain statement, or a transaction of its own) takes a connection of its
 * own, as before lanes: queued behind the unit's other statements, it
 * could wait on a lock its own transaction holds.
 */
import { AsyncLocalStorage } from 'node:async_hooks';
import type { ReservedSql, Sql } from 'postgres';

/** The most connections one unit of work holds at once. */
export const PER_UNIT = 2;

/** The process's connections, handed out in turn so a wait for one is timed. */
export interface Turns {
  /** Runs `fn` once a connection is free. */
  run<T>(fn: () => Promise<T>): Promise<T>;
  /** Takes a connection until the answer is called. */
  take(): Promise<() => void>;
}

/**
 * Hands out the pool's connections in turn, as many at once as the pool
 * holds, so a wait for one is timed: the driver would queue it unseen,
 * and the wait would read as the statement's own time.
 */
export function turns(max: number, onWait?: (ms: number) => void): Turns {
  let free = max;
  const waiting: (() => void)[] = [];
  const take = async (): Promise<() => void> => {
    if (free > 0) free--;
    else {
      const at = performance.now();
      await new Promise<void>((r) => waiting.push(r));
      onWait?.(performance.now() - at);
    }
    let given = false;
    return () => {
      if (given) return;
      given = true;
      const next = waiting.shift();
      if (next) next();
      else free++;
    };
  };
  return {
    take,
    run: async (fn) => {
      const give = await take();
      try {
        return await fn();
      } finally {
        give();
      }
    },
  };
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

interface Lane {
  readonly sql: Promise<ReservedSql>;
  /** Statements sent on it that have not answered. */
  open: number;
  /** Settled with the error that killed its connection: a statement the driver still held for it is never answered. */
  readonly death: Promise<never>;
  die(err: unknown): void;
  dead: boolean;
  close(): void;
}

interface Unit {
  /** Oldest first. */
  readonly lanes: Lane[];
  /** The lane this turn's statements go on. */
  batch: Lane | undefined;
  /** Transactions running or waiting for their turn; each holds a connection's room from the moment it asks. */
  txs: number;
  /** Ends when the transaction asked for last ends. */
  lastTx: Promise<void>;
  /** The transaction whose turn came, waiting for a lane to end. */
  room: (() => void) | undefined;
}

export class Lanes {
  private readonly units = new WeakMap<object, Unit>();
  /** The unit whose transaction's callback runs now. */
  private readonly inTx = new AsyncLocalStorage<object>();

  constructor(
    private readonly root: Sql,
    private readonly pool: Turns,
  ) {}

  /** One plain statement of the unit, on its lane for this turn. */
  async send<T>(key: object, fn: (sql: Sql) => Promise<T>): Promise<T> {
    if (this.inTx.getStore() === key) return this.pool.run(() => fn(this.root));
    const u = this.unit(key);
    const lane = this.laneFor(u);
    lane.open++;
    try {
      return await Promise.race([lane.sql.then(fn), lane.death]);
    } catch (err) {
      if (dropped(err)) lane.die(err);
      throw err;
    } finally {
      if (--lane.open === 0) this.end(u, lane);
    }
  }

  /** A transaction of the unit, once the one it asked for before has ended. */
  async transaction<T>(key: object, fn: () => Promise<T>): Promise<T> {
    if (this.inTx.getStore() === key) return this.pool.run(fn);
    const u = this.unit(key);
    const before = u.lastTx;
    let ended!: () => void;
    u.lastTx = new Promise<void>((r) => (ended = r));
    u.txs++;
    try {
      await before;
      while (u.lanes.length >= PER_UNIT) await new Promise<void>((r) => (u.room = r));
      return await this.pool.run(() => this.inTx.run(key, fn));
    } finally {
      u.txs--;
      ended();
    }
  }

  private unit(key: object): Unit {
    let u = this.units.get(key);
    if (!u) this.units.set(key, (u = { lanes: [], batch: undefined, txs: 0, lastTx: Promise.resolve(), room: undefined }));
    return u;
  }

  /**
   * This turn's lane: a new one while the unit has room, else one it
   * holds. Beside a transaction the oldest, so the newer ends and the
   * transaction waiting for it gets its room.
   */
  private laneFor(u: Unit): Lane {
    if (u.batch && !u.batch.dead) return u.batch;
    const live = u.lanes.filter((l) => !l.dead);
    const room = u.lanes.length + (u.txs > 0 ? 1 : 0) < PER_UNIT;
    const lane = room || !live.length ? this.open(u) : u.txs > 0 ? live[0]! : live.reduce((a, b) => (b.open < a.open ? b : a));
    u.batch = lane;
    setImmediate(() => {
      if (u.batch === lane) u.batch = undefined;
    });
    return lane;
  }

  private open(u: Unit): Lane {
    let give: (() => void) | undefined;
    let reserved: ReservedSql | undefined;
    let die!: (err: unknown) => void;
    const death = new Promise<never>((_, reject) => (die = reject));
    // Only a statement that waits on it hears of its death.
    death.catch(() => undefined);
    const sql = (async () => {
      give = await this.pool.take();
      reserved = await this.root.reserve();
      return reserved;
    })();
    const lane: Lane = {
      sql,
      open: 0,
      death,
      dead: false,
      die: (err) => {
        lane.dead = true;
        die(err);
      },
      close: () => {
        // A connection that died is the driver's to close; handed back, the driver would write on it.
        if (!lane.dead) reserved?.release();
        give?.();
      },
    };
    // A lane that never opened fails its statements, and no statement is sent on it again.
    sql.catch(() => void (lane.dead = true));
    u.lanes.push(lane);
    return lane;
  }

  private end(u: Unit, lane: Lane): void {
    u.lanes.splice(u.lanes.indexOf(lane), 1);
    if (u.batch === lane) u.batch = undefined;
    lane.close();
    const room = u.room;
    u.room = undefined;
    room?.();
  }
}
