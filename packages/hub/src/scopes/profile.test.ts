/** A scope carries its profile, kept in the hub or read from the catalog, and an empty field shows its nearest ancestor's, save the description, which is only ever the scope's own (VAN-3017). */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { memoryLogger, orreryConnector, OrreryConfigSchema, type FetchLike } from '@vantage/connectors';
import { testApp, type TestApp } from '../testing.ts';
import { agent, type Agent } from '../mcp/testing.ts';
import { ingestBatch } from '../sources/ingest.ts';
import { connectorIn } from '../sources/repo.ts';
import { workspaceBySlug } from '../authz.ts';

const TREE = `source: hub
profile: [description, mission]
scopes:
  - id: acme
    name: Acme
    kind: organization
    profile:
      description: Acme sells tools.
      mission: Every tool works the first time.
  - id: payments
    name: Payments
    kind: department
    parent: acme
    profile:
      description: Payments moves money in and out.
  - id: checkout
    name: Checkout
    kind: team
    parent: payments
  - id: program:ledger
    name: Ledger program
    kind: program
    parent: acme
    profile:
      mission: The books always balance.
  - id: program:quiet
    name: Quiet program
    kind: program
workspaces:
  beacon: checkout
  ledger: { owner: checkout, program: "program:ledger" }
  quiet: { owner: checkout, program: "program:quiet" }
`;

describe('a profile kept in the hub', () => {
  let t: TestApp;
  let admin: Agent;
  let author: Agent;
  let headers: Record<string, string> = {};
  beforeAll(async () => {
    t = await testApp();
    const me = await t.bearer('ada', { admin: true });
    headers = me.headers;
    admin = await agent(t, me.headers);
    author = await agent(t, (await t.bearer('bob')).headers);
    for (const name of ['Beacon', 'Ledger', 'Quiet']) await admin.call('vantage_tool', { tool: 'vantage_workspaces', arguments: { action: 'create', name } });
    expect(await admin.call('vantage_write', { writes: [{ address: 'scopes', text: TREE }] })).toContain('profile fields: description, mission');
  }, 30_000);
  afterAll(async () => {
    await t.ctx.db.close();
  });

  test('a scope reads its own fields, an empty one shows the nearest ancestor that states it, and a description is never inherited', async () => {
    const checkout = await admin.call('vantage_read', { addresses: ['scopes/checkout'] });
    expect(checkout).toContain('scope: checkout\nname: Checkout\nkind: team\nabove:\n  - payments\n  - acme\n');
    expect(checkout).toContain('workspaces:\n  - beacon\n');
    expect(checkout).not.toContain('## Description');
    expect(checkout).not.toContain('Payments moves money in and out.');
    expect(checkout).toContain('## Mission\n\nEvery tool works the first time.\n\nInherited from acme.\n');
    const payments = await author.call('vantage_read', { addresses: ['scopes/payments#description'] });
    expect(payments).toContain('Payments moves money in and out.');
    expect(payments).not.toContain('Inherited');
    expect(await author.call('vantage_outline', { address: 'scopes/checkout' })).toContain('profile: mission (from acme, 32 chars)');
  });

  test("the workspace's outline and page show its scope's profile", async () => {
    expect(await admin.call('vantage_outline', { address: 'beacon' })).toContain('profile: mission (from acme, 32 chars); vantage_read scopes/checkout');
    const page = await t.app.request('/w/beacon', { headers });
    const html = await page.text();
    expect(html).toContain('Belongs to <b>Checkout</b>, a team in Payments, in Acme');
    // Neither the department's description nor the organization's heads a team's workspace.
    expect(html).toMatch(/<h1 class="l">Beacon<\/h1>(?!<p>)/);
    expect(html).not.toContain('Payments moves money in and out.');
    expect(html).not.toContain('Acme sells tools.');
    expect(html).toContain('<dt>Mission</dt><dd>Every tool works the first time.<span class="inherited">Inherited from Acme</span></dd>');
    expect(html).not.toContain('<div class="ws-scopes">');
    expect(html).not.toContain('aria-label="Program"');
  });

  test("a workspace that serves a program shows the program's profile beside its owner's, each labeled", async () => {
    expect(await admin.call('vantage_outline', { address: 'ledger' })).toContain('program profile: mission (own, 25 chars); vantage_read scopes/program:ledger');
    const html = await (await t.app.request('/w/ledger', { headers })).text();
    expect(html).toContain('<div class="ws-scopes"><section class="ws-scope" aria-label="Scope"><p>Belongs to <b>Checkout</b>, a team in Payments, in Acme</p>');
    // The organization's description never stands in for the program's.
    expect(html).not.toContain('Acme sells tools.');
    expect(html).toContain('<section class="ws-scope" aria-label="Program"><p>Serves <b>Ledger program</b>, a program in Acme</p><dl class="ws-profile"><div><dt>Mission</dt><dd>The books always balance.</dd></div></dl></section></div>');
  });

  test('a program with no profile here or above shows its name and no fields', async () => {
    const html = await (await t.app.request('/w/quiet', { headers })).text();
    expect(html).toContain('<dt>Mission</dt><dd>Every tool works the first time.<span class="inherited">Inherited from Acme</span></dd>');
    expect(html).toContain('<section class="ws-scope" aria-label="Program"><p>Serves <b>Quiet program</b>, a program</p></section></div>');
  });

  test('a field the estate does not name is refused, only an admin names the fields, and a scope address is read-only', async () => {
    expect((await admin.attempt('vantage_patch', { edits: [{ address: 'scopes', old: '      description: Payments moves money in and out.', new: '      description: Payments moves money in and out.\n      north_star: Paid on time.' }] })).text).toContain('scope payments states profile field north_star, which the estate does not name');
    expect((await author.attempt('vantage_patch', { edits: [{ address: 'scopes', old: '  - mission', new: '  - mission\n  - north_star' }] })).text).toContain('only an admin changes the profile fields a scope carries');
    expect((await admin.attempt('vantage_write', { writes: [{ address: 'scopes/checkout', text: '---\nscope: checkout\n---\n' }] })).text).toContain('scopes/checkout is read-only');
  });

  test('a scope that states a field gives up the inherited one', async () => {
    await admin.call('vantage_patch', { edits: [{ address: 'scopes', old: '    parent: payments\n', new: '    parent: payments\n    profile:\n      mission: Every basket checks out.\n' }] });
    const checkout = await author.call('vantage_read', { addresses: ['scopes/checkout'] });
    expect(checkout).toContain('## Mission\n\nEvery basket checks out.\n');
    expect(checkout).not.toContain('Inherited from acme');
  });
});

