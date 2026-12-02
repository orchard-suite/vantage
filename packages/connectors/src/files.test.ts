import { describe, expect, test } from 'bun:test';
import { createHash } from 'node:crypto';
import { hubFetch, hubFiles } from './runner.ts';
import { memoryLogger } from './connector.ts';

describe("a run's file drop", () => {
  test("a tracker's file streams from its server through the run's disk to the hub, named by its hash", async () => {
    const file = new Uint8Array(20 * 1024 ** 2).map((_, i) => (i * 7) & 255);
    const sha = createHash('sha256').update(file).digest('hex');
    const got: Uint8Array[] = [];
    const tracker = Bun.serve({ port: 0, fetch: () => new Response(file) });
    const hub = Bun.serve({
      port: 0,
      maxRequestBodySize: 64 * 1024 ** 2,
      async fetch(req) {
        if (req.method === 'HEAD') return new Response(null, { status: 404 });
        got.push(new Uint8Array(await req.arrayBuffer()));
        return new Response(null, { status: 204 });
      },
    });
    try {
      const download = await fetch(`http://127.0.0.1:${tracker.port}/a.mp4`);
      const drop = hubFiles((url, init) => fetch(url, init), `http://127.0.0.1:${hub.port}/files`, memoryLogger());
      expect(await drop.put(download.body!, 'video/mp4')).toBe(sha);
      expect(got.length).toBe(1);
      expect(createHash('sha256').update(got[0]!).digest('hex')).toBe(sha);
    } finally {
      tracker.stop(true);
      hub.stop(true);
    }
  });

  test('a file the hub refuses as signed out goes once more, whole, with a new token', async () => {
    const file = new TextEncoder().encode('attachment bytes');
    const seen: { method: string; auth: string | null; bytes: number }[] = [];
    const hub = Bun.serve({
      port: 0,
      async fetch(req) {
        const bytes = (await req.arrayBuffer()).byteLength;
        seen.push({ method: req.method, auth: req.headers.get('authorization'), bytes });
        if (req.headers.get('authorization') !== 'Bearer fresh') return new Response('{"error":"sign in required"}', { status: 401 });
        return new Response(null, { status: req.method === 'HEAD' ? 404 : 204 });
      },
    });
    let grants = 0;
    const signIn = { token: async () => (grants++ ? 'fresh' : 'lapsed'), forget: () => undefined };
    try {
      const drop = hubFiles(hubFetch(fetch, signIn, 'api://hub/.default', memoryLogger()), `http://127.0.0.1:${hub.port}/files`, memoryLogger());
      await drop.put(new Response(file).body!, 'text/plain');
      expect(seen.map((s) => `${s.method} ${s.auth}`)).toEqual(['HEAD Bearer lapsed', 'HEAD Bearer fresh', 'PUT Bearer fresh']);
      expect(seen.at(-1)!.bytes).toBe(file.length);
    } finally {
      hub.stop(true);
    }
  });
});
