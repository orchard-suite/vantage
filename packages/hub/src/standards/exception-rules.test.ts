/** An exception may name the rules of its line it bends; none bends them all (VAN-3020). */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { stringify } from 'yaml';
import { testApp, type TestApp } from '../testing.ts';
import { agent, type Agent } from '../mcp/testing.ts';
import { TOOL_DOOR } from '@vantage/mcp';
import { DEFAULT_ORG } from '../auth/authenticate.ts';
import { dayOf } from '../day.ts';

const TREE = `source: hub
scopes:
  - id: acme
    name: Acme
    kind: organization
    steward: dee@example.com
workspaces:
  org: acme
`;

const PRIVATE = 'azure-policy.azure.storage-private';
const TLS = 'azure-policy.azure.storage-tls';
const PACKS = `packs:\n  acme:\n    - pack: azure-policy\n      origin: source\n      source: azure_policy\n`;

const plus = (days: number): string => new Date(Date.parse(`${dayOf()}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);

function ask(rules?: string[]): string {
  return `---\n${stringify({ line: 'ORG-2001', ...(rules ? { rules } : {}), covers: { scope: 'acme', things: ['cloud:/accounts/acme/stores/logs'] }, safeguard: 'The store sits behind a private endpoint.', ends: plus(30) }, { lineWidth: 0 })}---\n\nThe log shipper needs a public read for a month.\n`;
}

interface Listed {
  number: number;
  rules: string[];
  staleRules: string[];
  line: { checkedBy: string[] };
}

describe('the rules an exception bends', () => {
  let t: TestApp;
  let admin: Agent;
  let bob: Agent;
  let dee: Agent;
  const read = (address: string): Promise<string> => admin.call('vantage_read', { addresses: [address] });
  const inForce = async (): Promise<Listed[]> => (await t.json('/api/v1/exceptions?inForce=true', { headers: (await t.bearer('ada', { admin: true })).headers })).body['exceptions'] as Listed[];
  const one = async (n: number): Promise<Listed> => (await inForce()).find((e) => e.number === n)!;

  beforeAll(async () => {
    t = await testApp();
    admin = await agent(t, (await t.bearer('ada', { admin: true })).headers);
    bob = await agent(t, (await t.bearer('bob')).headers);
    dee = await agent(t, (await t.bearer('dee')).headers);
    await admin.call('vantage_tool', { tool: 'vantage_workspaces', arguments: { action: 'create', name: 'Org' } });
    await admin.call('vantage_tool', { tool: 'vantage_registries', arguments: { action: 'create', workspace: 'org', prefix: 'ORG', name: 'Org decisions' } });
    const ws = (await t.ctx.db.query<{ id: string }>("select id from workspaces where slug = 'org'"))[0]!.id;
    for (const who of ['bob', 'dee']) {
      const user = (await t.ctx.db.query<{ id: string }>('select id from users where email = $1', [`${who}@example.com`]))[0]!.id;
      await t.ctx.db.query('insert into grants (id, org_id, workspace_id, role, subject_kind, subject_id) values ($1, $2, $3, $4, $5, $6)', [`g-${who}`, DEFAULT_ORG, ws, 'author', 'user', user]);
    }
    await admin.call('vantage_write', { writes: [{ address: 'scopes', text: TREE }, { address: 'org/checks', text: 'title: Standard checks\nkind: { prefix: SC, name: Standard checks, base: work-item }\nviews: []\n' }] });
    await admin.call('vantage_patch', { edits: [{ address: 'standard', old: 'packs: {}\n', new: PACKS }, { address: 'standard', old: 'clash: hold', new: 'clash: hold\nchecks: SC' }] });
    const position = { line: 'No store is open to the internet.', binding: 'must', binds: ['systems'], checked_by: [PRIVATE, TLS] };
    const header = { title: 'Stores stay private', status: 'accepted', category: 2, decided: '2026-11-01', deciders: ['maintainers@example.com'], position };
    await admin.call('vantage_write', { writes: [{ address: 'ORG', text: `---\n${stringify(header, { lineWidth: 0 })}---\n\n## Context\n\nWhy.\n\n## Decision\n\nWhat.\n\n## Consequences\n\nWhat follows.\n` }] });
  }, 30_000);
  afterAll(async () => {
    await t.ctx.db.close();
  });

  test("a rule its line's checked_by does not list is refused, and a listed one is kept", async () => {
    const refused = await bob.attempt('vantage_write', { writes: [{ address: 'exceptions', text: ask(['azure-policy.azure.storage-https']) }] });
    expect(refused.text).toContain(`rules: ORG-2001 is not checked by azure-policy.azure.storage-https; an exception bends only rules its line's checked_by lists (${PRIVATE}, ${TLS})`);
    expect(await bob.call('vantage_write', { writes: [{ address: 'exceptions', text: ask([PRIVATE]) }] })).toContain(`asked for exceptions/1: ORG-2001 on ${PRIVATE} in acme`);
    expect(await read('exceptions/1')).toContain(`line: ORG-2001\nrules:\n  - ${PRIVATE}\n`);
    // A change of terms is held to the same list.
    expect((await bob.attempt('vantage_patch', { edits: [{ address: 'exceptions/1', old: `  - ${PRIVATE}`, new: '  - azure-policy.azure.storage-https' }] })).text).toContain('is not checked by azure-policy.azure.storage-https');
    expect(await dee.call('vantage_patch', { edits: [{ address: 'exceptions/1', old: 'state: requested', new: 'state: granted' }] })).toContain('granted exceptions/1');
  });

  test('with no rules it bends every rule of the line, and the list says which', async () => {
    await bob.call('vantage_write', { writes: [{ address: 'exceptions', text: ask() }] });
    await dee.call('vantage_patch', { edits: [{ address: 'exceptions/2', old: 'state: requested', new: 'state: granted' }] });
    expect(await one(1)).toEqual(expect.objectContaining({ rules: [PRIVATE], staleRules: [] }));
    expect(await one(2)).toEqual(expect.objectContaining({ rules: [], staleRules: [], line: expect.objectContaining({ checkedBy: [PRIVATE, TLS] }) }));
    expect(await read('standard/acme')).toContain(`things cloud:/accounts/acme/stores/logs, rules ${PRIVATE}, until`);
    expect(await admin.call('vantage_outline', { address: 'exceptions' })).toContain(`exceptions/1  granted  ORG-2001 on ${PRIVATE} in acme`);
  });

  test('an import takes rules, refuses a stranger, and a second import brings them up to date', async () => {
    const entry = { store: 'policy', ref: 'exemption/logs-public', line: 'ORG-2001', scope: 'acme', reason: 'The shipper reads it.', safeguard: 'A private endpoint.', owner: 'dee@example.com', ends: plus(20) };
    expect(await admin.call(TOOL_DOOR, { tool: 'vantage_exceptions_import', arguments: { entries: [{ ...entry, ref: 'bad', rules: ['azure-policy.azure.nope'] }] } })).toContain('not imported: rules: ORG-2001 is not checked by azure-policy.azure.nope');
    expect(await admin.call(TOOL_DOOR, { tool: 'vantage_exceptions_import', arguments: { entries: [{ ...entry, rules: [TLS] }] } })).toContain(`-> granted: ORG-2001 on ${TLS} in acme`);
    expect(await admin.call(TOOL_DOOR, { tool: 'vantage_exceptions_import', arguments: { entries: [{ ...entry, rules: [TLS] }] } })).toContain('Imported 0 exceptions; 1 already here');
    const again = await admin.call(TOOL_DOOR, { tool: 'vantage_exceptions_import', arguments: { entries: [{ ...entry, rules: [PRIVATE, TLS] }] } });
    expect(again).toContain('set the rules of 1 already here');
    expect(again).toContain(`exceptions/3 bends ${PRIVATE}, ${TLS}`);
    expect((await one(3)).rules).toEqual([PRIVATE, TLS]);
  });

  test("a rule the line drops stays named, shows as stale, bends nowhere, and its steward is asked to set it right", async () => {
    await admin.call('vantage_patch', { edits: [{ address: 'ORG-2001', old: `    - ${PRIVATE}\n`, new: '' }] });
    expect(await one(1)).toEqual(expect.objectContaining({ rules: [PRIVATE], staleRules: [PRIVATE] }));
    expect(await one(2)).toEqual(expect.objectContaining({ rules: [], staleRules: [] }));
    expect(await read('exceptions/1')).toContain(`stale_rules:\n  - ${PRIVATE}\n`);
    expect(await admin.call('vantage_outline', { address: 'exceptions' })).toContain(`ORG-2001 on ${PRIVATE} (${PRIVATE} no longer checks the line) in acme`);
    const checks = await admin.call('vantage_outline', { address: 'SC' });
    expect(checks).toContain(`Set exceptions/1 right: ORG-2001 is no longer checked by ${PRIVATE}`);
    expect(checks).toContain(`Set exceptions/3 right: ORG-2001 is no longer checked by ${PRIVATE}`);
    expect(checks).not.toContain('Set exceptions/2 right');
  });

  test('the exception page names its rules and marks a stale one', async () => {
    const me = await t.bearer('ada', { admin: true });
    const html = await (await t.app.request('/w/org/standard/exceptions/1', { headers: me.headers })).text();
    expect(html).toContain(`<dt>Rules</dt><dd><code>${PRIVATE}</code> <span class="pill bad">No longer checks the line</span></dd>`);
    const all = await (await t.app.request('/w/org/standard/exceptions/2', { headers: me.headers })).text();
    expect(all).toContain('<dt>Rules</dt><dd>Every rule that checks the line</dd>');
  });
});
