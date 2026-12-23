/**
 * A relay in front of the bench's Postgres that holds every byte for a
 * set time each way, so a trip to the database here takes what it takes
 * on the busiest hub (VAN-3123 point 6). Postgres in Docker on the same
 * machine answers a trivial statement many times faster than a database
 * across a network, and a page that makes many trips is fast here and
 * slow there. Only the hub's connections go through it; filling and
 * resetting the bench's database go straight.
 */
import { readFileSync } from 'node:fs';
import type { Socket, TCPSocketListener } from 'bun';
import { databasePassword } from '../../packages/hub/src/db/auth.ts';
import { connectPostgres, type PasswordSource } from '../../packages/hub/src/db/postgres.ts';
import { silentLogger } from '../../packages/hub/src/log.ts';
import { MODEL_FILE, type Model } from './perf/model.ts';

/** The longest a timer may take past what it was set for. */
const TIMER_FLOOR_MS = 1.5;

/** One way of one connection: bytes waiting for their time, then bytes the socket has not taken yet. */
class Lane {
  private readonly held: { at: number; data: Uint8Array }[] = [];
  private unsent: Uint8Array[] = [];
  private armed = false;
  constructor(
    private readonly to: () => Socket<unknown> | undefined,
    private readonly holdMs: number,
  ) {}

  push(data: Uint8Array): void {
    this.held.push({ at: performance.now() + this.holdMs, data: data.slice() });
    this.arm();
  }

  /**
   * A timer fires no sooner than about a millisecond after it is set, so
   * it waits out only what is left past that, and the last of the hold is
   * counted out a turn of the event loop at a time.
   */
  private arm(): void {
    if (this.armed || !this.held.length) return;
    this.armed = true;
    const wait = this.held[0]!.at - performance.now();
    if (wait > TIMER_FLOOR_MS) setTimeout(() => this.fire(), wait - TIMER_FLOOR_MS);
    else setImmediate(() => this.fire());
  }

  private fire(): void {
    this.armed = false;
    const now = performance.now();
    while (this.held.length && this.held[0]!.at <= now) this.unsent.push(this.held.shift()!.data);
    this.drain();
    this.arm();
  }

  /** Writes what the socket takes; the rest waits for it to drain. */
  drain(): void {
    const s = this.to();
    if (!s) return;
    while (this.unsent.length) {
      const head = this.unsent[0]!;
      const n = s.write(head);
      if (n < head.length) {
        this.unsent[0] = head.subarray(n);
        return;
      }
      this.unsent.shift();
    }
  }
}

interface Pair {
  up?: Socket<unknown>;
  toUp: Lane;
  toClient: Lane;
  closed: boolean;
}

export interface Relay {
  /** The server's URL as the hub should reach it: through the relay. */
  readonly url: string;
  readonly delayMs: number;
  stop(): void;
}

/** Relays `server` (a postgres:// URL) on a free local port, adding `delayMs` to every round trip, half each way. */
export async function startRelay(server: string, delayMs: number, port = 0, hostname = '127.0.0.1'): Promise<Relay> {
  const target = new URL(server);
  const half = delayMs / 2;
  const listener: TCPSocketListener<Pair> = Bun.listen<Pair>({
    hostname,
    port,
    socket: {
      open(client) {
        const pair: Pair = { toUp: new Lane(() => pair.up, half), toClient: new Lane(() => client as Socket<unknown>, half), closed: false };
        client.data = pair;
        void Bun.connect<undefined>({
          hostname: target.hostname,
          port: Number(target.port || 5432),
          socket: {
            open(up) {
              pair.up = up as Socket<unknown>;
              pair.toUp.drain();
            },
            data(_up, data) {
              pair.toClient.push(data);
            },
            drain() {
              pair.toUp.drain();
            },
            close() {
              if (!pair.closed) setTimeout(() => client.end(), half + 1);
              pair.closed = true;
            },
            error() {
              client.end();
            },
          },
        }).catch(() => client.end());
      },
      data(client, data) {
        client.data.toUp.push(data);
      },
      drain(client) {
        client.data.toClient.drain();
      },
      close(client) {
        const up = client.data.up;
        client.data.closed = true;
        if (up) setTimeout(() => up.end(), half + 1);
      },
    },
  });
  const url = Object.assign(new URL(server), { hostname: '127.0.0.1', port: String(listener.port) }).toString();
  return { url, delayMs, stop: () => listener.stop(true) };
}

