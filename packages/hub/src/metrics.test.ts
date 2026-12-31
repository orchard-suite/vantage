import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { metrics as otel } from '@opentelemetry/api';
import { AggregationTemporality, InMemoryMetricExporter, MeterProvider, PeriodicExportingMetricReader, type HistogramMetricData, type MetricData, type SumMetricData } from '@opentelemetry/sdk-metrics';
import { bare, type TestApp } from './testing.ts';
import { agent } from './mcp/testing.ts';
import { put } from './tracking/write.ts';
import { createWorker } from './worker/loop.ts';
import { setOrgSetting } from './org-settings.ts';
import { observeQueue, observeSpend } from './metrics.ts';
import { lanesOf } from './worker/lanes.ts';
import { gaugeTurn, turnMeter } from './load/gauge-reader.ts';
import { onlyRead } from './telemetry.ts';
import * as sdk from '@opentelemetry/sdk-metrics';
import type { Principal } from './auth/principal.ts';

const WORK = `title: Shop work
kind: { prefix: SW, name: Shop work, base: work-item }
views: []
`;

describe('metrics', () => {
  let exporter: InMemoryMetricExporter;
  let reader: PeriodicExportingMetricReader;
  let provider: MeterProvider;
  let t: TestApp;
  let ada: { headers: Record<string, string>; principal: Principal };

  beforeAll(async () => {
    exporter = new InMemoryMetricExporter(AggregationTemporality.CUMULATIVE);
    reader = new PeriodicExportingMetricReader({ exporter, exportIntervalMillis: 3_600_000 });
    provider = new MeterProvider({ readers: [reader] });
    // A settings change is marked on the global meter, as it is in a running hub.
    otel.setGlobalMeterProvider(provider);
    t = await bare({ meter: provider.getMeter('test') });
    ada = await t.bearer('ada');
  });

  afterAll(async () => {
    otel.disable();
    await provider.shutdown();
    await t.ctx.db.close();
  });

  // Each flush exports everything so far; only the newest export is read.
  const read = async (): Promise<MetricData[]> => {
    exporter.reset();
    await reader.forceFlush();
    return exporter.getMetrics().flatMap((r) => r.scopeMetrics.flatMap((s) => s.metrics));
  };
  const named = (all: MetricData[], name: string): MetricData | undefined => all.find((m) => m.descriptor.name === name);

  test('requests are recorded by route pattern, never by path, and build_info names the release', async () => {
    expect((await t.app.request('/healthz')).status).toBe(200);
    expect((await t.app.request('/api/v1/documents/doc-one/drift', { headers: ada.headers })).status).toBe(404);
    expect((await t.app.request('/api/v1/documents/doc-two/drift', { headers: ada.headers })).status).toBe(404);
    expect((await t.app.request('/no/such/page-three', { headers: ada.headers })).status).toBe(404);

    const all = await read();
    const http = named(all, 'http.server.request.duration') as HistogramMetricData;
    const routes = http.dataPoints.map((p) => `${String(p.attributes['http.route'])} ${String(p.attributes['http.response.status_code'])}`);
    expect(routes).toContain('/healthz 200');
    expect(routes).toContain('/api/v1/documents/:document/drift 404');
    expect(routes.some((r) => r.includes('doc-one') || r.includes('page-three'))).toBe(false);
    const doc = http.dataPoints.find((p) => p.attributes['http.route'] === '/api/v1/documents/:document/drift');
    expect(doc?.value.count).toBe(2);
    const info = named(all, 'vantage.build_info');
    expect(info?.dataPoints[0]?.attributes['version']).toMatch(/^\d+\.\d+\.\d+/);
  });

  test('what the ledger times reaches the metrics, named by what it is and never by who', async () => {
    const a = await agent(t, ada.headers);
    await a.call('vantage_tool', { tool: 'vantage_workspaces', arguments: { action: 'create', name: 'Shop' } });
    await a.call('vantage_write', { writes: [{ address: 'shop/work', text: WORK }] });
    await put(t.ctx, ada.principal, { kind: 'SW', title: 'Rebuild the cart' }, undefined);
    await createWorker(t.ctx).drain();
    await t.ctx.blob.put('tests/one', Buffer.from('one'), 'text/plain');
    await t.ctx.fetch('https://tracker.example.com/rest').catch(() => undefined);
    await setOrgSetting(t.ctx.db, ada.principal.orgId, 'favorites', {});
    observeQueue(t.ctx.db, lanesOf(t.ctx.config), provider.getMeter('queue'));

    const all = await read();
    const points = (name: string) => (named(all, name) as HistogramMetricData | SumMetricData | undefined)?.dataPoints.map((p) => p.attributes) ?? [];
    expect(points('vantage.agent.call.duration')).toContainEqual({ tool: 'vantage_write', outcome: 'ok' });
    expect(points('vantage.job.duration').some((p) => p['outcome'] === 'done')).toBe(true);
    expect(points('vantage.job.wait.duration').length).toBeGreaterThan(0);
    // The queue's health (VAN-4002): how long a claim took, and the dead rows in the table workers claim from.
    expect(points('vantage.jobs.claim.duration')).toContainEqual({ found: true, lane: 'all' });
    expect(points('vantage.jobs.claim.duration')).toContainEqual({ found: false, lane: 'all' });
    expect((named(all, 'vantage.jobs.dead_rows')?.dataPoints[0]?.value as number | undefined) ?? -1).toBeGreaterThanOrEqual(0);
    expect(points('vantage.files.duration')).toContainEqual({ operation: 'put', outcome: 'ok' });
    expect(points('http.client.request.duration')).toContainEqual({ 'server.address': 'tracker.example.com', outcome: 'error' });
    expect(points('vantage.work.part.duration')).toContainEqual({ area: 'agents', part: 'db' });
    expect(points('vantage.work.part.duration')).toContainEqual({ area: 'jobs', part: 'own' });
    expect(points('vantage.settings.changes')).toContainEqual({ setting: 'favorites' });

    // No metric names a person, an agent, a token, or a workspace.
    const values = all.flatMap((m) => (m as HistogramMetricData).dataPoints.flatMap((p) => Object.values(p.attributes).map(String)));
    const who = [ada.principal.userId, ada.principal.orgId, 'ada', 'person:', 'agent:', 'token:', 'shop'];
    expect(values.filter((v) => who.some((w) => v.includes(w)))).toEqual([]);
  });

  test("each person's spend today and this month is a gauge in US dollars, by their id: the one metric that names a person (VAN-5033)", async () => {
    await t.ctx.db.query("insert into revisions (id, org_id, requested_by, comment_ids, model, state, cost_usd) values ('rev_spend', $1, $2, '{}', 'harbor-large', 'accepted', 1.25)", [ada.principal.orgId, ada.principal.userId]);
    observeSpend(t.ctx.db, provider.getMeter('spend'));
    const spend = named(await read(), 'vantage.ai.spend');
    expect(spend?.descriptor.unit).toBe('USD');
    expect(spend?.dataPoints.map((p) => [p.attributes, p.value])).toEqual([
      [{ user: ada.principal.userId, span: 'day' }, 1.25],
      [{ user: ada.principal.userId, span: 'month' }, 1.25],
    ]);
  });

  test('of two processes one reads the hub gauges, and the one that gave its turn up repeats no old number', async () => {
    let reads = 0;
    const db = { ...t.ctx.db, query: <T extends object>(text: string, params?: readonly unknown[]) => (text.includes('gauge_reader') ? undefined : reads++, t.ctx.db.query<T>(text, params)) };
    const process = (holder: string) => {
      const out = new InMemoryMetricExporter(AggregationTemporality.CUMULATIVE);
      const each = new PeriodicExportingMetricReader({ exporter: onlyRead(out, sdk), exportIntervalMillis: 3_600_000 });
      const meter = new MeterProvider({ readers: [each] }).getMeter('hub');
      const turn = gaugeTurn(db, holder);
      observeQueue(db, lanesOf(t.ctx.config), turnMeter(meter, turn.mine));
      meter.createObservableGauge('own').addCallback((r) => r.observe(1));
      const told = async (): Promise<string[]> => {
        out.reset();
        await each.forceFlush();
        return out.getMetrics().flatMap((r) => r.scopeMetrics.flatMap((s) => s.metrics.filter((m) => m.dataPoints.length).map((m) => m.descriptor.name))).sort();
      };
      return { turn, told };
    };
    const [web, worker] = [process('web'), process('worker')];
    const whole = ['own', 'vantage.jobs.dead_rows', 'vantage.jobs.due', 'vantage.jobs.lane.due', 'vantage.jobs.lane.wait'];
    expect(await web.told()).toEqual(whole);
    const once = reads;
    expect(await worker.told()).toEqual(['own']);
    expect(await web.told()).toEqual(whole);
    expect(reads).toBe(once * 2);
    await web.turn.end();
    expect(await worker.told()).toEqual(whole);
    expect(await web.told()).toEqual(['own']);
  });
});
