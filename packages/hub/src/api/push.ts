/**
 * What a connector's own client may do: list the connectors it is
 * registered for, read one's settings, and push a batch (the push shape) or
 * a Backstage catalog document to it. The client signs in with an app-only
 * access token from the issuer; the hub matches its client id to the
 * connector's. A render thread checks the batch (and converts a Backstage
 * document); the web stores it and queues an ingest job, and the worker
 * merges it, records the run, and queues the overlays of the connector's
 * workspace. Rate limited per client and per address. A connector may also
 * keep bytes of its own between runs (its sources' tags and the answers they
 * named); the hub stores them as given, one blob per connector, and never
 * reads them.
 */
import { createHash } from 'node:crypto';
import { Hono, type Context } from 'hono';
import { z } from 'zod';
import type { AppContext } from '../context.ts';
import type { HubEnv } from '../web/env.ts';
import type { OpenApiRegistry } from './openapi.ts';
import { body } from './common.ts';
import { badRequest, forbidden, notFound, unauthorized, HttpError } from '../http.ts';
import { createRateLimiter } from '../ratelimit.ts';
import { addressKey } from '../guard/address.ts';
import { connectorBlocked, connectorsForClient, sourceById, type SourceRow } from '../sources/repo.ts';
import { recordFailedRun } from '../sources/ingest.ts';
import { enqueue, jobById } from '../worker/jobs.ts';
import { pushKey } from '../worker/ingest-run.ts';
import { randomId } from '../crypto.ts';
import { servedConfig } from '../scopes/catalog.ts';
import { capped, through, TooLarge } from '../blob/blob.ts';
import { FILE_MAX } from '../tracking/write.ts';
import { hubPolicy } from '../hub-settings.ts';

export const PUSH_LIMIT = { requests: 60, windowMs: 60_000 };
export const PUSH_MAX_BYTES = 20_000_000;
export const KEPT_MAX_BYTES = 20_000_000;

/** Where a connector's kept bytes live: one blob per connector, replaced on each store. */
export const keptKey = (orgId: string, sourceId: string): string => `kept/${orgId}/${sourceId}.bin`;

/** Where a file a connector run sent lives, by its SHA-256 (VAN-3076), until the hub keeps it on an item. */
export const connectorFileKey = (orgId: string, sourceId: string, sha: string): string => `connector-files/${orgId}/${sourceId}/${sha}`;


/** What a connector's client sees of its connector: enough to run it, nothing about its workspace's people or diagrams. */
async function settingsJson(ctx: AppContext, s: SourceRow, blocked: string | undefined): Promise<Record<string, unknown>> {
  return { id: s.id, name: s.name, slug: s.slug, connector: s.connector, config: await servedConfig(ctx, s), enabled: s.enabled, approval: s.approval, blocked: blocked ?? null };
}

