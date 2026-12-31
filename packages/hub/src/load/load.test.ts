/**
 * The load ledger end to end (VAN-3107): requests, agent tools, item writes,
 * and jobs are counted; budgets warn and refuse, never a person; the census
 * counts what the hub holds; the `load` text reads it.
 */
import { beforeAll, describe, expect, test } from 'bun:test';
import { bare, world, type TestApp } from '../testing.ts';
import { agent } from '../mcp/testing.ts';
import { createWorker } from '../worker/loop.ts';
import { createAgent, listAgents } from '../auth/agents.ts';
import { heaviestOf } from './heaviest.ts';
import { loadView } from './view.ts';
import { loadCopy, refreshLoadCopies } from './kept.ts';
import { FAMILIES, KINDS, type Check } from './checks.ts';
import { loadSignals } from './signals.ts';
import { currentWork, Waits, within } from './work.ts';
import { kindOf } from '../db/shares.ts';
import { follower } from '../web/event-stream.ts';
import { put } from '../tracking/write.ts';
import type { Principal } from '../auth/principal.ts';

const WORK = `title: Shop work
kind: { prefix: SW, name: Shop work, base: work-item }
views: []
`;

/** An admin, and Ada's Shop space with its work kind, written by her agent. */
const shop = world(async (t) => {
  await t.bearer('root', { admin: true });
  const a = await agent(t, (await t.bearer('ada')).headers);
  await a.call('vantage_tool', { tool: 'vantage_workspaces', arguments: { action: 'create', name: 'Shop' } });
  await a.call('vantage_write', { writes: [{ address: 'shop/work', text: WORK }] });
  return {};
});

