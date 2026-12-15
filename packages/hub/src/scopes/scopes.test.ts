/** A workspace names its owner scope, and the hub keeps the scope tree: kept in the hub, or read from the catalog (VAN-3017). */
import { describe, expect, test } from 'bun:test';
import { memoryLogger, orreryConnector, OrreryConfigSchema, type Batch, type FetchLike } from '@vantage/connectors';
import { world, type TestApp } from '../testing.ts';
import { agent } from '../mcp/testing.ts';
import { ingestBatch } from '../sources/ingest.ts';
import { connectorIn } from '../sources/repo.ts';
import { workspaceBySlug } from '../authz.ts';

const TREE = `source: hub
scopes:
  - id: acme
    name: Acme
    kind: organization
  - id: payments
    name: Payments
    kind: department
    parent: acme
    steward: ada@example.com
    facets: [moves-money]
  - id: checkout
    name: Checkout
    kind: team
    parent: payments
workspaces: {}
`;

/** An admin, an author who made the Beacon space, and someone outside it. */
const kept = world(async (t) => {
  const admin = (await t.bearer('ada', { admin: true })).headers;
  const author = (await t.bearer('grace')).headers;
  const outsider = (await t.bearer('stranger')).headers;
  await (await agent(t, author)).call('vantage_tool', { tool: 'vantage_workspaces', arguments: { action: 'create', name: 'Beacon' } });
  return { admin, author, outsider };
});

describe('scopes kept in the hub', () => {
  test('an admin writes the tree and an author may not; a tree that does not hold together is refused', async () => {
    const t = await kept();
    const admin = await agent(t, t.made.admin);
    const author = await agent(t, t.made.author);
    expect((await author.attempt('vantage_write', { writes: [{ address: 'scopes', text: TREE }] })).text).toContain('only whoever acts in the Organization room changes the scope tree');
    expect(await admin.call('vantage_write', { writes: [{ address: 'scopes', text: TREE }] })).toContain('scopes: 3 added, 0 changed, 0 removed');
    expect(await author.call('vantage_outline', { address: 'scopes' })).toContain('\n    payments  Payments  department  steward ada@example.com; facets moves-money');
    expect((await admin.attempt('vantage_patch', { edits: [{ address: 'scopes', old: '    parent: acme', new: '    parent: nowhere' }] })).text).toContain('scope payments names parent nowhere, which is not in the tree');
    expect((await admin.attempt('vantage_patch', { edits: [{ address: 'scopes', old: 'kind: organization', new: 'kind: organization\n    parent: checkout' }] })).text).toContain('is its own ancestor');
  });

  test("the space's owner sets its scope and an outsider may not; a removed scope leaves the space to the whole estate", async () => {
    const t = await kept();
    const admin = await agent(t, t.made.admin);
    const author = await agent(t, t.made.author);
    await admin.call('vantage_write', { writes: [{ address: 'scopes', text: TREE }] });
    expect((await (await agent(t, t.made.outsider)).attempt('vantage_patch', { edits: [{ address: 'scopes', old: 'workspaces: {}', new: 'workspaces:\n  beacon: acme' }] })).text).toContain('space beacon exists');
    expect(await author.call('vantage_patch', { edits: [{ address: 'scopes', old: 'workspaces: {}', new: 'workspaces:\n  beacon: checkout' }] })).toContain('beacon belongs to checkout');
    expect(await author.call('vantage_outline', { address: 'beacon' })).toContain('scope: checkout (team) < payments (department) < acme (organization)');
    // REST sets one space the same way.
    expect((await t.json('/api/v1/workspaces/beacon/scope', { method: 'PUT', headers: t.made.author, body: JSON.stringify({ scope: 'payments' }) })).body['status']).toBe('saved');
    expect((await t.json('/api/v1/scopes', { headers: t.made.author })).body).toMatchObject({ source: 'hub', workspaces: { beacon: 'payments' } });
    const text = TREE.replace(/  - id: payments[\s\S]*?parent: payments\n/, '');
    expect(await admin.call('vantage_write', { writes: [{ address: 'scopes', text }] })).toContain('2 removed');
    expect(await author.call('vantage_outline', { address: 'beacon' })).toContain('scope: none, so the whole estate');
  });
});

/** A catalog hub as the Orrery connector reads it: the core kinds, one service that is not a scope, and who leads each. */
function catalog(teamTitle: string): FetchLike {
  const ref = (blueprint: string, key: string) => [{ blueprint, key }];
  const entities: Record<string, unknown[]> = {
    organization: [{ blueprint: 'organization', key: 'acme', title: 'Acme', state: 'ok', fields: {}, relations: {} }],
    department: [{ blueprint: 'department', key: 'payments', title: 'Payments', state: 'ok', fields: { facets: ['moves-money'] }, relations: { organization: ref('organization', 'acme'), head: ref('person', 'ada@example.com') } }],
    team: [{ blueprint: 'team', key: 'checkout', title: teamTitle, state: 'ok', fields: {}, relations: { department: ref('department', 'payments'), lead: ref('person', 'grace@example.com') } }],
    program: [{ blueprint: 'program', key: 'beacon', title: 'Beacon', state: 'ok', fields: {}, relations: { team: ref('team', 'checkout') } }],
    sw_service: [{ blueprint: 'sw_service', key: 'beacon-api', title: 'Beacon API', state: 'ok', fields: {}, relations: { program: ref('program', 'beacon') } }],
  };
  return async (input) => {
    const url = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url);
    const json = (body: unknown) => new Response(JSON.stringify(body), { headers: { 'content-type': 'application/json' } });
    if (url.pathname === '/v1/whoami') return json({ web: 'https://catalog.example.com' });
    if (url.pathname.startsWith('/v1/blueprints/')) return json({ fields: {} });
    const list = entities[url.searchParams.get('blueprint') ?? ''] ?? [];
    return json({ entities: list, total: list.length, limit: 200, offset: 0 });
  };
}

