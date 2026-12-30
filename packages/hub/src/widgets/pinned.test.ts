/**
 * The widgets that point at one thing (VAN-5058 point 5): an item read as
 * the reader sees it, and an Orrery saved query read as a panel through
 * the catalog for the reader by name (VAN-5058 point 8, VAN-5072), never
 * with the hub's reach.
 */
import { describe, expect, test } from 'bun:test';
import { fakeFetch, testApp } from '../testing.ts';
import { putSecret } from '../secrets.ts';
import { tick } from '../tracking/tick.ts';
import { put } from '../tracking/write.ts';
import { pinnedItem } from './pinned.ts';
import { READS, memo, type WidgetEnv } from './read.ts';

const ASK = { url: 'https://catalog.example.com', token: 'catalog-ask', web: 'https://orrery.example.com/' };
const KIND = 'title: Shop work\nkind: { prefix: SW, name: Shop work, base: work-item }\nviews: []\n';
const ROWS = Array.from({ length: 9 }, (_, i) => ({ key: `t${i}`, values: [`Printer jam ${i}`, ['bo', 'cy'], null, 142469] }));

async function seeded(answer: { status?: number; json: unknown }) {
  const net = fakeFetch([
    { match: '/v1/queries/q1/run', ...answer },
    { match: '/v1/queries?', json: { queries: [{ id: 'q1', title: 'Open tickets' }] } },
  ]);
  const t = await testApp({ env: { CATALOG_ASK: JSON.stringify(ASK) }, fetch: net.fetch });
  const ada = await t.bearer('ada');
  await putSecret(t.ctx.db, t.ctx.config.SECRETS_KEY, ada.principal.orgId, 'catalog-ask', 'ask-123');
  return { t, ada, calls: net.calls };
}

/** What a dashboard hands each widget's read, for the reader. */
const envOf = (t: Awaited<ReturnType<typeof testApp>>, who: { readonly principal: WidgetEnv['p'] }): WidgetEnv => ({ ctx: t.ctx, p: who.principal, inbox: () => Promise.reject(new Error('no inbox here')), day: '2026-01-05', once: memo() });

