import { describe, expect, test } from 'bun:test';
import { bare } from '../testing.ts';
import { createHubApp, type Lifecycle } from './app.ts';
import { createLive } from '../live.ts';

describe('draining a web pod', () => {
  test('readiness fails while draining, every answer closes its connection, and closing the live streams ends each one', async () => {
    const { ctx } = await bare();
    const lifecycle: Lifecycle = { draining: false };
    const live = createLive(ctx.db, ctx.log);
    const app = createHubApp(ctx, { live, lifecycle });
    expect((await app.request('/readyz')).status).toBe(200);
    // A shared part being down is reported, not a reason to leave the load balancer.
    const realQuery = ctx.db.query.bind(ctx.db);
    ctx.db.query = (async (text: string, params?: readonly unknown[]) => {
      if (text === 'select 1 as ok') throw new Error('database unreachable');
      return realQuery(text, params);
    }) as typeof ctx.db.query;
    const degraded = await app.request('/readyz');
    expect(degraded.status).toBe(200);
    expect(((await degraded.json()) as { checks: Record<string, string> }).checks['db']).not.toBe('ok');
    ctx.db.query = realQuery;
    const before = await app.request('/healthz');
    expect([before.status, before.headers.get('connection')]).toEqual([200, null]);

    let ended = false;
    await live.subscribe('doc-1', () => undefined, () => (ended = true));
    expect(live.size()).toBe(1);

    lifecycle.draining = true;
    const ready = await app.request('/readyz');
    expect(ready.status).toBe(503);
    expect(((await ready.json()) as { checks: Record<string, string> }).checks['draining']).toBeDefined();
    expect(ready.headers.get('connection')).toBe('close');
    expect((await app.request('/no/such/page')).headers.get('connection')).toBe('close');
    expect(live.closeAll()).toBe(1);
    expect(ended).toBe(true);
  });
});
