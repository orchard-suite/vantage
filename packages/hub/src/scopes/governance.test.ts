/** Governance the hub keeps (VAN-3091): domains and rules_from as events, a dry run that names what moves, undo in one act, and the screen (VAN-3092). */
import { describe, expect, test } from 'bun:test';
import { stringify } from 'yaml';
import { pageModel, testUser, world, type TestApp } from '../testing.ts';
import { person } from '../mcp/testing.ts';
import { fold, moving, undoOf, type GovernanceEvent } from './governance.ts';
import { parseScopesText } from './text.ts';
import { reachText } from '../standards/reach.ts';
import type { Scope } from './repo.ts';
import { ASK } from '../decisions/test-kit.ts';

const TREE = `source: hub
scopes:
  - id: acme
    name: Acme
    kind: organization
    steward: owner@example.com
    topics:
      platform: { owner: platform, steward: builder@example.com, applies: when you build on or change the cloud platform }
  - id: platform
    name: Platform
    kind: department
    parent: acme
    steward: builder@example.com
  - id: finance
    name: Finance
    kind: department
    parent: acme
    steward: grace@example.com
  - id: technology
    name: Technology
    kind: department
    parent: finance
    steward: steward@example.com
workspaces:
  plat: platform
  fin: finance
  tech: technology
`;

function record(title: string, line: string, opts: { topic?: string; status?: string } = {}): string {
  const position = { line, binding: 'must', binds: ['people'], ...(opts.topic ? { topic: opts.topic } : {}) };
  return `---\n${stringify({ title, status: opts.status ?? 'accepted', category: 2, decided: '2026-11-01', deciders: ['maintainers@example.com'], said: ['Decide it as written.'], ask: ASK, position }, { lineWidth: 0 })}---\n\n## Context\n\nWhy.\n\n## Decision\n\nWhat.\n\n## Consequences\n\nWhat follows.\n`;
}

/** Plat, Fin, and Tech, each with a registry, under the tree; one accepted line in Plat's domain and one house line in Fin; the technology steward, a stranger, and an org reader. */
const governed = world(async (t) => {
  const ada = (await t.bearer('ada', { admin: true })).headers;
  const admin = await person(t, ada);
  for (const [name, prefix] of [['Plat', 'PLAT'], ['Fin', 'FIN'], ['Tech', 'TECH']] as const) {
    await admin.call('vantage_tool', { tool: 'vantage_workspaces', arguments: { action: 'create', name } });
    await admin.call('vantage_tool', { tool: 'vantage_registries', arguments: { action: 'create', workspace: name.toLowerCase(), prefix, name: `${name} decisions` } });
  }
  await admin.call('vantage_write', { writes: [{ address: 'scopes', text: TREE }] });
  await admin.call('vantage_write', {
    writes: [
      { address: 'PLAT', text: record('Deploy through the pipeline', 'Every workload deploys through the release pipeline.', { topic: 'platform' }) },
      { address: 'FIN', text: record('Expenses weekly', 'Finance files its expenses every week.') },
    ],
  });
  await testUser(t.ctx, 'reader', { reader: true });
  return { ada, steward: (await t.bearer('steward')).headers, stranger: (await t.bearer('stranger')).headers, reader: (await t.bearer('reader')).headers };
});

/** A fresh copy of the governed hub, with the admin's agent and two calls the tests share. */
async function hub() {
  const t = await governed();
  const admin = await person(t, t.made.ada);
  return {
    t,
    ada: t.made.ada,
    made: t.made,
    admin,
    read: (address: string): Promise<string> => admin.call('vantage_read', { addresses: [address] }),
    post: (path: string, headers: Record<string, string>, body: unknown) => t.json(`/api/v1/governance/domains/${path}`, { method: 'POST', headers, body: JSON.stringify(body) }),
  };
}

