/** The nightly pass over the search index (VAN-3084): both sides compared, what is missing, gone, or lost mended, every access list sent again, and the counts, lag, and failures watched. */
import { describe, expect, test } from 'bun:test';
import { AggregationTemporality, InMemoryMetricExporter, MeterProvider, PeriodicExportingMetricReader, type GaugeMetricData } from '@opentelemetry/sdk-metrics';
import { fixtureIndexTarget } from '@vantage/publish';
import { bare, endJobs, world } from '../testing.ts';
import { observeIndex } from '../metrics.ts';
import { scheduleDue } from '../worker/schedule.ts';
import { runIndex } from './feed.ts';
import { agent } from '../mcp/testing.ts';
import { continueHeld, lastReconcile, reconcileIndex } from './reconcile.ts';

const NOTES = { name: 'Notes', yaml: 'title: Notes\nviews:\n  - { id: a, kind: doc, title: A, file: pages/a.md }\n  - { id: b, kind: doc, title: B, file: pages/b.md }\n', pages: { 'pages/a.md': '# A\n', 'pages/b.md': '# B\n' } };
const KIND = 'title: Shop work\nkind: { prefix: SHOP, name: Shop work, base: work-item, parts: [SHOP] }\nviews: []\n';

const shopWorld = world(async (t) => {
  const ada = await t.bearer('ada');
  const dee = await t.bearer('dee');
  const made = await t.json('/api/v1/workspaces', { method: 'POST', headers: ada.headers, body: JSON.stringify({ name: 'Shop' }) });
  const shop = String(made.body['slug']);
  const shopId = (await t.ctx.db.query<{ id: string }>('select id from workspaces where slug = $1', [shop]))[0]!.id;
  for (const body of [{ yaml: KIND }, NOTES]) expect((await t.json(`/api/v1/workspaces/${shop}/documents`, { method: 'POST', headers: ada.headers, body: JSON.stringify(body) })).status).toBe(201);
  expect((await t.json('/api/v1/items', { method: 'PUT', headers: { ...ada.headers, 'idempotency-key': 'r1' }, body: JSON.stringify({ kind: 'SHOP', title: 'Take card payments' }) })).status).toBeLessThan(300);
  expect((await t.json(`/api/v1/workspaces/${shop}/grants`, { method: 'POST', headers: ada.headers, body: JSON.stringify({ role: 'viewer', subjectKind: 'user', subjectId: dee.principal.userId }) })).status).toBe(201);
  return { ada, shop, shopId };
}, { env: { INDEX_TARGET: 'fixture' }, indexTargets: [fixtureIndexTarget()] });

async function seeded(env: Record<string, string> = {}) {
  const index = fixtureIndexTarget();
  const t = await shopWorld({ env, indexTargets: [index] });
  const { ada, shop, shopId } = t.made;
  const orgId = ada.principal.orgId;
  return { t, index, ada, shop, shopId, orgId, push: (now?: Date) => runIndex(t.ctx, orgId, now), check: () => reconcileIndex(t.ctx, orgId) };
}

