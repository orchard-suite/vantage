/** A scope carries its profile, kept in the hub or read from the catalog, and an empty field shows its nearest ancestor's, save the description, which is only ever the scope's own (VAN-3017). */
import { describe, expect, test } from 'bun:test';
import { memoryLogger, orreryConnector, OrreryConfigSchema, type FetchLike } from '@vantage/connectors';
import { bare, world } from '../testing.ts';
import { agent } from '../mcp/testing.ts';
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

/** An admin, an author, the Beacon, Ledger, and Quiet spaces, and the tree above written by the admin. */
const kept = world(async (t) => {
  const me = await t.bearer('ada', { admin: true });
  const admin = await agent(t, me.headers);
  for (const name of ['Beacon', 'Ledger', 'Quiet']) await admin.call('vantage_tool', { tool: 'vantage_workspaces', arguments: { action: 'create', name } });
  expect(await admin.call('vantage_write', { writes: [{ address: 'scopes', text: TREE }] })).toContain('profile fields: description, mission');
  return { admin: me.headers, author: (await t.bearer('grace')).headers };
});

describe('a profile kept in the hub', () => {
  test('a scope reads its own fields, an empty one shows the nearest ancestor that states it, a description is never inherited, and stating a field gives up the inherited one', async () => {
    const t = await kept();
    const admin = await agent(t, t.made.admin);
    const author = await agent(t, t.made.author);
    const checkout = await admin.call('vantage_read', { addresses: ['scopes/checkout'] });
    expect(checkout).toContain('scope: checkout\nname: Checkout\nkind: team\nabove:\n  - payments\n  - acme\n');
    expect(checkout).not.toContain('Payments moves money in and out.');
    expect(checkout).toContain('## Mission\n\nEvery tool works the first time.\n\nInherited from acme.\n');
    const payments = await author.call('vantage_read', { addresses: ['scopes/payments#description'] });
    expect(payments).toContain('Payments moves money in and out.');
    expect(payments).not.toContain('Inherited');
    await admin.call('vantage_patch', { edits: [{ address: 'scopes', old: '    parent: payments\n', new: '    parent: payments\n    profile:\n      mission: Every basket checks out.\n' }] });
    const stated = await author.call('vantage_read', { addresses: ['scopes/checkout'] });
    expect(stated).toContain('## Mission\n\nEvery basket checks out.\n');
    expect(stated).not.toContain('Inherited from acme');
  });

  test('a field the estate does not name is refused, only an admin names the fields, and a scope address is read-only', async () => {
    const t = await kept();
    const admin = await agent(t, t.made.admin);
    const author = await agent(t, t.made.author);
    expect((await admin.attempt('vantage_patch', { edits: [{ address: 'scopes', old: '      description: Payments moves money in and out.', new: '      description: Payments moves money in and out.\n      north_star: Paid on time.' }] })).text).toContain('scope payments states profile field north_star, which the estate does not name');
    expect((await author.attempt('vantage_patch', { edits: [{ address: 'scopes', old: '  - mission', new: '  - mission\n  - north_star' }] })).text).toContain('only whoever acts in the Organization room changes the profile fields a scope carries');
    expect((await admin.attempt('vantage_write', { writes: [{ address: 'scopes/checkout', text: '---\nscope: checkout\n---\n' }] })).text).toContain('scopes/checkout is read-only');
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

/** An admin, the Platform space, and a push connector the catalog above was read into once. */
const fromCatalog = world(async (t) => {
  const me = await t.bearer('ada', { admin: true });
  await (await agent(t, me.headers)).call('vantage_tool', { tool: 'vantage_workspaces', arguments: { action: 'create', name: 'Platform' } });
  expect((await t.json('/api/v1/workspaces/platform/connectors', { method: 'POST', headers: me.headers, body: JSON.stringify({ name: 'Catalog', slug: 'catalog', connector: 'push', clientId: 'client-catalog' }) })).status).toBe(201);
  const source = (await connectorIn(t.ctx.db, (await workspaceBySlug(t.ctx.db, me.principal.orgId, 'platform'))!.id, 'catalog'))!;
  const ctx = { config: CONFIG, secrets: async () => 'test-token', log: memoryLogger(), now: () => new Date('2026-11-01T00:00:00Z'), signal: new AbortController().signal, fetch: catalog };
  for await (const batch of orreryConnector.discover(ctx)) await ingestBatch(t.ctx, { source, batch, trigger: 'push', startedAt: new Date(), jobId: null, who: 'test' });
  return { admin: me.headers };
});

describe('a profile read from the catalog', () => {
  test('the copy keeps the fields the setting names and refuses an edit to a value; a field the setting drops leaves the copy when it is read again', async () => {
    const t = await fromCatalog();
    const admin = await agent(t, t.made.admin);
    expect(await admin.call('vantage_write', { writes: [{ address: 'scopes', text: 'source: catalog\nprofile: [description, mission, north_star]\ncatalog:\n  connector: platform/catalog\n' }] })).toContain('the tree now comes from platform/catalog: 3 scopes');
    const team = await admin.call('vantage_read', { addresses: ['scopes/team:checkout'] });
    expect(team).not.toContain('## Description');
    expect(team).toContain('## Mission\n\nEvery tool works the first time.\n\nInherited from organization:acme.');
    expect(team).not.toContain('North star');
    expect(await admin.call('vantage_read', { addresses: ['scopes/department:payments'] })).toContain('## Description\n\nPayments moves money in and out.\n');
    expect((await admin.attempt('vantage_patch', { edits: [{ address: 'scopes', old: 'description: Payments moves money in and out.', new: 'description: Money.' }] })).text).toContain('the hub refuses edits to its copy');

    expect(await admin.call('vantage_patch', { edits: [{ address: 'scopes', old: '  - mission\n', new: '' }] })).toContain('read again from platform/catalog: 3 scopes');
    const payments = await admin.call('vantage_read', { addresses: ['scopes/department:payments'] });
    expect(payments).toContain('## Description');
    expect(payments).not.toContain('Mission');
  });
});

describe('the connector that feeds the tree', () => {
  test('is served a config that keeps each scope kind\'s facets and profile fields; another connector is served its own', async () => {
    const t = await bare({ connectors: [orreryConnector] });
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
  });
});