describe('the widgets that point at one thing', () => {
  test('a pinned saved query reads as a panel for the reader by name, with the ask token, never as the hub, and opens in Orrery', async () => {
    const { t, ada, calls } = await seeded({ json: { columns: [{ id: 'title', title: 'Title' }, { id: 'people', title: 'People' }, { id: 'due', title: 'Due', kind: 'datetime' }, { id: 'cost', title: 'Cost', format: { kind: 'currency', currency: 'USD', minor: true } }], rows: ROWS, kept: 12 } });
    const got = await READS.orrery(envOf(t, ada), 'm', 'q1', { kind: 'orrery', size: 'm', ref: 'q1' });
    expect(got).toMatchObject({ name: 'Open tickets', href: 'https://orrery.example.com/query/q1', show: 'table', frame: { kept: 12, columns: [{ id: 'title' }, { id: 'people' }, { id: 'due', kind: 'datetime' }, { id: 'cost' }] } });
    expect('frame' in got && got.frame?.rows.length).toBe(8);
    const run = calls.find((c) => c.url.includes('/run'))!;
    expect(run.url).toBe('https://catalog.example.com/v1/queries/q1/run?shaped=true&limit=8&for=ada%40example.com');
    expect(run.headers['authorization']).toBe('Bearer ask-123');
    expect(calls.every((c) => c.url.includes('for=ada%40example.com'))).toBe(true);
    await t.ctx.db.close();
  });

  test('a grouped saved query shows each group and its totals; one the reader may not open says so in place', async () => {
    const grouped = await seeded({ json: { columns: [{ id: 'state', title: 'State' }, { id: 'cost', title: 'Cost' }], rows: [], kept: 7, groups: [{ column: 'state', value: 'open', count: 5, totals: { cost: 142469 } }, { column: 'state', value: 'closed', count: 2, totals: { cost: 300 } }] } });
    expect(await READS.orrery(envOf(grouped.t, grouped.ada), 'l', 'q1', { kind: 'orrery', size: 'l', ref: 'q1' })).toMatchObject({ frame: { columns: [{ title: 'State' }, { title: 'Rows' }, { title: 'Cost' }], rows: [{ values: ['open', 5, 142469] }, { values: ['closed', 2, 300] }], kept: 2 } });
    await grouped.t.ctx.db.close();
    const shut = await seeded({ status: 403, json: { error: 'ada@example.com may not open this query' } });
    expect(await READS.orrery(envOf(shut.t, shut.ada), 'm', 'q1', { kind: 'orrery', size: 'm', ref: 'q1' })).toEqual({ missing: 'ada@example.com may not open this query' });
    // The picker lists the reader's own queries.
    expect((await shut.t.json('/api/v1/dashboards/choices/orrery', { headers: shut.ada.headers })).body).toEqual({ choices: [{ id: 'q1', title: 'Open tickets' }] });
    await shut.t.ctx.db.close();
  });

  test('an item shows where it stands, whose move it is, and at its medium size its Done when line by line', async () => {
    const { t, ada } = await seeded({ json: {} });
    const ws = ((await t.json('/api/v1/workspaces', { headers: ada.headers })).body['workspaces'] as { slug: string }[])[0]!;
    expect((await t.json(`/api/v1/workspaces/${ws.slug}/documents`, { method: 'POST', headers: ada.headers, body: JSON.stringify({ yaml: KIND }) })).status).toBe(201);
    const made = await put(t.ctx, ada.principal, { kind: 'SW', title: 'Cache the prices', owner: 'me', body: 'Why.\n\n## Done when\n\n- The cache warms on deploy.\n- Pages load fast.\n' }, 'w1');
    const key = made.key;
    await tick(t.ctx, ada.principal, key, { criterion: 1, check: 'bun run test cache.test.ts: 6 pass' }, 't1');
    const small = await pinnedItem(t.ctx, ada.principal, key, 's');
    expect(small).toMatchObject({ key, title: 'Cache the prices', href: `/w/${ws.slug}/work/${key}`, kindName: 'Shop work', cls: 'not-started' });
    expect('criteria' in small).toBe(false);
    expect(await pinnedItem(t.ctx, ada.principal, key, 'm')).toMatchObject({ criteria: [{ line: { html: 'The cache warms on deploy.' }, met: true }, { line: { html: 'Pages load fast.' }, met: false }] });
    expect(await pinnedItem(t.ctx, ada.principal, 'SW-999', 's')).toMatchObject({ missing: expect.stringContaining('SW-999') });
    await t.ctx.db.close();
  });

  test("a pinned saved query's small size shows the first row's numbers, each with the light Orrery gives its own budget, and none where it has no budget", async () => {
    const usd = { kind: 'currency', currency: 'USD', minor: true };
    const { t, ada } = await seeded({
      json: {
        columns: [{ id: 'title', title: 'Program' }, { id: 'month', title: 'This month', kind: 'number', format: usd }, { id: 'month_light', title: 'Month light', kind: 'enum', light: { of: 'month' } }, { id: 'year', title: 'Year to date', kind: 'number', format: usd }, { id: 'year_light', title: 'Year light', kind: 'enum', light: { of: 'year' } }, { id: 'seats', title: 'Seats', kind: 'number' }],
        rows: [{ key: 'beacon', values: ['Beacon', 1_250_000, 'on_track', 9_800_000, 'off_track', 40] }],
        kept: 1,
      },
    });
    const got = await READS.orrery(envOf(t, ada), 's', 'q1', { kind: 'orrery', size: 's', ref: 'q1' });
    expect('headline' in got && got.headline).toEqual([
      { value: 1_250_000, text: '$12,500', caption: 'This month', light: 'ok' },
      { value: 9_800_000, text: '$98,000', caption: 'Year to date', light: 'off' },
      { value: 40, text: '40', caption: 'Seats' },
    ]);
    // Its medium size draws each light beside its number, never a threshold of its own.
    const rows = await READS.orrery(envOf(t, ada), 'm', 'q1', { kind: 'orrery', size: 'm', ref: 'q1' });
    expect('frame' in rows && rows.frame?.columns.filter((c) => c.kind === 'light').map((c) => c.lights)).toEqual(['month', 'year']);
    await t.ctx.db.close();
  });

  test("a pinned saved query's large size draws a dated answer as a line with the budget Orrery holds each row to, and an undated one as rows", async () => {
    const day = (n: number) => new Date(Date.now() - n * 86_400_000).toISOString();
    const usd = { kind: 'currency', currency: 'USD', minor: true };
    const { t, ada } = await seeded({
      json: {
        columns: [{ id: 'day', title: 'Day', kind: 'datetime' }, { id: 'spend', title: 'Spend', kind: 'number', format: usd, budget: { max: { column: 'budget' } } }, { id: 'budget', title: 'Budget', kind: 'number', format: usd }],
        rows: [{ key: 'a', values: [day(3), 150_000, 155_000] }, { key: 'b', values: [day(2), 160_000, 155_000] }, { key: 'c', values: [day(1), 170_000, 175_000] }],
        kept: 3,
      },
    });
    const got = await READS.orrery(envOf(t, ada), 'l', 'q1', { kind: 'orrery', size: 'l', ref: 'q1' });
    expect('chart' in got && got.show).toBe('line');
    // The axis spans the whole range, so the days with rows are the ones that hold a value.
    const held = 'chart' in got ? (got.chart?.series[0]?.values ?? []).map((v) => v !== null) : [];
    const on = (vs: readonly (number | null)[]) => vs.filter((_, i) => held[i]);
    expect('chart' in got && [got.chart?.series.map((s) => [s.name, on(s.values)]), got.chart?.limits?.map((s) => [s.name, on(s.values)])]).toEqual([[['Spend', [1500, 1600, 1700]]], [['Budget', [1550, 1550, 1750]]]]);
    await t.ctx.db.close();
    const plain = await seeded({ json: { columns: [{ id: 'title', title: 'Service' }, { id: 'open', title: 'Open', kind: 'number' }], rows: ROWS.map((r) => ({ key: r.key, values: [r.values[0], 3] })), kept: 9 } });
    const rows = await READS.orrery(envOf(plain.t, plain.ada), 'l', 'q1', { kind: 'orrery', size: 'l', ref: 'q1' });
    expect('frame' in rows && [rows.show, rows.frame?.rows.length]).toEqual(['table', 9]);
    await plain.t.ctx.db.close();
  });

  test('a panel of a trend field draws one series for each resource picked, read as the reader; a pick they may not open is left out', async () => {
    const day = (n: number) => new Date(Date.now() - n * 86_400_000).toISOString();
    const trend = (a: number, b: number) => ({ points: [{ at: day(2), value: a }, { at: day(1), value: b }], unit: '%' });
    const net = fakeFetch([
      { match: '/v1/blueprints/service', json: { id: 'service', title: 'Service', fields: { failure_trend: { type: 'trend', title: 'Failure rate' } } } },
      { match: '/v1/entities/service/orders-api', json: { key: 'orders-api', title: 'Orders API', fields: { failure_trend: trend(1, 2) } } },
      { match: '/v1/entities/service/billing-api', json: { key: 'billing-api', title: 'Billing API', fields: { failure_trend: trend(3, 4) } } },
      { match: '/v1/entities/service/payroll', status: 403, json: { error: 'ada@example.com may not open payroll' } },
    ]);
    const t = await testApp({ env: { CATALOG_ASK: JSON.stringify(ASK) }, fetch: net.fetch });
    const ada = await t.bearer('ada');
    await putSecret(t.ctx.db, t.ctx.config.SECRETS_KEY, ada.principal.orgId, 'catalog-ask', 'ask-123');
    const panel = { source: { trend: { blueprint: 'service', field: 'failure_trend', pick: ['orders-api', 'billing-api', 'payroll'] } }, view: { show: 'line' as const } };
    const got = await READS.panel(envOf(t, ada), 'm', '', { kind: 'panel', size: 'm', panel });
    expect('chart' in got && got.chart?.series.map((s) => [s.name, s.values.filter((v) => v !== null)])).toEqual([['Orders API', [1, 2]], ['Billing API', [3, 4]]]);
    expect(net.calls.every((c) => c.url.includes('for=ada%40example.com'))).toBe(true);
    // A panel that keeps its own range says so, so a reader never takes it for the page's.
    const kept = await READS.panel(envOf(t, ada), 'm', '', { kind: 'panel', size: 'm', panel: { ...panel, range: '7d' as const } });
    expect(['ranged' in got && [got.ranged, got.own], 'ranged' in kept && [kept.ranged, kept.own, kept.range]]).toEqual([[true, undefined], [true, true, '7d']]);
    await t.ctx.db.close();
  });
});
