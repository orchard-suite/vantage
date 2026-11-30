/**
 * A stand-in for the estate's catalog that a bench hub pushes to
 * (VAN-3021): it takes the ingest calls a push makes, answers as the
 * catalog would, and times each push from its run to its commit.
 */
export interface Push {
  /** When the commit arrived, as Date.now(). */
  readonly at: number;
  readonly ms: number;
  readonly entities: number;
}

export interface Catalog {
  readonly url: string;
  pushes(): readonly Push[];
  /** The first push committed after `since`, or undefined when none comes in `timeoutMs`. */
  nextCommit(since: number, timeoutMs: number): Promise<Push | undefined>;
  /** Waits until no push has run for a few seconds, so the next change starts a push of its own. */
  settled(): Promise<void>;
  stop(): Promise<void>;
}

/** How long a catalog stays quiet before a bench calls it settled: past the hub's wait before a push. */
const QUIET_MS = 7_000;

export function startCatalog(): Catalog {
  const pushes: Push[] = [];
  const runs = new Map<string, { started: number; entities: number }>();
  let last = Date.now();
  // A push begins with its offer of the kinds, after the hub has read what it sends.
  let offered = performance.now();
  let seq = 0;
  const server = Bun.serve({
    port: 0,
    async fetch(req) {
      const path = new URL(req.url).pathname;
      last = Date.now();
      const body = req.method === 'GET' ? undefined : ((await req.json().catch(() => ({}))) as Record<string, unknown>);
      const json = (v: unknown): Response => Response.json(v);
      if (path === '/v1/ingest/blueprints') offered = performance.now();
      if (path === '/v1/ingest/runs' && req.method === 'POST') {
        const id = `run-${++seq}`;
        runs.set(id, { started: offered, entities: 0 });
        return json({ id });
      }
      const m = /^\/v1\/ingest\/runs\/([^/]+)\/(entities|commit|fail)$/.exec(path);
      if (m) {
        const run = runs.get(decodeURIComponent(m[1]!));
        if (!run) return new Response('no such run', { status: 404 });
        if (m[2] === 'entities') {
          run.entities += Array.isArray(body?.['entities']) ? body['entities'].length : 0;
          return json({ rejected: [] });
        }
        if (m[2] === 'commit') pushes.push({ at: Date.now(), ms: performance.now() - run.started, entities: run.entities });
        return json({});
      }
      return json({});
    },
  });
  return {
    url: `http://127.0.0.1:${server.port}`,
    pushes: () => pushes,
    async nextCommit(since, timeoutMs) {
      const until = Date.now() + timeoutMs;
      while (Date.now() < until) {
        const p = pushes.find((x) => x.at > since);
        if (p) return p;
        await Bun.sleep(100);
      }
      return undefined;
    },
    async settled() {
      while (Date.now() - last < QUIET_MS) await Bun.sleep(250);
    },
    async stop() {
      await server.stop(true);
    },
  };
}
