import { describe, expect, test } from 'bun:test';
import { createHash } from 'node:crypto';
import { hubFiles } from './runner.ts';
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
      const drop = hubFiles(fetch, `http://127.0.0.1:${hub.port}/files`, 'Bearer t', memoryLogger());
      expect(await drop.put(download.body!, 'video/mp4')).toBe(sha);
      expect(got.length).toBe(1);
      expect(createHash('sha256').update(got[0]!).digest('hex')).toBe(sha);
    } finally {
      tracker.stop(true);
      hub.stop(true);
    }
  });
});
