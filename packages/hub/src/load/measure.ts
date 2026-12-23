/**
 * The hub's seams, measured once where the context is built (VAN-3107): the
 * database, the file store, the render pool, and outbound fetch each add
 * their time to the work running now, and the file store and outbound
 * calls are counted by operation and host. Each says what it was (the
 * statement, the operation, the kind of drawing, the host), so a piece of
 * work's time reads down to it. Nothing that calls them notes its own
 * time. Each process also samples its own memory and CPU.
 */
import { hostname } from 'node:os';
import type { Db } from '../db/db.ts';
import type { BlobStore } from '../blob/blob.ts';
import type { RenderPool } from '../render/pool.ts';
import { timed } from './work.ts';
import { forgetAll, seen } from './loader.ts';
import type { Ledger } from './ledger.ts';
import type { Load } from './load.ts';
import { processSampler, type ProcessSample } from '@vantage/connectors';

export function measuredDb(db: Db, load: Load): Db {
  const outside = load.unnamed;
  const wrap = (d: Db): Db => ({
    query: <T extends object>(text: string, params?: readonly unknown[]) => (seen(text), timed('db', () => d.query<T>(text, params), outside, (rows) => rows.length, text)),
    exec: (text) => (seen(text), timed('db', () => d.exec(text), outside, undefined, text)),
    // What a transaction wrote is in or gone once it ends; the request's loader reads again either way.
    transaction: (fn) => d.transaction((tx) => fn(wrap(tx))).finally(forgetAll),
    // A listener's handler is a piece of work of its own, named for its channel.
    listen: (channel, handler) => d.listen(channel, (payload) => load.heard(channel, () => handler(payload))),
    notify: (channel, payload) => d.notify(channel, payload),
    close: () => d.close(),
  });
  return wrap(db);
}

/**
 * The database as a gauge reads it (VAN-3107): each read is one pass of
 * the loop `gauges`, so what the hub reads at every export of its metrics
 * is never counted under no name.
 */
export function gaugeDb(db: Db, load: Load): Db {
  return {
    ...db,
    query: <T extends object>(text: string, params?: readonly unknown[]) => load.loop('gauges', () => db.query<T>(text, params)),
    transaction: (fn) => load.loop('gauges', () => db.transaction(fn)),
  };
}

export function measuredBlob(blob: BlobStore, load: Load): BlobStore {
  const op = async <T>(operation: string, fn: () => Promise<T>, bytes: (out: T) => number): Promise<T> => {
    const started = performance.now();
    let moved = 0;
    let failed = false;
    try {
      const out = await timed('files', fn, load.unnamed, undefined, operation);
      moved = bytes(out);
      return out;
    } catch (err) {
      failed = true;
      throw err;
    } finally {
      load.file({ operation, ms: performance.now() - started, bytes: moved, failed });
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

export function measuredRender(pool: RenderPool, load: Load): RenderPool {
  return { ...pool, run: (kind, input, opts) => timed('render', () => pool.run(kind, input, opts), load.unnamed, undefined, kind), stats: () => pool.stats(), close: () => pool.close() };
}

/** A fetch that counts each call by host: its time, failures, and throttled answers (429). */
export function measuredFetch(fetchImpl: typeof fetch, load: Load): typeof fetch {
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
      const res = await timed('outbound', () => fetchImpl(input, init), load.unnamed, undefined, host);
      load.outbound({ host, ms: performance.now() - started, status: res.status });
      return res;
    } catch (err) {
      load.outbound({ host, ms: performance.now() - started });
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