const CONFIG = OrreryConfigSchema.parse({
  url: 'https://catalog.example.com',
  token: 'catalog-token',
  blueprints: ['organization', 'department', 'team', 'program', 'sw_service'],
  parentRelation: { department: 'organization', team: ['parent', 'department'], program: ['parent', 'team'], sw_service: 'program' },
  alerts: false,
});

const SETTING = `source: catalog
catalog:
  connector: platform/catalog
  steward: { department: head, team: lead, program: team }
`;

/** Read the catalog with the checkout team under a title, and ingest what it gives into the platform space's catalog connector. */
async function ingest(t: TestApp, org: string, teamTitle: string): Promise<void> {
  const ctx = { config: CONFIG, secrets: async () => 'test-token', log: memoryLogger(), now: () => new Date('2026-11-01T00:00:00Z'), signal: new AbortController().signal, fetch: catalog(teamTitle) };
  const batches: Batch[] = [];
  for await (const b of orreryConnector.discover(ctx)) batches.push(b);
  const ws = (await workspaceBySlug(t.ctx.db, org, 'platform'))!;
  const source = (await connectorIn(t.ctx.db, ws.id, 'catalog'))!;
  for (const batch of batches) await ingestBatch(t.ctx, { source, batch, trigger: 'push', startedAt: new Date(), jobId: null, who: 'test' });
}

/** An admin, the Platform and Beacon spaces, and a catalog connector read once with its team named Checkout. */
const fromCatalog = world(async (t) => {
  const me = await t.bearer('ada', { admin: true });
  const admin = await agent(t, me.headers);
  await admin.call('vantage_tool', { tool: 'vantage_workspaces', arguments: { action: 'create', name: 'Platform' } });
  await admin.call('vantage_tool', { tool: 'vantage_workspaces', arguments: { action: 'create', name: 'Beacon' } });
  expect((await t.json('/api/v1/workspaces/platform/connectors', { method: 'POST', headers: me.headers, body: JSON.stringify({ name: 'Catalog', slug: 'catalog', connector: 'push', clientId: 'client-catalog' }) })).status).toBe(201);
  await ingest(t, me.principal.orgId, 'Checkout');
  return { admin: me.headers, org: me.principal.orgId };
});

describe('scopes read from the catalog', () => {
  test('naming the catalog fills the tree from the core kinds; the hub refuses an edit to the copy, and still takes a space scope', async () => {
    const t = await fromCatalog();
    const admin = await agent(t, t.made.admin);
    expect(await admin.call('vantage_write', { writes: [{ address: 'scopes', text: SETTING }] })).toContain('the tree now comes from platform/catalog: 4 scopes');
    const outline = await admin.call('vantage_outline', { address: 'scopes' });
    expect(outline).toContain('\n    department:payments  Payments  department  steward person:ada@example.com; facets moves-money');
    expect(outline).toContain('\n        program:beacon  Beacon  program  steward team:checkout');
    expect(outline).not.toContain('sw_service');
    expect((await admin.attempt('vantage_patch', { edits: [{ address: 'scopes', old: 'name: Checkout', new: 'name: Tills' }] })).text).toContain('the hub refuses edits to its copy');
    expect(await admin.call('vantage_patch', { edits: [{ address: 'scopes', op: 'set', path: 'workspaces.beacon', value: 'program:beacon' }] })).toContain('beacon belongs to program:beacon');
  });

  test("the connector's next run moves the copy, and leaving the catalog keeps its copy for authors to keep", async () => {
    const t = await fromCatalog();
    const admin = await agent(t, t.made.admin);
    await admin.call('vantage_write', { writes: [{ address: 'scopes', text: SETTING }] });
    await ingest(t, t.made.org, 'Tills');
    expect(await admin.call('vantage_outline', { address: 'scopes' })).toContain('team:checkout  Tills  team');
    expect((await admin.attempt('vantage_patch', { edits: [{ address: 'scopes', old: 'source: catalog', new: 'source: hub' }] })).text).toContain('catalog: is for source: catalog');
    const text = (await admin.call('vantage_read', { addresses: ['scopes'] })).replace(/^=== .*\n/, '').replace(/catalog:\n(  .*\n)+/, '').replace('source: catalog', 'source: hub');
    expect(await admin.call('vantage_write', { writes: [{ address: 'scopes', text }] })).toContain('the tree is kept in the hub now');
    expect(await admin.call('vantage_patch', { edits: [{ address: 'scopes', old: 'name: Tills', new: 'name: Checkout' }] })).toContain('1 changed');
  });
});