/** A catalog whose organization states a mission, whose department states a description, and whose team states neither. */
const catalog: FetchLike = async (input) => {
  const ref = (blueprint: string, key: string) => [{ blueprint, key }];
  const entities: Record<string, unknown[]> = {
    organization: [{ blueprint: 'organization', key: 'acme', title: 'Acme', state: 'ok', fields: { mission: 'Every tool works the first time.' }, relations: {} }],
    department: [{ blueprint: 'department', key: 'payments', title: 'Payments', state: 'ok', fields: { description: 'Payments moves money in and out.' }, relations: { organization: ref('organization', 'acme') } }],
    team: [{ blueprint: 'team', key: 'checkout', title: 'Checkout', state: 'ok', fields: {}, relations: { department: ref('department', 'payments') } }],
  };
  const url = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url);
  const json = (body: unknown) => new Response(JSON.stringify(body), { headers: { 'content-type': 'application/json' } });
  if (url.pathname === '/v1/whoami') return json({ web: 'https://catalog.example.com' });
  if (url.pathname.startsWith('/v1/blueprints/')) return json({ fields: {} });
  const list = entities[url.searchParams.get('blueprint') ?? ''] ?? [];
  return json({ entities: list, total: list.length, limit: 200, offset: 0 });
};

const CONFIG = OrreryConfigSchema.parse({ url: 'https://catalog.example.com', token: 'catalog-token', blueprints: ['organization', 'department', 'team'], parentRelation: { department: 'organization', team: 'department' }, alerts: false });

