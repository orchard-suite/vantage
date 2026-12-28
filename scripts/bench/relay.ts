/**
 * A relay that holds every byte for a set time each way. The browser run
 * puts one between its browser and the hub, for the wire people reach a
 * hub over (browser.ts). The other stands in front of the bench's
 * Postgres, so a trip to the database here takes what it takes on the
 * busiest hub (VAN-3123 point 6): Postgres in Docker on the same machine
 * answers a trivial statement many times faster than a database across a
 * network, and a page that makes many trips is fast here and slow there.
 * Only the hub's connections go through that one; filling and resetting
 * the bench's database go straight. The bench runs that one as a process
 * of its own (`startRelayProcess`), so the bench's own work never holds up
 * a trip.
 */
import { readFileSync } from 'node:fs';
import type { Socket, TCPSocketListener } from 'bun';
import { connectPostgres } from '../../packages/hub/src/db/postgres.ts';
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
  /** Its process, when it runs as one of its own. */
  readonly pid?: number;
  stop(): void;
}

/** Relays `server` (a postgres:// or http:// URL that names its port) on a free local port, adding `delayMs` to every round trip, half each way. */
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

/**
 * The relay as a process of its own, on a free local port: a bench that
 * reads streams or plays a host keeps its event loop busy, and a relay on
 * that loop would hold every trip of the hub's until the bench's work let
 * it go.
 */
export async function startRelayProcess(server: string, delayMs: number): Promise<Relay> {
  const probe = Bun.listen({ hostname: '127.0.0.1', port: 0, socket: { data() {} } });
  const port = probe.port;
  probe.stop(true);
  const child = Bun.spawn([process.execPath, import.meta.path, server, String(delayMs), String(port)], { stdout: 'pipe', stderr: 'inherit' });
  // It says one line once it relays.
  const said = await child.stdout.getReader().read();
  if (said.done) throw new Error(`the relay did not start; it exited with ${await child.exited}`);
  const url = Object.assign(new URL(server), { hostname: '127.0.0.1', port: String(port) }).toString();
  return { url, delayMs, pid: child.pid, stop: () => child.kill('SIGTERM') };
}

/** The median time of a trivial statement on `server`, sent one at a time on one connection, in ms. */
export async function tripMs(server: string, n = 200): Promise<number> {
  const db = connectPostgres(server, silentLogger, { max: 1 });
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
export async function delayFor(server: string): Promise<{ readonly delayMs: number; readonly directMs: number; readonly busiestMs: number }> {
  const busiestMs = busiestTripMs();
  const directMs = await tripMs(server);
  const bare = await startRelay(server, 0);
  try {
    const hopMs = await tripMs(bare.url);
    return { delayMs: Math.max(0, Math.round((busiestMs - hopMs) * 100) / 100), directMs, busiestMs };
  } finally {
    bare.stop();
  }
}

// Run by `startRelayProcess`: bun relay.ts <server> <delay ms> <port>
if (import.meta.main) {
  const [server, delay, port] = process.argv.slice(2);
  await startRelay(server!, Number(delay), Number(port));
  console.log('relaying');
}
