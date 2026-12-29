/**
 * The carrier: the contract's frames between a hub and a host that cannot
 * be reached from outside, such as a person's own machine. The machine
 * calls out, never the hub in: the hub's commands come down one web
 * request that stays open, as an event stream, and what the host says goes
 * up as lines in requests of their own. The carrier adds nothing to the
 * contract and reads only the host's hello. A line that drops is opened
 * again, and what the host said meanwhile waits and goes up in order.
 */
import type { Wire } from './wire.ts';

/** The hub will not hold this machine's line: it is not named as a host, hosts are off, or the sign-in is not good. */
export class LineRefused extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

/** A machine's line to its hub, both ways. */
export interface Line {
  /** Sends the hub what the host said, in order. No lines is a beat: the machine is awake. */
  up(lines: readonly string[]): Promise<void>;
  /** The hub's commands as they come, each one frame, until the line drops. */
  down(signal: AbortSignal): AsyncIterable<string>;
}

export interface CarrierOptions {
  /** Starts the host's process. */
  readonly start: () => Wire;
  readonly line: Line;
  /** Ends the carrier: the host's process is closed, and what it said is sent. */
  readonly signal: AbortSignal;
  readonly log?: (line: string) => void;
  /** Runs before a line that dropped opens again: the hub may be a newer one, which needs a newer host. `signal` ends when the host does. */
  readonly reopening?: (signal: AbortSignal) => Promise<void>;
  /** How long the line may be quiet before a beat goes up. */
  readonly beatMs?: number;
  /** How long to wait before a request that failed is made again. */
  readonly retryMs?: number;
}

/** How one process of the host ended: it ended itself or was told to, or the hub refused its line. */
export type Carried = 'ended' | 'refused';

const BEAT_MS = 15_000;
const RETRY_MS = 2_000;
/** The most one request carries up. */
const BATCH_LINES = 500;
const BATCH_CHARS = 1_000_000;

const pause = (ms: number, signal?: AbortSignal): Promise<void> =>
  new Promise((resolve) => {
    if (signal?.aborted) return resolve();
    const done = (): void => {
      clearTimeout(timer);
      signal?.removeEventListener('abort', done);
      resolve();
    };
    const timer = setTimeout(done, ms);
    signal?.addEventListener('abort', done, { once: true });
  });

/**
 * Carries one process of the host from its start to its end. The host's
 * hello reaches the hub before the hub's commands are let through: a
 * command the hub held for the process before this one is never handed to
 * this one.
 */
export async function carry(o: CarrierOptions): Promise<Carried> {
  const log = o.log ?? (() => undefined);
  const beatMs = o.beatMs ?? BEAT_MS;
  const retryMs = o.retryMs ?? RETRY_MS;
  const wire = o.start();
  const said: string[] = [];
  let over = false;
  let woke: (() => void) | undefined;
  const wake = (): void => {
    woke?.();
    woke = undefined;
  };
  // The carrier's own end: the host's process ended, the hub refused the line, or the caller stopped it.
  const ending = new AbortController();
  const stop = (): void => ending.abort();
  o.signal.addEventListener('abort', stop, { once: true });
  if (o.signal.aborted) stop();

  const reading = (async () => {
    for await (const line of wire.lines) {
      said.push(line);
      wake();
    }
    over = true;
    wake();
  })();

  let greeted = false;
  let refused = false;
  const down = (async () => {
    while (!ending.signal.aborted) {
      // The hello goes first: until the hub took it, no command comes down.
      if (!greeted) {
        await pause(5, ending.signal);
        continue;
      }
      try {
        for await (const frame of o.line.down(ending.signal)) wire.send(frame);
      } catch (err) {
        if (err instanceof LineRefused) {
          refused = true;
          log(`host: the hub refused this machine's line: ${err.message}`);
          stop();
          wake();
          return;
        }
        if (!ending.signal.aborted) log(`host: the line from the hub dropped: ${(err as Error).message}`);
      }
      await pause(retryMs, ending.signal);
      if (o.reopening && !ending.signal.aborted) await o.reopening(ending.signal);
    }
  })();

  // What the host said goes up in order, a batch at a time; a batch the hub did not take goes again.
  while (!refused) {
    if (said.length === 0 && !over && !ending.signal.aborted) {
      await Promise.race([pause(beatMs, ending.signal), new Promise<void>((resolve) => (woke = resolve))]);
    }
    let count = 0;
    for (let chars = 0; count < said.length && count < BATCH_LINES && (count === 0 || chars + said[count]!.length <= BATCH_CHARS); count++) chars += said[count]!.length;
    try {
      await o.line.up(said.slice(0, count));
      said.splice(0, count);
      // The host's first line is its hello: once it went up, the hub's commands are this process's.
      if (count > 0) greeted = true;
    } catch (err) {
      if (err instanceof LineRefused) {
        refused = true;
        log(`host: the hub refused this machine's line: ${err.message}`);
        break;
      }
      log(`host: the hub did not take what the host said; sending it again: ${(err as Error).message}`);
      if (ending.signal.aborted) break;
      await pause(retryMs, ending.signal);
      continue;
    }
    if (said.length === 0 && (over || ending.signal.aborted)) break;
  }
  stop();
  o.signal.removeEventListener('abort', stop);
  await wire.close();
  await Promise.all([reading, down]);
  return refused ? 'refused' : 'ended';
}

export type Fetch = (input: string, init?: RequestInit) => Promise<Response>;

/** The statuses that say the hub will not hold the line, as against one that may pass. */
const REFUSALS = new Set([400, 401, 403, 404, 409]);

async function refusal(res: Response): Promise<Error> {
  const detail = (await res.json().catch(() => ({}))) as { error?: string; message?: string };
  const says = detail.message ?? detail.error ?? `the hub answered ${res.status}`;
  return REFUSALS.has(res.status) ? new LineRefused(res.status, says) : new Error(`${res.status}: ${says}`);
}

/** Reads an event stream's `data:` lines, one frame each, until it ends. */
export async function* eventData(body: ReadableStream<Uint8Array>): AsyncIterable<string> {
  const reader = body.getReader();
  const dec = new TextDecoder();
  let rest = '';
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) return;
      rest += dec.decode(value, { stream: true });
      for (let at = rest.indexOf('\n'); at >= 0; at = rest.indexOf('\n')) {
        const line = rest.slice(0, at);
        rest = rest.slice(at + 1);
        if (line.startsWith('data: ')) yield line.slice(6);
      }
    }
  } finally {
    await reader.cancel().catch(() => undefined);
  }
}

/** A machine's line to a Vantage hub, over the hub's own API as the machine's person; with no machine, the shared host's line, as the hub's own runtime. */
export function hubLine(o: { readonly url: string; readonly token: string; readonly machine?: string; readonly fetch?: Fetch }): Line {
  const call = o.fetch ?? ((input, init) => fetch(input, init));
  const at = `${o.url.replace(/\/+$/, '')}/api/v1/${o.machine === undefined ? 'shared-host' : `hosts/${encodeURIComponent(o.machine)}`}/frames`;
  const auth = { authorization: `Bearer ${o.token}` };
  return {
    async up(lines) {
      const res = await call(at, { method: 'POST', headers: { ...auth, 'content-type': 'application/json' }, body: JSON.stringify({ lines }) });
      if (!res.ok) throw await refusal(res);
      await res.body?.cancel().catch(() => undefined);
    },
    async *down(signal) {
      const res = await call(at, { headers: { ...auth, accept: 'text/event-stream' }, signal });
      if (!res.ok || !res.body) throw await refusal(res);
      yield* eventData(res.body);
    },
  };
}
