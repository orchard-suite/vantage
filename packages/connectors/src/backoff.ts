/**
 * Waits out a site that says it is busy. A 429 or a 503 is asked again
 * after the wait the site names (`Retry-After`, `X-RateLimit-Reset`, or
 * Atlassian's `Beta-Retry-After`), otherwise after an exponential wait
 * with jitter, a few times at most; then the last answer stands. Every
 * wait ends when the run is stopped, so a run still ends within its
 * timeout.
 *
 * Every run in this process that reads one site shares one gate: while the
 * site has said it is busy, none of them asks it, and only a few ask it at
 * once. So the pool's runs that read one site with one token slow down
 * together instead of each spending the site's limit on its own.
 */
import type { FetchInit, FetchLike, Logger } from './connector.ts';

export interface BackoffTuning {
  /** Requests one site gets at once from this process. */
  readonly inFlight: number;
  /** Times a busy answer is asked again. */
  readonly retries: number;
  /** The first wait when the site names none, in milliseconds; it doubles each time. */
  readonly baseMs: number;
  /** The longest wait the doubling reaches. */
  readonly capMs: number;
  /** The longest wait the site may name. */
  readonly maxWaitMs: number;
}

export const BACKOFF: BackoffTuning = { inFlight: 4, retries: 6, baseMs: 2_000, capMs: 60_000, maxWaitMs: 15 * 60_000 };

const BUSY = new Set([429, 503]);

interface Gate {
  /** No request goes before this time, in epoch milliseconds. */
  until: number;
  active: number;
  readonly waiting: (() => void)[];
}

const gates = new Map<string, Gate>();
const gated = new WeakSet<FetchLike>();

function gateOf(site: string): Gate {
  const key = new URL(site).origin;
  let g = gates.get(key);
  if (!g) gates.set(key, (g = { until: 0, active: 0, waiting: [] }));
  return g;
}

/** Sleeps, or rejects with the signal's reason when the run stops first. */
export function pause(ms: number, signal?: AbortSignal): Promise<void> {
  if (signal?.aborted) return Promise.reject(signal.reason);
  if (ms <= 0) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const stop = (): void => {
      clearTimeout(timer);
      reject(signal!.reason);
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', stop);
      resolve();
    }, ms);
    signal?.addEventListener('abort', stop, { once: true });
  });
}

/** The wait a busy answer names, in milliseconds, or undefined when it names none. */
export function namedWait(res: Response, now = Date.now()): number | undefined {
  const after = res.headers.get('retry-after') ?? undefined;
  if (after !== undefined) {
    const seconds = Number(after);
    if (Number.isFinite(seconds)) return Math.max(0, seconds * 1000);
    const at = Date.parse(after);
    if (!Number.isNaN(at)) return Math.max(0, at - now);
  }
  const reset = Date.parse(res.headers.get('x-ratelimit-reset') ?? '');
  if (!Number.isNaN(reset)) return Math.max(0, reset - now);
  const beta = Number(res.headers.get('beta-retry-after') ?? NaN);
  if (Number.isFinite(beta)) return Math.max(0, beta * 1000);
  return undefined;
}

async function enter(g: Gate, limit: number, signal?: AbortSignal): Promise<void> {
  for (;;) {
    const wait = g.until - Date.now();
    if (wait > 0) await pause(wait, signal);
    if (g.active < limit) break;
    await new Promise<void>((r) => g.waiting.push(r));
    if (signal?.aborted) throw signal.reason;
  }
  g.active++;
}

function leave(g: Gate): void {
  g.active--;
  g.waiting.shift()?.();
}

/** A body that can go again: a stream is read once, so a request that sends one is never asked twice. */
const resendable = (init?: FetchInit): boolean => !(init?.body instanceof ReadableStream);

/**
 * `fetch` through the site's gate, asking again while the site says it is
 * busy. Wrapping a fetch this made answers it unchanged, so a reader may
 * wrap at every entry without asking twice.
 */
export function siteFetch(fetchImpl: FetchLike, site: string, o: { readonly log: Logger; readonly signal?: AbortSignal }, tuning: BackoffTuning = BACKOFF): FetchLike {
  if (gated.has(fetchImpl)) return fetchImpl;
  const g = gateOf(site);
  const wrapped: FetchLike = async (input, init) => {
    const signal = init?.signal ?? o.signal;
    let last = 0;
    for (let attempt = 0; ; attempt++) {
      await enter(g, tuning.inFlight, signal ?? undefined);
      let res: Response;
      try {
        res = await fetchImpl(input, init);
      } finally {
        leave(g);
      }
      if (!BUSY.has(res.status) || attempt >= tuning.retries || !resendable(init)) return res;
      const named = namedWait(res);
      // Jitter spreads the runs that share the gate, so they do not all ask again at the same moment.
      const wait = named !== undefined ? Math.min(named, tuning.maxWaitMs) * (1 + Math.random() * 0.2) : (last = Math.min(tuning.capMs, last ? last * 2 : tuning.baseMs)) * (0.7 + Math.random() * 0.6);
      g.until = Math.max(g.until, Date.now() + wait);
      await res.body?.cancel().catch(() => undefined);
      o.log.warn('site busy, waiting', { site: new URL(site).origin, status: res.status, attempt: attempt + 1, waitMs: Math.round(wait), named: named !== undefined, reason: res.headers.get('ratelimit-reason') ?? undefined });
      await pause(g.until - Date.now(), signal ?? undefined);
    }
  };
  gated.add(wrapped);
  return wrapped;
}
