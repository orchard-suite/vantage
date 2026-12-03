/**
 * The hub's seams, measured once where the context is built (VAN-3107): the
 * database, the file store, the render pool, and outbound fetch each add
 * their time to the work running now, and the file store and outbound
 * calls are counted by operation and host. Nothing that calls them notes
 * its own time. Each process also samples its own memory and CPU.
 */
import { hostname } from 'node:os';
import type { Db } from '../db/db.ts';
import type { BlobStore } from '../blob/blob.ts';
import type { RenderPool } from '../render/pool.ts';
import { timed, type Part } from './work.ts';
import type { Ledger } from './ledger.ts';
import { processSampler, type ProcessSample } from '@vantage/connectors';

/** The work a part's time is counted under when no request, tool call, or job is running: a timer, a listener, the worker's own loop. */
export const BACKGROUND = 'background';

const outsideOf = (ledger: Ledger, p: Part) => (ms: number) => ledger.note('part', `${BACKGROUND}\t${p}`, { calls: 1, ms });

export function measuredDb(db: Db, ledger: Ledger): Db {
  const outside = outsideOf(ledger, 'db');
  const wrap = (d: Db): Db => ({
    query: <T extends object>(text: string, params?: readonly unknown[]) => timed('db', () => d.query<T>(text, params), outside, (rows) => rows.length),
    exec: (text) => timed('db', () => d.exec(text), outside),
    transaction: (fn) => d.transaction((tx) => fn(wrap(tx))),
    listen: (channel, handler) => d.listen(channel, handler),
    notify: (channel, payload) => d.notify(channel, payload),
    close: () => d.close(),
  });
  return wrap(db);
}

export function measuredBlob(blob: BlobStore, ledger: Ledger): BlobStore {
  const outside = outsideOf(ledger, 'files');
  const op = async <T>(name: string, fn: () => Promise<T>, bytes: (out: T) => number): Promise<T> => {
    const started = performance.now();
    let moved = 0;
    let failed = 0;
    try {
      const out = await timed('files', fn, outside);
      moved = bytes(out);
      return out;
    } catch (err) {
      failed = 1;
      throw err;
    } finally {
      const ms = performance.now() - started;
      ledger.note('files', name, { calls: 1, ms, time: ms, peak: ms, bytes: moved, errors: failed });
    }
  };
  return {
    driver: blob.driver,
    put: (key, data, type) => op('put', () => blob.put(key, data, type), () => data.length),
    putStream: (key, body, type) => op('put', () => blob.putStream(key, body, type), (n) => n),
    get: (key) => op('get', () => blob.get(key), (d) => d?.length ?? 0),
    getStream: (key) => op('get', () => blob.getStream(key), (s) => s?.size ?? 0),
    size: (key) => op('size', () => blob.size(key), () => 0),
    delete: (key) => op('delete', () => blob.delete(key), () => 0),
    list: (prefix) => op('list', () => blob.list(prefix), () => 0),
    ping: () => blob.ping(),
  };
}

export function measuredRender(pool: RenderPool, ledger: Ledger): RenderPool {
  const outside = outsideOf(ledger, 'render');
  return { ...pool, run: (kind, input, opts) => timed('render', () => pool.run(kind, input, opts), outside), stats: () => pool.stats(), close: () => pool.close() };
}

/** A fetch that counts each call by host: its time, failures, and throttled answers (429). */
export function measuredFetch(fetchImpl: typeof fetch, ledger: Ledger): typeof fetch {
  const outside = outsideOf(ledger, 'outbound');
  const call = async (input: string | URL | Request, init?: RequestInit): Promise<Response> => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    let host = 'unknown';
    try {
      host = new URL(url).host;
    } catch {
      // A relative or malformed URL is counted as unknown; fetch says what is wrong with it.
    }
    const started = performance.now();
    try {
      const res = await timed('outbound', () => fetchImpl(input, init), outside);
      const ms = performance.now() - started;
      ledger.note('outbound', host, { calls: 1, ms, time: ms, peak: ms, errors: res.status >= 500 ? 1 : 0, extra: res.status === 429 ? 1 : 0 });
      return res;
    } catch (err) {
      const ms = performance.now() - started;
      ledger.note('outbound', host, { calls: 1, ms, time: ms, peak: ms, errors: 1 });
      throw err;
    }
  };
  return Object.assign(call, { preconnect: (url: string | URL) => fetchImpl.preconnect?.(url) }) as typeof fetch;
}

/** Notes one sample of a process under its role and instance; the connector pool's come with its leases. */
export function noteProcess(ledger: Ledger, role: string, instance: string, s: ProcessSample): void {
  ledger.note('process', `${role}\t${instance}`, { calls: 1, ms: s.cpuMs, rows: s.rss, peak: s.rss });
  if (s.limit) ledger.note('process', `${role}\t${instance}\tlimit`, { peak: s.limit });
}

/** Samples this process once a minute into the ledger; answers the stop. */
export function sampleProcess(ledger: Ledger, role: string, instance = process.env['HOSTNAME'] ?? hostname()): () => void {
  const sample = processSampler();
  const timer = setInterval(() => noteProcess(ledger, role, instance, sample()), 60_000);
  (timer as { unref?: () => void }).unref?.();
  return () => clearInterval(timer);
}