/** The tests share one hub, in order: what one counts, the next reads. */
describe('the load ledger', () => {
  let t: TestApp;
  let admin: { headers: Record<string, string>; principal: Principal };
  let ada: { headers: Record<string, string>; principal: Principal };
  beforeAll(async () => {
    t = await shop();
    admin = await t.bearer('root', { admin: true });
    ada = await t.bearer('ada');
  });

  test('a request, an agent tool, an item write, and a job are counted with their time split by part', async () => {
    expect((await t.json('/api/v1/workspaces', { headers: ada.headers })).status).toBe(200);
    await (await agent(t, (await t.bearer('ada')).headers)).call('vantage_write', { writes: [{ address: 'shop/notes', text: 'title: Notes\nviews: []\n' }] });
    await put(t.ctx, ada.principal, { kind: 'SW', title: 'Rebuild the cart' }, undefined);
    await createWorker(t.ctx).drain();
    await t.ctx.load.ledger.flush();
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

  test('a week reads each whole day once, from the day the ledger kept, and today from its hours', async () => {
    const fresh = await bare();
    const org = (await fresh.bearer('root', { admin: true })).principal.orgId;
    const day = new Date(Math.floor(Date.now() / 86_400_000) * 86_400_000 - 3 * 86_400_000);
    // The day's row and an hour of it that disagree, so a read of both, or of the hours alone, shows.
    await fresh.ctx.db.query("insert into load_days (day, kind, name, calls) values ($1::date, 'route', 'GET /api/v1/shelves', 5)", [day.toISOString().slice(0, 10)]);
    await fresh.ctx.db.query("insert into load_hours (hour, kind, name, calls) values ($1, 'route', 'GET /api/v1/shelves', 3)", [new Date(day.getTime() + 10 * 3_600_000)]);
    const work = fresh.ctx.load.request();
    fresh.ctx.load.ask(work, 'person:shopper', org);
    fresh.ctx.load.endRequest(work, { method: 'GET', route: '/api/v1/shelves', path: '/api/v1/shelves', status: 200, ms: 5, bytes: 10 });
    await fresh.ctx.load.ledger.flush();
    const calls = async (hours: 24 | 168) => (await loadView(fresh.ctx, org, hours)).routes.find((r) => r.name === 'GET /api/v1/shelves')?.calls;
    expect([await calls(24), await calls(168)]).toEqual([1, 6]);
  });

  test("the heaviest person's agents are their own, never a service's agent whose key they made", async () => {
    const fresh = await bare();
    const root = await fresh.bearer('root', { admin: true });
    const { orgId, userId } = root.principal;
    const laptop = await createAgent(fresh.ctx.db, { orgId, userId, name: 'vantage', client: 'vantage', host: 'laptop-1' });
    expect((await fresh.json('/api/v1/tokens', { method: 'POST', headers: root.headers, body: JSON.stringify({ name: 'poller', kind: 'automation', workspace: '*', role: 'viewer', agent: 'poller' }) })).status).toBe(201);
    const poller = (await listAgents(fresh.ctx.db, userId)).find((a) => a.name === 'poller')!;
    const called = async (name: string, calls: number) => fresh.ctx.db.query("insert into load_hours (hour, kind, name, calls) values (date_trunc('hour', now() - interval '3 hours'), 'caller', $1, $2)", [name, calls]);
    await called(`person:${userId}`, 7);
    await called(`agent-of:${userId}`, 2);
    await called(`agent:${laptop.id}`, 3);
    await called(`agent:${poller.id}`, 1000);
    const at = (calls: number) => ({ hours: 1, calls, peak: calls, busy: calls });
    expect(await heaviestOf(fresh.ctx.db, new Date(Date.now() - 86_400_000))).toEqual({ person: at(7), agents: at(5) });
  });

  test("statements sent side by side count each moment once, so the hub's own time does not vanish behind their sum", () => {
    const waits = new Waits();
    // Two statements at once, 0 to 40 and 10 to 50, then one still running from 80: 50 ms and 20 ms of a request 100 ms long.
    waits.begin(0);
    waits.begin(10);
    waits.end(40);
    waits.end(50);
    waits.begin(80);
    expect(waits.until(100)).toBe(70);
  });

  test('a long poll counts its calls, never its wait as a slow answer or as hub time', async () => {
    const fresh = await bare();
    const org = (await fresh.bearer('root', { admin: true })).principal.orgId;
    const work = fresh.ctx.load.request();
    fresh.ctx.load.ask(work, 'pool:pool-app', org);
    fresh.ctx.load.endRequest(work, { method: 'POST', route: '/api/v1/connector-pool/lease', path: '/api/v1/connector-pool/lease', status: 204, ms: 20_000, bytes: 0 });
    await fresh.ctx.load.ledger.flush();
    const v = await loadView(fresh.ctx, org, 24);
    const lease = v.routes.find((r) => r.name === 'POST /api/v1/connector-pool/lease');
    expect(lease?.calls).toBe(1);
    expect(lease?.ms).toBe(0);
    expect(v.peak?.top.some((x) => x.name.includes('connector-pool/lease')) ?? false).toBe(false);
    expect(loadSignals(v).some((s) => s.subject.includes('connector-pool/lease'))).toBe(false);
  });

  test('a request is its kind from the moment it arrives, so a check-in never waits or stops as a page', () => {
    const kinds = ([['client:shop-app', '/api/v1/items'], ['agent:stocker', '/api/v1/session/beat'], ['agent:stocker', '/api/v1/items'], ['person:shopper', '/api/v1/items']] as const).map(([caller, path]) => {
      const work = t.ctx.load.request();
      t.ctx.load.ask(work, caller, undefined, { method: 'POST', path });
      return work.area;
    });
    expect(kinds).toEqual(['in', 'in', 'agents', 'people']);
    // Before its caller is known: reading who asks must not wait in a page's line.
    expect(['/api/v1/session/beat', '/mcp', '/api/v1/items'].map((path) => t.ctx.load.request({ method: 'POST', path }).area)).toEqual(['in', 'agents', 'people']);
  });

  test("a stream's read on a notice takes its person's connections, never the one the hub's own loops share", async () => {
    const kinds: string[] = [];
    const stream = t.ctx.load.request({ method: 'GET', path: '/api/sprout/x/events' });
    t.ctx.load.ask(stream, 'person:shopper', undefined, { method: 'GET', path: '/api/sprout/x/events' });
    const read = within(stream, () => follower(t.ctx, 'test stream', async () => (kinds.push(kindOf(currentWork()?.area)), false)));
    await new Promise<void>((done) => t.ctx.load.heard('vantage_test', () => read().then(done)));
    expect(kinds).toEqual(['people']);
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

    await t.ctx.load.ledger.flush();

    const v = await loadView(t.ctx, admin.principal.orgId, 24);
    const signal = loadSignals(v).find((s) => s.budget?.name === 'client:shop-app');
    expect(signal?.level).toBe('over');
    expect(v.callers.find((c) => c.id === 'client:shop-app')?.refused).toBeGreaterThanOrEqual(1);
    await t.json('/api/v1/admin/load/budgets', { method: 'PUT', headers: admin.headers, body: JSON.stringify({}) });
  });

  test('a source past its changes, and a space at its items, are refused', async () => {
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

  test('the census counts what the hub holds, for an admin alone', async () => {
    expect((await t.json('/api/v1/admin/load/census', { method: 'POST', headers: admin.headers })).status).toBe(202);
    expect((await t.json('/api/v1/admin/load/census', { method: 'POST', headers: ada.headers })).status).toBe(403);
    await createWorker(t.ctx).drain();
    await t.ctx.load.ledger.flush();
    const v = await loadView(t.ctx, admin.principal.orgId, 168);
    expect(v.census?.database).toBeGreaterThan(0);
    expect(v.census?.tables.some((x) => x.name === 'item_events')).toBe(true);
    // A check with none of its table's numbers would draw as a blank row: it needs a kind of its own (checks.ts KINDS).
    const headed = (c: Check): readonly string[] => { const s = c.kind ? KINDS[c.kind] : FAMILIES.find((f) => f.id === c.family)!; return [s.primary, s.extra, 'Failed']; };
    expect(v.checks.filter((c) => c.measures.length && !c.measures.some((m) => headed(c).includes(m.label))).map((c) => c.name)).toEqual([]);
    // The speed bench builds its made-up hub as uneven as these (census.ts SPREADS): a guard that refuses one of their reads leaves the bench even.
    expect(Object.keys(v.census?.spreads ?? {}).sort()).toEqual(['events-per-item', 'items-per-owner']);
    const shop = v.census?.spaces.find((s) => s.slug === 'shop');
    expect(shop?.items).toBe(2);
    expect(shop?.source).toBe('Native');
    expect(v.census?.sources.find((s) => s.source === 'Native')?.items).toBeGreaterThanOrEqual(2);
    expect((await t.app.request('/admin/load', { headers: ada.headers })).status).not.toBe(200);
  });

  test('the Health room answers from its copy with every value the view had, a budget as it stands, and the worker keeps it a minute old', async () => {
    const org = admin.principal.orgId;
    await t.ctx.load.ledger.flush();
    const built = await loadCopy(t.ctx, org, 24);
    const kept = await loadCopy(t.ctx, org, 24);
    expect(kept).toEqual(built);
    expect(kept.facts.workers.every((w) => w.since instanceof Date)).toBe(true);

    await t.ctx.load.budgets.save(org, { calls: { '*': { warn: 7 } } });
    const budgeted = await loadCopy(t.ctx, org, 24);
    expect(budgeted.view.budgets.calls['*']).toEqual({ warn: 7 });
    expect(budgeted.view.checks).not.toEqual(kept.view.checks);
    await t.ctx.load.budgets.save(org, {});

    expect(await refreshLoadCopies(t.ctx)).toBe(2);
    await t.ctx.db.query("update load_copies set built_at = now() - interval '2 minutes'");
    expect(await refreshLoadCopies(t.ctx)).toBe(1);
    expect(await refreshLoadCopies(t.ctx)).toBe(0);
  });

  test('an admin\'s agent reads load by section and writes its budgets; anyone else is refused', async () => {
    const root = await agent(t, admin.headers);
    const outline = await root.call('vantage_outline', { address: 'load' });
    for (const part of ['load#jobs', 'load#checks', 'load#flame']) expect(outline).toContain(part);
    expect(await root.call('vantage_read', { addresses: ['load#checks'] })).toContain('checks are normal');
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
