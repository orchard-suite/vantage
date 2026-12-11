/**
 * The load ledger end to end (VAN-3107): requests, agent tools, item writes,
 * and jobs are counted; budgets warn and refuse, never a person; the census
 * counts what the hub holds; the Health room and the `load` text read it.
 */
import { beforeAll, describe, expect, spyOn, test } from 'bun:test';
import { pageModel, testApp, type TestApp } from '../testing.ts';
import { agent } from '../mcp/testing.ts';
import { createWorker } from '../worker/loop.ts';
import { loadView } from './view.ts';
import { loadSignals } from './signals.ts';
import { within } from './work.ts';
import { put } from '../tracking/write.ts';
import type { Principal } from '../auth/principal.ts';

const WORK = `title: Shop work
kind: { prefix: SW, name: Shop work, base: work-item }
views: []
`;

describe('the load ledger', () => {
  let t: TestApp;
  let admin: { headers: Record<string, string>; principal: Principal };
  let ada: { headers: Record<string, string>; principal: Principal };
  beforeAll(async () => {
    t = await testApp();
    admin = await t.bearer('root', { admin: true });
    ada = await t.bearer('ada');
    const a = await agent(t, ada.headers);
    await a.call('vantage_tool', { tool: 'vantage_workspaces', arguments: { action: 'create', name: 'Shop' } });
    await a.call('vantage_write', { writes: [{ address: 'shop/work', text: WORK }] });
  });

  test('a request, an agent tool, an item write, and a job are counted with their time split by part', async () => {
    expect((await t.json('/api/v1/workspaces', { headers: ada.headers })).status).toBe(200);
    await put(t.ctx, ada.principal, { kind: 'SW', title: 'Rebuild the cart' }, undefined);
    await createWorker(t.ctx).drain();
    const v = await loadView(t.ctx, ada.principal.orgId, 24);
    const route = v.routes.find((r) => r.name === 'GET /api/v1/workspaces');
    expect(route?.calls).toBeGreaterThanOrEqual(1);
    expect(route?.p50).not.toBeNull();
    expect(route?.bytes).toBeGreaterThan(0);
    expect(v.tools.some((x) => x.name === 'vantage_write' && x.calls >= 1)).toBe(true);
    expect(v.callers.some((c) => c.id === `person:${ada.principal.userId}`)).toBe(true);
    expect(v.areas.people).toBeGreaterThan(0);
    expect(v.areas.agents).toBeGreaterThan(0);
    const split = v.split.find((s) => s.work === 'GET /api/v1/workspaces');
    expect(split?.parts.db).toBeGreaterThan(0);
    expect(split?.statements).toBeGreaterThan(0);
    expect(v.jobs.length).toBeGreaterThan(0);
  });

  test('a request that ends in the millisecond it began still counts its time', async () => {
    const took: number[] = [];
    const end = t.ctx.load.endRequest.bind(t.ctx.load);
    const ends = spyOn(t.ctx.load, 'endRequest').mockImplementation((work, r) => (took.push(r.ms), end(work, r)));
    const now = Date.now();
    const still = spyOn(Date, 'now').mockReturnValue(now);
    try {
      expect((await t.json('/api/v1/workspaces', { headers: ada.headers })).status).toBe(200);
    } finally {
      still.mockRestore();
      ends.mockRestore();
    }
    expect(took.length).toBe(1);
    expect(took[0]).toBeGreaterThan(0);
  });

  test('a long poll counts its calls, never its wait as a slow answer or as hub time', async () => {
    const fresh = await testApp();
    const org = (await fresh.bearer('root', { admin: true })).principal.orgId;
    const work = fresh.ctx.load.request();
    fresh.ctx.load.ask(work, 'pool:pool-app', org);
    fresh.ctx.load.endRequest(work, { method: 'POST', route: '/api/v1/connector-pool/lease', path: '/api/v1/connector-pool/lease', status: 204, ms: 20_000, bytes: 0 });
    const v = await loadView(fresh.ctx, org, 24);
    const lease = v.routes.find((r) => r.name === 'POST /api/v1/connector-pool/lease');
    expect(lease?.calls).toBe(1);
    expect(lease?.ms).toBe(0);
    expect(v.peak?.top.some((x) => x.name.includes('connector-pool/lease')) ?? false).toBe(false);
    expect(loadSignals(v).some((s) => s.subject.includes('connector-pool/lease'))).toBe(false);
  });

  test('time under half a millisecond an hour still shows in its area and its part', async () => {
    const fresh = await testApp();
    const org = (await fresh.bearer('root', { admin: true })).principal.orgId;
    fresh.ctx.load.ledger.note('area', 'people', { calls: 1, ms: 0.3 });
    fresh.ctx.load.ledger.note('part', 'GET /api/v1/workspaces\tdb', { calls: 1, ms: 0.3 });
    const v = await loadView(fresh.ctx, org, 24);
    expect(v.areas.people).toBeGreaterThan(0);
    expect(v.split.find((s) => s.work === 'GET /api/v1/workspaces')?.parts.db).toBeGreaterThan(0);
  });

  test('a connector client past its limit is refused until the hour turns; a person never is', async () => {
    const saved = await t.json('/api/v1/admin/load/budgets', { method: 'PUT', headers: admin.headers, body: JSON.stringify({ calls: { 'client:shop-app': { warn: 1, limit: 2 }, '*': { limit: 1 } } }) });
    expect(saved.status).toBe(200);
    const app = await t.connector('shop-app');
    const statuses: number[] = [];
    for (let i = 0; i < 3; i++) statuses.push((await t.app.request('/api/v1/workspaces', { headers: app })).status);
    expect(statuses.slice(0, 2).every((s) => s !== 429)).toBe(true);
    const refused = await t.app.request('/api/v1/workspaces', { headers: app });
    expect(refused.status).toBe(429);
    expect(Number(refused.headers.get('retry-after'))).toBeGreaterThan(0);
    expect(((await refused.json()) as { details?: { say?: string } }).details?.say ?? '').toContain('budget');
    for (let i = 0; i < 3; i++) expect((await t.json('/api/v1/workspaces', { headers: ada.headers })).status).toBe(200);

    const v = await loadView(t.ctx, admin.principal.orgId, 24);
    const signal = loadSignals(v).find((s) => s.budget?.name === 'client:shop-app');
    expect(signal?.level).toBe('limit');
    expect(v.callers.find((c) => c.id === 'client:shop-app')?.refused).toBeGreaterThanOrEqual(1);
    await t.json('/api/v1/admin/load/budgets', { method: 'PUT', headers: admin.headers, body: JSON.stringify({}) });
  });

  test('a source past its changes, and a workspace at its items, are refused', async () => {
    const org = admin.principal.orgId;
    await t.ctx.load.budgets.save(org, { changes: { 'token:feeder': { limit: 1 } }, items: { shop: { limit: 2 } } });
    await t.ctx.load.budgets.settle(org);
    const fed = t.ctx.load.request();
    t.ctx.load.ask(fed, 'token:feeder', org);
    await within(fed, () => put(t.ctx, ada.principal, { kind: 'SW', title: 'Price list' }, undefined));
    await t.ctx.load.budgets.settle(org);
    const again = t.ctx.load.request();
    t.ctx.load.ask(again, 'token:feeder', org);
    await expect(within(again, () => put(t.ctx, ada.principal, { kind: 'SW', title: 'Fix checkout' }, undefined))).rejects.toThrow(/item events this hour/);

    const person = t.ctx.load.request();
    t.ctx.load.ask(person, `person:${ada.principal.userId}`, org);
    await expect(within(person, () => put(t.ctx, ada.principal, { kind: 'SW', title: 'Fix checkout' }, undefined))).rejects.toThrow(/holds 2 items/);
    await t.ctx.load.budgets.save(org, {});
  });

  test('the census counts what the hub holds, and cleanup names what could go', async () => {
    expect((await t.json('/api/v1/admin/load/census', { method: 'POST', headers: admin.headers })).status).toBe(202);
    expect((await t.json('/api/v1/admin/load/census', { method: 'POST', headers: ada.headers })).status).toBe(403);
    await createWorker(t.ctx).drain();
    const v = await loadView(t.ctx, admin.principal.orgId, 168);
    expect(v.census?.database).toBeGreaterThan(0);
    expect(v.census?.tables.some((x) => x.name === 'item_events')).toBe(true);
    const shop = v.census?.spaces.find((s) => s.slug === 'shop');
    expect(shop?.items).toBe(2);
    expect(shop?.source).toBe('Native');
    expect(v.census?.sources.find((s) => s.source === 'Native')?.items).toBeGreaterThanOrEqual(2);
  });

  test('the Health room is an admin\'s', async () => {
    const load = (await pageModel(t, '/admin/health?hours=168', admin.headers, 'admin-health')).view;
    expect(load.hours).toBe(168);
    expect(load.bars.byDay).toBe(false);
    expect(load.budgets.kinds.map((k) => k.kind)).toEqual(['calls', 'changes', 'items']);
    for (const title of ['Routes', 'Agent tools', 'Where the time goes', 'Jobs', 'Database', 'Cleanup']) expect(load.lists.map((f) => f.title)).toContain(title);
    expect((await t.app.request('/admin/load', { headers: ada.headers })).status).not.toBe(200);
  });

  test('an admin\'s agent reads load by section and writes its budgets; anyone else is refused', async () => {
    const root = await agent(t, admin.headers);
    expect(await root.call('vantage_outline', { address: 'load' })).toContain('load#jobs');
    const jobs = await root.call('vantage_read', { addresses: ['load/7d#jobs'] });
    expect(jobs).toContain('wait p95');
    expect(await root.call('vantage_write', { writes: [{ address: 'load/budgets', text: 'calls:\n  "*": { warn: 5000 }\n' }] })).toContain('1 budget');
    expect(await root.call('vantage_patch', { edits: [{ address: 'load/budgets', old: 'warn: 5000', new: 'warn: 6000' }] })).toContain('load/budgets');
    expect(await root.call('vantage_read', { addresses: ['load/budgets'] })).toContain('6000');
    expect((await root.attempt('vantage_write', { writes: [{ address: 'load/budgets', text: 'calls:\n  x: { warn: 9, limit: 3 }\n' }] })).text).toContain('warn must not be above limit');
    const other = await agent(t, ada.headers);
    expect((await other.attempt('vantage_read', { addresses: ['load'] })).text).toContain('for whoever reads the Health room');
  });
});