describe('the nightly pass over the index (VAN-3084)', () => {
  test('with both sides equal it counts the same on each and queues nothing', async () => {
    const s = await seeded();
    await s.push();
    // The first pass records the access lists of workspaces that hold nothing yet.
    await s.check();
    await s.push();
    const r = await s.check();
    expect(r).toMatchObject({ status: 'checked', missing: 0, gone: 0, lost: 0, parity: { documents: { vantage: 2, ledger: 2, held: 2 }, work: { vantage: 1, ledger: 1, held: 1 } } });
    expect((await s.t.ctx.db.query('select 1 from index_feed')).length).toBe(0);
    expect(await s.t.ctx.db.query('select collection, vantage, ledger, held from index_parity order by collection')).toEqual([
      { collection: 'documents', vantage: 2, ledger: 2, held: 2 },
      { collection: 'work', vantage: 1, ledger: 1, held: 1 },
    ]);
  });

  test('an item the index lost is pushed again', async () => {
    const s = await seeded();
    await s.push();
    const page = [...s.index.items.values()].find((i) => i.properties.kind === 'page')!;
    s.index.items.delete(page.id);
    const r = await s.check();
    expect(r).toMatchObject({ lost: 1, parity: { documents: { vantage: 2, ledger: 2, held: 1 } } });
    await s.push();
    expect(s.index.items.has(page.id)).toBe(true);
  });

  test('a space restricted after its things were indexed leaves the index, and its things are not counted missing (VAN-2012)', async () => {
    const s = await seeded();
    await s.push();
    // The space turned restricted, and the feed row that would have removed its things never reached the worker.
    await s.t.ctx.db.query("update workspaces set level = 'restricted' where id = $1", [s.shopId]);
    await s.t.ctx.db.query('delete from index_feed');
    expect(await s.check()).toMatchObject({ missing: 0, gone: 3, parity: { documents: { vantage: 0 }, work: { vantage: 0 } } });
    await s.push();
    expect(s.index.items.size).toBe(0);
    expect((await s.check()).parity).toEqual({ documents: { vantage: 0, ledger: 0, held: 0 }, work: { vantage: 0, ledger: 0, held: 0 } });
  });

  test('a change whose feed row was lost is found: what is missing is pushed, what is gone is removed', async () => {
    const s = await seeded();
    await s.push();
    // A new item and a deleted document whose rows never reached the worker.
    expect((await s.t.json('/api/v1/items', { method: 'PUT', headers: { ...s.ada.headers, 'idempotency-key': 'r2' }, body: JSON.stringify({ kind: 'SHOP', title: 'Refunds' }) })).status).toBeLessThan(300);
    expect((await s.t.json(`/api/v1/workspaces/${s.shop}/documents/notes`, { method: 'DELETE', headers: s.ada.headers })).status).toBeLessThan(300);
    await s.t.ctx.db.query('delete from index_feed');
    const r = await s.check();
    expect(r).toMatchObject({ missing: 1, gone: 2, parity: { documents: { vantage: 0, ledger: 2 }, work: { vantage: 2, ledger: 1 } } });
    await s.push();
    expect([...s.index.items.values()].map((i) => i.properties.title).sort()).toEqual(['SHOP-1 Take card payments', 'SHOP-2 Refunds']);
    expect((await s.check()).parity).toEqual({ documents: { vantage: 0, ledger: 0, held: 0 }, work: { vantage: 2, ledger: 2, held: 2 } });
  });

  test('every members group is sent whole again, so a person the index lost from one is back', async () => {
    const s = await seeded();
    await s.push();
    s.index.groups.get(s.shopId)!.delete('oid-dee');
    await s.check();
    expect(s.index.groups.get(s.shopId)).toEqual(new Set(['oid-ada', 'oid-dee']));
  });

  test('runs in each minute its cron names, once per organization however many workers ask, and only while the hub keeps an index', async () => {
    const at = new Date('2026-12-02T02:30:00Z');
    const on = await seeded({ INDEX_RECONCILE_CRON: '30 2,14 * * *' });
    await scheduleDue(on.t.ctx, at);
    await scheduleDue(on.t.ctx, new Date(at.getTime() + 10_000));
    expect((await on.t.ctx.db.query("select 1 from all_jobs where kind = 'index-reconcile'")).length).toBe(1);
    // The same day's second minute is a pass of its own once the first is done.
    await endJobs(on.t.ctx.db, "kind = 'index-reconcile'");
    await scheduleDue(on.t.ctx, new Date('2026-12-02T14:30:00Z'));
    expect((await on.t.ctx.db.query("select 1 from all_jobs where kind = 'index-reconcile'")).length).toBe(2);
    const off = await bare({ env: { INDEX_RECONCILE_CRON: '30 2 * * *' } });
    await scheduleDue(off.ctx, at);
    expect((await off.ctx.db.query("select 1 from all_jobs where kind = 'index-reconcile'")).length).toBe(0);
    expect((await reconcileIndex(off.ctx, (await off.bearer('ada')).principal.orgId)).status).toBe('off');
  });

  test('the metrics say how far behind the index is, what waits after a failure, and the counts on each side', async () => {
    const s = await seeded();
    await s.push();
    await s.check();
    s.index.fail(1);
    expect((await s.t.json('/api/v1/items', { method: 'PUT', headers: { ...s.ada.headers, 'idempotency-key': 'r3' }, body: JSON.stringify({ kind: 'SHOP', title: 'Refunds' }) })).status).toBeLessThan(300);
    await s.t.ctx.db.query("update index_feed set created_at = now() - interval '10 minutes'");
    await s.push();
    const exporter = new InMemoryMetricExporter(AggregationTemporality.CUMULATIVE);
    const reader = new PeriodicExportingMetricReader({ exporter, exportIntervalMillis: 3_600_000 });
    const provider = new MeterProvider({ readers: [reader] });
    observeIndex(s.t.ctx.db, provider.getMeter('test'));
    await reader.forceFlush();
    const all = exporter.getMetrics().flatMap((r) => r.scopeMetrics.flatMap((m) => m.metrics)) as GaugeMetricData[];
    const one = (name: string) => all.find((m) => m.descriptor.name === name)!.dataPoints;
    expect(one('vantage.index.lag')[0]!.value).toBeGreaterThanOrEqual(600);
    expect(one('vantage.index.waiting')[0]!.value).toBe(1);
    expect(one('vantage.index.items').map((p) => `${String(p.attributes['collection'])} ${String(p.attributes['side'])} ${p.value}`).sort()).toEqual(['documents held 2', 'documents ledger 2', 'documents vantage 2', 'work held 1', 'work ledger 1', 'work vantage 1']);
    await provider.shutdown();
  });

  test('a pass whose slice is spent hands the rest of its check to the next job, which finds what the index lost', async () => {
    const s = await seeded();
    await s.push();
    await s.check();
    const page = [...s.index.items.values()].find((i) => i.properties.kind === 'page')!;
    s.index.items.delete(page.id);
    await s.t.ctx.db.query('delete from index_parity');
    const slice = { ms: 0, batch: 1 };
    const first = await reconcileIndex(s.t.ctx, s.orgId, 'whole', new Date(), slice);
    // Nothing is counted short until its check ends.
    expect(first.parity.documents).toEqual({ vantage: 2, ledger: 2, held: 2 });
    let jobs = 0;
    for (;;) {
      const next = (await s.t.ctx.db.query<{ payload: Record<string, unknown> }>("select payload from jobs where kind = 'index-reconcile' and state = 'queued'"))[0];
      if (!next) break;
      await endJobs(s.t.ctx.db, "kind = 'index-reconcile'");
      await continueHeld(s.t.ctx, s.orgId, next.payload['held'], slice);
      expect(++jobs).toBeLessThan(10);
    }
    expect(jobs).toBeGreaterThan(1);
    expect(await s.t.ctx.db.query('select collection, vantage, ledger, held from index_parity order by collection')).toEqual([
      { collection: 'documents', vantage: 2, ledger: 2, held: 1 },
      { collection: 'work', vantage: 1, ledger: 1, held: 1 },
    ]);
    await s.push();
    expect(s.index.items.has(page.id)).toBe(true);
  });

  test('an item the index gives no answer for is counted unknown, and the pass finishes everything else', async () => {
    const s = await seeded();
    await s.push();
    const [page, other] = [...s.index.items.values()].filter((i) => i.properties.kind === 'page');
    s.index.silent.add(page!.id);
    s.index.items.delete(other!.id);
    const r = await s.check();
    expect(r).toMatchObject({ status: 'checked', unknown: 1, lost: 1, parity: { documents: { vantage: 2, ledger: 2, held: 0 }, work: { held: 1 } } });
    await s.push();
    expect(s.index.items.has(other!.id)).toBe(true);
  });

  test('a person with no object id is looked up by email; one the directory cannot name alone stays out', async () => {
    const s = await seeded();
    const ben = await s.t.bearer('ben');
    const cy = await s.t.bearer('cy');
    for (const who of [s.ada, ben, cy]) await s.t.ctx.db.query('update users set object_id = null where id = $1', [who.principal.userId]);
    for (const who of [ben, cy]) expect((await s.t.json(`/api/v1/workspaces/${s.shop}/grants`, { method: 'POST', headers: s.ada.headers, body: JSON.stringify({ role: 'viewer', subjectKind: 'user', subjectId: who.principal.userId }) })).status).toBe(201);
    await s.push();
    expect(s.index.groups.get(s.shopId)).toEqual(new Set(['oid-dee']));
    s.index.directory.set('ada@example.com', ['entra-ada']);
    s.index.directory.set('cy@example.com', ['entra-cy1', 'entra-cy2']);
    // Ben's id is already another person's: it is never given twice.
    s.index.directory.set('ben@example.com', ['oid-dee']);
    const r = await s.check();
    expect(r.found).toBe(1);
    const ids = await s.t.ctx.db.query<{ subject: string; object_id: string | null }>("select subject, object_id from users where subject in ('ada', 'ben', 'cy', 'dee') order by subject");
    expect(ids).toEqual([
      { subject: 'ada', object_id: 'entra-ada' },
      { subject: 'ben', object_id: null },
      { subject: 'cy', object_id: null },
      { subject: 'dee', object_id: 'oid-dee' },
    ]);
    expect(s.index.groups.get(s.shopId)).toEqual(new Set(['entra-ada', 'oid-dee']));
    // Ada's personal workspace had nobody to grant; once pushed again, it grants her.
    await s.push();
    const personal = (await s.t.ctx.db.query<{ id: string }>("select id from workspaces where kind = 'personal' and owner_user_id = $1", [s.ada.principal.userId]))[0];
    expect(await s.t.ctx.db.query('select acl from index_access where workspace_id = $1', [personal!.id])).toEqual([{ acl: JSON.stringify([{ kind: 'person', objectId: 'entra-ada' }]) }]);
  });

  test('a Platform admin or an agent for one runs the pass now; a pass that waits stands for the next, and others may not', async () => {
    const s = await seeded();
    const boss = await s.t.bearer('boss', { admin: true });
    const hub = await agent(s.t, boss.headers, '?tools=all');
    const first = await hub.call('vantage_index', { run: true });
    expect(first).toMatch(/^queued the pass as job [\w-]+;/);
    expect(await hub.call('vantage_index', { run: true })).toContain('a pass already waits');
    expect((await s.t.ctx.db.query("select 1 from all_jobs where kind = 'index-reconcile'")).length).toBe(1);
    expect((await lastReconcile(s.t.ctx, s.orgId))?.state).toBe('queued');
    const dee = await agent(s.t, (await s.t.bearer('dee')).headers, '?tools=all');
    expect((await dee.attempt('vantage_index', { run: true })).isError).toBe(true);
    expect((await dee.attempt('vantage_index', {})).isError).toBe(true);
    expect(await hub.call('vantage_index', {})).toContain('target=fixture');
    expect((await s.t.ctx.db.query<{ what: string }>("select what from audit where what = 'index.reconcile.queue'")).length).toBe(2);
  });
});
