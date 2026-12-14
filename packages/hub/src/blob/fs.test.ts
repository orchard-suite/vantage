import { describe, expect, spyOn, test } from 'bun:test';
import * as fsp from 'node:fs/promises';
import { mkdtemp, readdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fsBlobStore } from './fs.ts';
import { capped } from './blob.ts';
import { silentLogger } from '../log.ts';

describe('fs blob store', () => {
  test('a reader during a rewrite sees the old file or the new one, never part of one', async () => {
    const root = await mkdtemp(join(tmpdir(), 'vantage-blob-'));
    const store = fsBlobStore(root, silentLogger);
    const size = 4_000_000;
    const fill = (c: number): Uint8Array => new Uint8Array(size).fill(c);
    await store.put('doc/bundle.json', fill(65), 'application/json');
    let torn = 0;
    let reads = 0;
    let writing = true;
    const writer = (async () => {
      for (let i = 0; i < 20; i++) await store.put('doc/bundle.json', fill(i % 2 ? 65 : 66), 'application/json');
      writing = false;
    })();
    const reader = (async () => {
      while (writing) {
        const got = await store.get('doc/bundle.json');
        reads++;
        if (!got || got.byteLength !== size || got[size - 1] !== got[0]) torn++;
      }
    })();
    await Promise.all([writer, reader]);
    expect(reads).toBeGreaterThan(0);
    expect(torn).toBe(0);
    expect((await readdir(join(root, 'doc'))).filter((f) => f.endsWith('.tmp'))).toEqual([]);
    expect(await store.list('doc/')).toEqual(['doc/bundle.json']);
  });

  test("a live server's request body initiatives into the store, through a cap, and back whole", async () => {
    const root = await mkdtemp(join(tmpdir(), 'vantage-blob-'));
    const store = fsBlobStore(root, silentLogger);
    const server = Bun.serve({ port: 0, maxRequestBodySize: 64 * 1024 ** 2, fetch: async (req) => new Response(String(await store.putStream('items/o/i/f', capped(req.body!, 32 * 1024 ** 2), 'video/mp4'))) });
    try {
      const sent = new Uint8Array(30 * 1024 ** 2).map((_, i) => i & 255);
      const answer = await fetch(`http://127.0.0.1:${server.port}/`, { method: 'POST', body: sent, signal: AbortSignal.timeout(20_000) });
      expect(await answer.text()).toBe(String(sent.length));
      expect(await store.size('items/o/i/f')).toBe(sent.length);
      const back = await store.getStream('items/o/i/f');
      expect(new Uint8Array(await new Response(back!.body).arrayBuffer())).toEqual(sent);
    } finally {
      server.stop(true);
    }
  });

  test('a list reads only under the directory its prefix names, never the rest of the store', async () => {
    const root = await mkdtemp(join(tmpdir(), 'vantage-blob-'));
    const store = fsBlobStore(root, silentLogger);
    for (let i = 0; i < 40; i++) await store.put(`renders/r${i}/pic.png`, new Uint8Array([i]), 'image/png');
    await store.put('connector-files/o/s/aa', new Uint8Array([1]), 'application/octet-stream');
    await store.put('connector-files/o/s/ab', new Uint8Array([2]), 'application/octet-stream');
    await store.put('connector-files/o/t/aa', new Uint8Array([3]), 'application/octet-stream');
    const reads = spyOn(fsp, 'readdir');
    try {
      expect((await store.list('connector-files/o/s/a')).sort()).toEqual(['connector-files/o/s/aa', 'connector-files/o/s/ab']);
      const dirs = reads.mock.calls.map((c) => String(c[0]));
      expect(dirs).toEqual([join(root, 'connector-files/o/s')]);
      expect((await store.list('connector-files/')).sort()).toEqual(['connector-files/o/s/aa', 'connector-files/o/s/ab', 'connector-files/o/t/aa']);
      expect(reads.mock.calls.map((c) => String(c[0])).some((d) => d.includes('renders'))).toBe(false);
      expect(await store.list('nothing/here/')).toEqual([]);
    } finally {
      reads.mockRestore();
    }
  });
});
