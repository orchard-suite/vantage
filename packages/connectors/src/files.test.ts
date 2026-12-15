import { expect, test } from 'bun:test';
import { createHash } from 'node:crypto';
import { hubFetch, hubFiles } from './runner.ts';
import { memoryLogger } from './connector.ts';

test("a tracker's file reaches the hub whole and named by its hash, and goes once more with a new token when the first lapsed", async () => {
  const file = new Uint8Array(2 * 1024 ** 2).map((_, i) => (i * 7) & 255);
  const sha = createHash('sha256').update(file).digest('hex');
  const seen: { call: string; sha: string }[] = [];
  const tracker = Bun.serve({ port: 0, fetch: () => new Response(file) });
  const hub = Bun.serve({
    port: 0,
    async fetch(req) {
      const auth = req.headers.get('authorization');
      seen.push({ call: `${req.method} ${auth}`, sha: createHash('sha256').update(new Uint8Array(await req.arrayBuffer())).digest('hex') });
      if (auth !== 'Bearer fresh') return new Response('{"error":"sign in required"}', { status: 401 });
      return new Response(null, { status: req.method === 'HEAD' ? 404 : 204 });
    },
  });
  let grants = 0;
  const signIn = { token: async () => (grants++ ? 'fresh' : 'lapsed'), forget: () => undefined };
  try {
    const download = await fetch(`http://127.0.0.1:${tracker.port}/a.mp4`);
    const drop = hubFiles(hubFetch(fetch, signIn, 'api://hub/.default', memoryLogger()), `http://127.0.0.1:${hub.port}/files`, memoryLogger());
    expect(await drop.put(download.body!, 'video/mp4')).toBe(sha);
    expect(seen.map((s) => s.call)).toEqual(['HEAD Bearer lapsed', 'HEAD Bearer fresh', 'PUT Bearer fresh']);
    expect(seen.at(-1)!.sha).toBe(sha);
  } finally {
    tracker.stop(true);
    hub.stop(true);
  }
});