describe('a profile read from the catalog', () => {
  let t: TestApp;
  let admin: Agent;
  beforeAll(async () => {
    t = await testApp();
    const me = await t.bearer('ada', { admin: true });
    admin = await agent(t, me.headers);
    await admin.call('vantage_tool', { tool: 'vantage_workspaces', arguments: { action: 'create', name: 'Platform' } });
    expect((await t.json('/api/v1/workspaces/platform/connectors', { method: 'POST', headers: me.headers, body: JSON.stringify({ name: 'Catalog', slug: 'catalog', connector: 'push', clientId: 'client-catalog' }) })).status).toBe(201);
    const source = (await connectorIn(t.ctx.db, (await workspaceBySlug(t.ctx.db, me.principal.orgId, 'platform'))!.id, 'catalog'))!;
    const ctx = { config: CONFIG, secrets: async () => 'test-token', log: memoryLogger(), now: () => new Date('2026-11-01T00:00:00Z'), signal: new AbortController().signal, fetch: catalog };
    for await (const batch of orreryConnector.discover(ctx)) await ingestBatch(t.ctx, { source, batch, trigger: 'push', startedAt: new Date(), jobId: null, who: 'test' });
  }, 30_000);
  afterAll(async () => {
    await t.ctx.db.close();
  });

  test('the copy keeps the fields the setting names; a field no entry has is left out; an edit to a value is refused', async () => {
    expect(await admin.call('vantage_write', { writes: [{ address: 'scopes', text: 'source: catalog\nprofile: [description, mission, north_star]\ncatalog:\n  connector: platform/catalog\n' }] })).toContain('the tree now comes from platform/catalog: 3 scopes');
    const team = await admin.call('vantage_read', { addresses: ['scopes/team:checkout'] });
    expect(team).not.toContain('## Description');
    expect(await admin.call('vantage_read', { addresses: ['scopes/department:payments'] })).toContain('## Description\n\nPayments moves money in and out.\n');
    expect(team).toContain('## Mission\n\nEvery tool works the first time.\n\nInherited from organization:acme.');
    expect(team).not.toContain('North star');
    expect(await admin.call('vantage_read', { addresses: ['scopes#scopes.department:payments'] })).toContain('profile:\n      description: Payments moves money in and out.');
    expect((await admin.attempt('vantage_patch', { edits: [{ address: 'scopes', old: 'description: Payments moves money in and out.', new: 'description: Money.' }] })).text).toContain('the hub refuses edits to its copy');
  });

  test('a field the setting drops leaves the copy when it is read again', async () => {
    expect(await admin.call('vantage_patch', { edits: [{ address: 'scopes', old: '  - mission\n', new: '' }] })).toContain('read again from platform/catalog: 3 scopes');
    const payments = await admin.call('vantage_read', { addresses: ['scopes/department:payments'] });
    expect(payments).toContain('## Description');
    expect(payments).not.toContain('Mission');
  });
});

describe('the connector that feeds the tree', () => {
  test('is served a config that keeps each scope kind\'s facets and profile fields; another connector is served its own', async () => {
    const t = await testApp({ connectors: [orreryConnector] });
    const me = await t.bearer('ada', { admin: true });
    const admin = await agent(t, me.headers);
    await admin.call('vantage_tool', { tool: 'vantage_workspaces', arguments: { action: 'create', name: 'Platform' } });
    const make = async (slug: string, clientId: string): Promise<string> => {
      const r = await t.json('/api/v1/workspaces/platform/connectors', { method: 'POST', headers: me.headers, body: JSON.stringify({ name: slug, slug, connector: 'orrery', clientId, config: { url: 'https://catalog.example.com', token: 'catalog-token', blueprints: ['team', 'program'], facts: { program: ['lifecycle'] } } }) });
      expect(r.status, JSON.stringify(r.body)).toBe(201);
      return String(r.body['id']);
    };
    const home = await make('home', 'client-home');
    const other = await make('other', 'client-other');
    await admin.call('vantage_write', { writes: [{ address: 'scopes', text: 'source: catalog\nprofile: [description]\ncatalog:\n  connector: platform/home\n  kinds: [team, program]\n' }] });
    const served = await t.json(`/api/v1/connector/${home}`, { headers: await t.connector('client-home') });
    expect((served.body['config'] as { facts: Record<string, string[]> }).facts).toEqual({ program: ['lifecycle', 'facets', 'description'] });
    const own = await t.json(`/api/v1/connector/${other}`, { headers: await t.connector('client-other') });
    expect((own.body['config'] as { facts: Record<string, string[]> }).facts).toEqual({ program: ['lifecycle'] });
    await t.ctx.db.close();
  }, 30_000);
});