describe('governance the hub keeps', () => {
  test('a domain is grouped in the edition with who holds it and when it applies, ahead of the house lines', async () => {
    const { read } = await hub();
    const tech = await read('standard/technology');
    expect(tech).toContain('## Domain platform\n\nHanded out by acme to scope platform; steward builder@example.com. It applies when you build on or change the cloud platform.');
    expect(tech.indexOf('## Domain platform')).toBeLessThan(tech.indexOf('FIN-2001'));
    expect(tech).toContain('FIN-2001, from finance');
  });

  test('a dry run names the lines that move and keeps nothing; saving moves them; undo puts them back in one act', async () => {
    const { t, ada, admin, read, post } = await hub();
    const change = { changes: [{ what: 'rules_from', scope: 'technology', from: 'acme' }] };
    const dry = await post('changes', ada, { ...change, dry_run: true });
    expect(dry.status).toBe(200);
    expect(dry.body).toMatchObject({ status: 'dry run', changes: ['technology takes house lines from acme'] });
    expect(dry.body['moves']).toContainEqual(expect.objectContaining({ scope: 'technology', removed: ['FIN-2001'], added: [] }));
    expect(await read('standard/technology')).toContain('FIN-2001');

    const saved = await post('changes', ada, change);
    expect(saved.body['status']).toBe('saved');
    const tech = await read('standard/technology');
    expect(tech).not.toContain('FIN-2001, from');
    expect(tech).toContain('- removed FIN-2001');
    // The domain line still reaches from the scope that handed the domain out.
    expect(tech).toContain('PLAT-2001');
    expect(await read('scopes')).toContain('rules_from: acme');
    // Who reads a workspace still follows the parent.
    expect(await admin.call('vantage_outline', { address: 'scopes/technology' })).toContain('finance');

    const undone = await post('undo', ada, { batch: saved.body['batch'] });
    expect(undone.body['moves']).toContainEqual(expect.objectContaining({ scope: 'technology', added: ['FIN-2001'] }));
    expect(await read('standard/technology')).toContain('FIN-2001');
    const view = (await t.json('/api/v1/governance/domains', { headers: ada })).body as { history: { changes: string[]; undoes?: string }[] };
    expect(view.history[0]).toMatchObject({ undoes: saved.body['batch'], changes: ['technology takes house lines from its parent'] });
  });

  test('a steward changes their own scope; anyone else is refused; an org reader reads the screen and changes nothing', async () => {
    const { t, ada, post, made } = await hub();
    const { steward, stranger, reader } = made;
    const change = { changes: [{ what: 'rules_from', scope: 'technology', from: 'acme' }], dry_run: true };
    expect((await post('changes', steward, change)).body['status']).toBe('dry run');
    expect((await post('changes', steward, { changes: [{ what: 'rules_from', scope: 'finance', from: 'platform' }], dry_run: true })).status).toBe(403);
    expect((await post('changes', stranger, change)).status).toBe(403);
    expect((await post('changes', reader, change)).status).toBe(403);
    const screen = (await pageModel(t, '/admin/organization?tab=rules', reader, 'admin-organization')).view.rules!;
    expect(screen.scopes.flatMap((s) => s.hands.map((h) => h.applies))).toContain('Applies when you build on or change the cloud platform');
    expect(screen.scopes.filter((s) => s.governs)).toEqual([]);
    expect(screen.readOnly).toBe(true);
    expect((await pageModel(t, '/admin/organization?tab=rules', ada, 'admin-organization')).view.rules!.scopes.find((s) => s.id === 'technology')?.governs).toBe(true);
    expect((await t.app.request('/admin/organization', { headers: stranger })).status).toBe(403);
  });

  test('a loop of rules_from and parents is refused before anything moves', async () => {
    const { ada, post } = await hub();
    const r = await post('changes', ada, { changes: [{ what: 'rules_from', scope: 'finance', from: 'technology' }] });
    expect(r.status).toBe(400);
    expect(JSON.stringify(r.body)).toContain('that loop cannot build');
  });

  test('a proposed record says whom its line would bind, domain or house', async () => {
    const { admin } = await hub();
    await admin.call('vantage_write', { writes: [{ address: 'FIN', text: record('Receipts kept', 'Receipts are kept.', { status: 'proposed' }) }, { address: 'PLAT', text: record('Images scanned', 'Every image is scanned.', { status: 'proposed', topic: 'platform' }) }] });
    expect(await admin.call('vantage_outline', { address: 'PLAT-2002' })).toContain('reach if accepted: binds all of Acme, by the platform domain');
    expect(await admin.call('vantage_outline', { address: 'FIN-2002' })).toContain('reach if accepted: binds Finance and every scope below it, as a house line');
  });
});

describe('the governance fold', () => {
  const ev = (batch: string, change: GovernanceEvent['change'], undoes?: string): GovernanceEvent => ({ seq: 0, batch, at: new Date(0), by: 'a', surface: 'api', change, ...(undoes ? { undoes } : {}) });
  const events = [ev('b1', { what: 'topic', scope: 'acme', topic: 'data', grant: { owner: 'dept' } }), ev('b2', { what: 'rules_from', scope: 'tech', from: 'acme' }), ev('b2', { what: 'topic', scope: 'acme', topic: 'data', grant: null })];

  test('the last change to a key wins, and null takes it away', () => {
    const s = fold(events);
    expect(s.topics.get('acme')).toBeUndefined();
    expect(s.rulesFrom.get('tech')).toBe('acme');
  });

  test('undo sets back each key a batch touched to what it held before', () => {
    expect(undoOf(events, 'b2')).toEqual([{ what: 'rules_from', scope: 'tech', from: null }, { what: 'topic', scope: 'acme', topic: 'data', grant: { owner: 'dept' } }]);
    expect(undoOf(events, 'nope')).toEqual([]);
  });

  test('a change that sets what is already there moves nothing', () => {
    expect(moving(fold(events), [{ what: 'rules_from', scope: 'tech', from: 'acme' }])).toEqual([]);
  });

  test('catalog.topics is retired with a word on where topics live now', () => {
    expect(() => parseScopesText('source: catalog\ncatalog: { connector: org/catalog, topics: topics }\n')).toThrow('catalog.topics is retired');
  });

  test('a house line names the scopes that take house lines from its own', () => {
    const scope = (id: string, extra: Partial<Scope> = {}): Scope => ({ id, name: id, kind: 'team', facets: [], profile: {}, topics: {}, ...extra });
    const tree = [scope('acme'), scope('fin', { parent: 'acme' }), scope('tech', { parent: 'fin' }), scope('ops', { parent: 'acme', rulesFrom: 'fin' })];
    expect(reachText({ reach: { below: true, facets: [], paths: [] } }, { slug: 'f', scope: 'fin' }, tree)).toBe('binds fin and every scope below it, and ops, which takes house lines from it, as a house line');
    expect(reachText({ reach: { below: false, facets: [], paths: [] } }, { slug: 'f', scope: null }, tree)).toBe('binds the whole estate');
  });
});
