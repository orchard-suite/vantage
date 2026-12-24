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
import { KINDS, type Kind, type Share } from './shares.ts';

/** What a plain statement is sent on: the pool, a unit's lane, or a transaction's own connection. */
export type Conn = Pick<Sql, 'unsafe'>;

/** The most connections one unit of work holds at once. */
export const PER_UNIT = 2;

/** The process's connections, handed out in turn so a wait for one is timed. */
export interface Turns {
  /** Runs `fn` once a connection is free; past `waitMs` of waiting it is refused with a PoolWait. */
  run<T>(fn: () => Promise<T>, waitMs?: number): Promise<T>;
  /** Takes a connection until the answer is called. */
  take(waitMs?: number): Promise<() => void>;
}

/** A wait for a connection passed its caller's limit (VAN-3123 point 5): the caller is told to try again, and nothing was sent. */
export class PoolWait extends Error {
  readonly code = 'POOL_WAIT';
  constructor(readonly waitMs: number) {
    super(`no database connection came free in ${waitMs} ms`);
    this.name = 'PoolWait';
  }
}

/** What a caller is told for each, as an agent reads it; a person's page says it in a sentence. */
export const GIVEN_UP_WORDS: Readonly<Record<'stopped' | 'busy', string>> = {
  stopped: 'this took longer than its limit, so the database stopped it; try again in a few seconds',
  busy: 'the database is busy; try again in a few seconds',
};

/** How long a caller told to try again waits first, in seconds. */
export const TRY_AGAIN_S = 5;

/** Why the database layer gave a statement up: `stopped` past its time limit, `busy` when no connection came free in time. */
export function givenUp(err: unknown): 'stopped' | 'busy' | undefined {
  const { code } = (err ?? {}) as { code?: string };
  return code === '57014' ? 'stopped' : code === 'POOL_WAIT' ? 'busy' : undefined;
}

/** How a pool's connections are split among its kinds of caller (shares.ts), and the kind that asks now. */
export interface Split {
  readonly share: Share;
  readonly kind: () => Kind;
}

interface Waiter {
  readonly kind: Kind;
  readonly at: number;
  go(): void;
}

/**
 * Hands out the pool's connections in turn, as many at once as the pool
 * holds, so a wait for one is timed: the driver would queue it unseen,
 * and the wait would read as the statement's own time. With a split, a
 * kind takes one only while it holds fewer than its ceiling and the free
 * ones outnumber what the other kinds are still owed of their floors; a
 * freed one goes first to the kind furthest under its floor, then to the
 * longest wait.
 */
export function turns(max: number, onWait?: (ms: number) => void, split?: Split): Turns {
  const share: Share = split?.share ?? { max, floors: { people: 0, agents: 0, in: 0, background: 0 }, ceilings: { people: max, agents: max, in: max, background: max } };
  const held: Record<Kind, number> = { people: 0, agents: 0, in: 0, background: 0 };
  let free = max;
  const waiting: Waiter[] = [];
  const owed = (but: Kind): number => KINDS.reduce((s, k) => (k === but ? s : s + Math.max(0, share.floors[k] - held[k])), 0);
  const may = (k: Kind): boolean => held[k] < share.ceilings[k] && free > owed(k);
  const grant = (): void => {
    for (;;) {
      let best: Waiter | undefined;
      for (const w of waiting) {
        if (!may(w.kind)) continue;
        const under = share.floors[w.kind] - held[w.kind];
        const bestUnder = best ? share.floors[best.kind] - held[best.kind] : -Infinity;
        if (!best || under > bestUnder || (under === bestUnder && w.at < best.at)) best = w;
      }
      if (!best) return;
      waiting.splice(waiting.indexOf(best), 1);
      best.go();
    }
  };
  const take = async (waitMs?: number): Promise<() => void> => {
    const kind = split?.kind() ?? 'people';
    if (may(kind)) {
      held[kind]++;
      free--;
    } else {
      const at = performance.now();
      try {
        await new Promise<void>((resolve, reject) => {
          const timer = waitMs === undefined ? undefined : setTimeout(() => (waiting.splice(waiting.indexOf(w), 1), reject(new PoolWait(waitMs))), waitMs);
          const w: Waiter = {
            kind,
            at,
            go: () => {
              clearTimeout(timer);
              held[kind]++;
              free--;
              resolve();
            },
          };
          waiting.push(w);
        });
      } finally {
        onWait?.(performance.now() - at);
      }
    }
    let given = false;
    return () => {
      if (given) return;
      given = true;
      held[kind]--;
      free++;
      grant();
    };
  };
  return {
    take,
    run: async (fn, waitMs) => {
      const give = await take(waitMs);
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
  async send<T>(key: object, fn: (sql: Conn) => Promise<T>, waitMs?: number): Promise<T> {
    if (this.inTx.getStore() === key) return this.pool.run(() => fn(this.root), waitMs);
    const u = this.unit(key);
    const lane = this.laneFor(u, waitMs);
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
  async transaction<T>(key: object, fn: () => Promise<T>, waitMs?: number): Promise<T> {
    if (this.inTx.getStore() === key) return this.pool.run(fn, waitMs);
    const u = this.unit(key);
    const before = u.lastTx;
    let ended!: () => void;
    u.lastTx = new Promise<void>((r) => (ended = r));
    u.txs++;
    try {
      await before;
      while (u.lanes.length >= PER_UNIT) await new Promise<void>((r) => (u.room = r));
      return await this.pool.run(() => this.inTx.run(key, fn), waitMs);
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
  private laneFor(u: Unit, waitMs: number | undefined): Lane {
    if (u.batch && !u.batch.dead) return u.batch;
    const live = u.lanes.filter((l) => !l.dead);
    const room = u.lanes.length + (u.txs > 0 ? 1 : 0) < PER_UNIT;
    const lane = room || !live.length ? this.open(u, waitMs) : u.txs > 0 ? live[0]! : live.reduce((a, b) => (b.open < a.open ? b : a));
    u.batch = lane;
    setImmediate(() => {
      if (u.batch === lane) u.batch = undefined;
    });
    return lane;
  }

  /** A new lane; a wait for its connection past `waitMs` fails the statements sent on it. */
  private open(u: Unit, waitMs: number | undefined): Lane {
    let give: (() => void) | undefined;
    let reserved: ReservedSql | undefined;
    let die!: (err: unknown) => void;
    const death = new Promise<never>((_, reject) => (die = reject));
    // Only a statement that waits on it hears of its death.
    death.catch(() => undefined);
    const sql = (async () => {
      give = await this.pool.take(waitMs);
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