export function pushRoutes(ctx: AppContext, reg: OpenApiRegistry): Hono<HubEnv> {
  const app = new Hono<HubEnv>();
  const limiter = createRateLimiter(PUSH_LIMIT.requests, PUSH_LIMIT.windowMs);
  const required = async (s: SourceRow): Promise<boolean> => (await hubPolicy(ctx, s.org_id)).CONNECTOR_APPROVAL;

  /** The connector at :connector, which the calling client is registered for. */
  const mine = async (c: Context<HubEnv>): Promise<{ clientId: string; source: SourceRow }> => {
    const p = c.get('principal');
    if (!p) throw unauthorized();
    if (!p.connector || p.connector.pool) throw forbidden("a connector's own client token is required");
    const source = await sourceById(ctx.db, c.req.param('connector') ?? '');
    if (!source || source.client_id.toLowerCase() !== p.connector.clientId.toLowerCase()) {
      ctx.log.warn('connector.forbidden', { ref: c.req.param('connector'), clientId: p.connector.clientId });
      throw notFound('connector');
    }
    return { clientId: p.connector.clientId, source };
  };

  reg.add({ method: 'get', path: '/connector/me', summary: "The connectors the calling client is registered for, each with its settings and whether it may push", tag: 'push', auth: 'source' });
  app.get('/connector/me', async (c) => {
    const p = c.get('principal');
    if (!p) throw unauthorized();
    if (!p.connector || p.connector.pool) throw forbidden("a connector's own client token is required");
    const rows = await connectorsForClient(ctx.db, p.connector.clientId);
    return c.json({ clientId: p.connector.clientId, connectors: await Promise.all(rows.map(async (s) => settingsJson(ctx, s, connectorBlocked(s, await required(s))))) });
  });

  reg.add({ method: 'get', path: '/connector/:connector', summary: "One connector's settings, for its own client", tag: 'push', params: ['connector'], auth: 'source' });
  app.get('/connector/:connector', async (c) => {
    const { source } = await mine(c);
    return c.json(await settingsJson(ctx, source, connectorBlocked(source, await required(source))));
  });

  reg.add({ method: 'post', path: '/connector/:connector/batches', summary: 'Push a batch (the push shape, source and observed optional) or a Backstage catalog document; checked, then merged, stored, audited, and bound documents re-rendered by the worker', tag: 'push', params: ['connector'], body: { entities: 'array', relations: 'array', partial: 'true when this is one slice', observed: 'ISO time, default now' }, auth: 'source', responses: { '202': 'checked and queued; the worker merges it, and the connector runs list its counts', '400': 'invalid body', '403': 'not approved, stopped, or paused', '404': 'no such connector for this client', '413': 'body too large', '429': 'rate limited' } });
  app.post('/connector/:connector/batches', async (c) => {
    const { clientId, source } = await mine(c);
    const blocked = connectorBlocked(source, await required(source));
    if (blocked) {
      ctx.log.info('push.blocked', { connectorId: source.id, reason: blocked });
      throw forbidden(blocked);
    }
    const address = c.get('address');
    if (!limiter.allow(`client:${clientId}:${source.id}`) || !limiter.allow(`addr:${addressKey(address)}`)) {
      ctx.log.warn('push.ratelimited', { connectorId: source.id, clientId, address });
      throw new HttpError(429, 'push rate limit exceeded');
    }
    const length = Number(c.req.header('content-length') ?? '0');
    if (length > PUSH_MAX_BYTES) throw new HttpError(413, `body exceeds ${PUSH_MAX_BYTES} bytes`);
    const startedAt = new Date();
    const by = `connector-client:${clientId}`;
    const checked = await ctx.render.run('push', { text: await c.req.text(), slug: source.slug, receivedAt: startedAt.toISOString(), who: by });
    if (!checked.ok) throw badRequest(checked.error, checked.issues.length ? { issues: checked.issues } : undefined);
    const { shape, warnings } = checked;
    // The merge runs in the worker; the web only stores the checked batch until then.
    const key = pushKey(source.org_id, source.id, randomId());
    await ctx.blob.put(key, new TextEncoder().encode(checked.stored), 'application/json');
    // The run's read time rides with the job, so a copy can tell one run's pushes from another's (VAN-3078).
    const jobId = await enqueue(ctx.db, { orgId: source.org_id, kind: 'ingest', payload: { sourceId: source.id, key, observed: checked.observed } });
    ctx.log.info('push.accepted', { connectorId: source.id, shape, entities: checked.entities, relations: checked.relations, partial: checked.partial, bytes: length, jobId });
    return c.json({ queued: true, job: jobId, shape, warnings }, 202);
  });

  reg.add({ method: 'get', path: '/connector/:connector/kept', summary: 'What the connector kept from its last run, as the bytes it stored', tag: 'push', params: ['connector'], auth: 'source', responses: { '200': 'the kept bytes', '204': 'nothing kept', '404': 'no such connector for this client' } });
  app.get('/connector/:connector/kept', async (c) => {
    const { source } = await mine(c);
    const bytes = await ctx.blob.get(keptKey(source.org_id, source.id));
    if (!bytes) return c.body(null, 204);
    return c.body(new Uint8Array(bytes), 200, { 'content-type': 'application/octet-stream', 'cache-control': 'no-store' });
  });

  reg.add({ method: 'put', path: '/connector/:connector/kept', summary: 'Replace what the connector keeps for its next run; the hub stores the bytes as given', tag: 'push', params: ['connector'], auth: 'source', responses: { '204': 'stored', '404': 'no such connector for this client', '413': 'body too large', '429': 'rate limited' } });
  app.put('/connector/:connector/kept', async (c) => {
    const { clientId, source } = await mine(c);
    if (!limiter.allow(`client:${clientId}:${source.id}`)) {
      ctx.log.warn('kept.ratelimited', { connectorId: source.id, clientId });
      throw new HttpError(429, 'rate limit exceeded');
    }
    if (Number(c.req.header('content-length') ?? '0') > KEPT_MAX_BYTES) throw new HttpError(413, `body exceeds ${KEPT_MAX_BYTES} bytes`);
    const bytes = new Uint8Array(await c.req.arrayBuffer());
    if (bytes.length > KEPT_MAX_BYTES) throw new HttpError(413, `body exceeds ${KEPT_MAX_BYTES} bytes`);
    await ctx.blob.put(keptKey(source.org_id, source.id), bytes, 'application/octet-stream');
    ctx.log.info('kept.stored', { connectorId: source.id, bytes: bytes.length });
    return c.body(null, 204);
  });

  reg.add({ method: 'get', path: '/connector/:connector/files/:sha', summary: 'Whether the hub already holds a file this connector sent, by its SHA-256; a run asks before it sends one (HEAD answers the same)', tag: 'push', params: ['connector', 'sha'], auth: 'source', responses: { '204': 'held', '404': 'not held' } });
  app.get('/connector/:connector/files/:sha', async (c) => {
    const { source } = await mine(c);
    const sha = c.req.param('sha');
    if (!/^[0-9a-f]{64}$/.test(sha)) throw badRequest('a file is named by its SHA-256 in lower-case hex');
    const key = connectorFileKey(source.org_id, source.id, sha);
    if ((await ctx.blob.size(key)) !== undefined) return c.body(null, 204);
    c.set('absent', true);
    return c.body(null, 404);
  });

  reg.add({ method: 'put', path: '/connector/:connector/files/:sha', summary: "Send a file's bytes ahead of the batch that names it by its SHA-256 (VAN-3076), such as a mirrored ticket's attachment; the hub checks the hash", tag: 'push', params: ['connector', 'sha'], auth: 'source', responses: { '204': 'stored', '400': 'the bytes do not hash to the name', '413': 'body too large' } });
  app.put('/connector/:connector/files/:sha', async (c) => {
    const { source } = await mine(c);
    const sha = c.req.param('sha');
    if (!/^[0-9a-f]{64}$/.test(sha)) throw badRequest('a file is named by its SHA-256 in lower-case hex');
    // The largest file a run may send is the largest an item keeps; it streams to the store, hashed on the way.
    if (Number(c.req.header('content-length') ?? '0') > FILE_MAX) throw new HttpError(413, `a file is at most ${FILE_MAX} bytes`);
    const key = connectorFileKey(source.org_id, source.id, sha);
    const hash = createHash('sha256');
    const hashed = through(c.req.raw.body ?? new Blob([]).stream(), (chunk) => hash.update(chunk));
    const size = await ctx.blob.putStream(key, capped(hashed, FILE_MAX), c.req.header('content-type') ?? 'application/octet-stream').catch((err: unknown) => {
      throw err instanceof TooLarge ? new HttpError(413, `a file is at most ${FILE_MAX} bytes`) : err;
    });
    if (hash.digest('hex') !== sha) {
      await ctx.blob.delete(key);
      throw badRequest('the bytes do not hash to the SHA-256 the path names');
    }
    ctx.log.info('connector.file.stored', { connectorId: source.id, sha, bytes: size });
    return c.body(null, 204);
  });

  reg.add({ method: 'post', path: '/connector/:connector/failures', summary: 'Record a run that failed before it could push, so the space sees why', tag: 'push', params: ['connector'], body: { error: 'what went wrong', job: "optional: the pool's run this was" }, auth: 'source', responses: { '201': 'recorded' } });
  app.post('/connector/:connector/failures', async (c) => {
    const { clientId, source } = await mine(c);
    const input = await body(c, z.object({ error: z.string().min(1).max(4000), job: z.string().min(1).max(100).optional() }).strict());
    // A pool's run of this connector is named, so the pool's word on how it ended finds the failure already recorded.
    const job = input.job ? await jobById(ctx.db, input.job) : undefined;
    const jobId = job && job.kind === 'connector-run' && job.payload['sourceId'] === source.id ? job.id : null;
    const runId = await recordFailedRun(ctx, { source, trigger: 'push', startedAt: new Date(), jobId, who: `connector-client:${clientId}` }, input.error);
    return c.json({ runId }, 201);
  });

  return app;
}