/** The median time of a trivial statement on `server`, sent one at a time on one connection, in ms. */
export async function tripMs(server: string, n = 200, password?: PasswordSource): Promise<number> {
  const db = connectPostgres(server, silentLogger, { max: 1, ...(password ? { password } : {}) });
  try {
    for (let i = 0; i < 20; i++) await db.query('select $1::int as x', [i]);
    const times: number[] = [];
    for (let i = 0; i < n; i++) {
      const t = performance.now();
      await db.query('select $1::int as x', [i]);
      times.push(performance.now() - t);
    }
    times.sort((a, b) => a - b);
    return times[Math.floor(times.length / 2)]!;
  } finally {
    await db.close();
  }
}

/** The busiest hub's time of one trip, from the load model, in ms. */
export function busiestTripMs(): number {
  const model = JSON.parse(readFileSync(MODEL_FILE, 'utf8')) as Model;
  if (!model.database) throw new Error('the load model names no trip time; run scripts/bench/perf/model.ts');
  return model.database.tripMs;
}

/**
 * The delay that makes a trip to `server` through the relay take as long
 * as one on the busiest hub: what the busiest hub's takes, less what one
 * takes through a relay that adds nothing, since the relay's own hop
 * costs a little too. Answers the straight time and the busiest beside it.
 */
export async function delayFor(server: string, password?: PasswordSource): Promise<{ readonly delayMs: number; readonly directMs: number; readonly busiestMs: number }> {
  const busiestMs = busiestTripMs();
  const directMs = await tripMs(server, 200, password);
  const bare = await startRelay(server, 0);
  try {
    const hopMs = await tripMs(bare.url, 200, password);
    return { delayMs: Math.max(0, Math.round((busiestMs - hopMs) * 100) / 100), directMs, busiestMs };
  } finally {
    bare.stop();
  }
}

/**
 * On a perf twin, in front of its copy's Postgres:
 *   bun scripts/bench/relay.ts --to <host:port> --port 6432 [--delay <ms>]
 * With no `--delay` it measures the copy and adds what the busiest hub's trip takes past it.
 */
if (import.meta.main) {
  const args = process.argv.slice(2);
  const opt = (name: string): string | undefined => (args.includes(`--${name}`) ? args[args.indexOf(`--${name}`) + 1] : undefined);
  const to = opt('to');
  if (!to) throw new Error('give --to <host:port>');
  const server = `postgres://${process.env['VANTAGE_USER'] ?? 'postgres'}@${to}/${process.env['VANTAGE_DATABASE'] ?? 'postgres'}?sslmode=${process.env['DATABASE_AUTH'] === 'azure' ? 'require' : 'disable'}`;
  const password = await databasePassword({ DATABASE_AUTH: process.env['DATABASE_AUTH'] === 'azure' ? 'azure' : 'password' });
  const asked = opt('delay');
  const d = asked === undefined ? await delayFor(server, password) : { delayMs: Number(asked), directMs: await tripMs(server, 200, password), busiestMs: busiestTripMs() };
  const relay = await startRelay(server, d.delayMs, Number(opt('port') ?? '6432'), '0.0.0.0');
  const through = await tripMs(relay.url, 200, password);
  console.log(`relay: ${to} on ${new URL(relay.url).port}; a trivial statement takes ${d.directMs.toFixed(2)} ms straight, ${through.toFixed(2)} ms through the relay with ${d.delayMs} ms added; the busiest hub's takes ${d.busiestMs} ms`);
}
