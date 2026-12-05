/** A workspace's audience comes from the scope tree, it carries one level, and it names its work kind (VAN-2015). */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { testApp, type TestApp, bootOf } from '../testing.ts';
import { agent, type Agent } from '../mcp/testing.ts';
import type { ObservedModel } from '@vantage/connectors';
import { audienceOf } from './access.ts';
import { scopesFromCatalog } from './catalog.ts';
import type { Scope } from './repo.ts';

const scope = (id: string, kind: string, extra: Partial<Scope> = {}): Scope => ({ id, name: id, kind, facets: [], profile: {}, topics: {}, ...extra });

const PLAIN: readonly Scope[] = [
  scope('acme', 'organization'),
  scope('ops', 'department', { parent: 'acme' }),
  scope('payments', 'department', { parent: 'ops' }),
  scope('checkout', 'team', { parent: 'payments', groups: ['checkout-people'] }),
  scope('ledger', 'team', { parent: 'payments', groups: ['ledger-people'] }),
  scope('fraud', 'department', { parent: 'payments' }),
  scope('fraud-team', 'team', { parent: 'fraud', groups: ['fraud-people'] }),
  scope('program:tills', 'program', { parent: 'checkout', steward: 'ledger' }),
  scope('program:tills-app', 'program', { parent: 'program:tills' }),
  scope('till-testers', 'team', { groups: ['till-testers'], serves: ['program:tills-app'] }),
  scope('till-builders', 'team', { parent: 'program:tills', groups: ['till-builders'] }),
];

describe('the audience rule', () => {
  const access = { viewers: ['department'], programs: ['program'] };
  const groups = (w: ReturnType<typeof audienceOf>): string[] => w.map((x) => `${x.role} ${x.subject.kind === 'team' ? x.subject.group : 'org'} (${x.via})`);

  test("the owner's teams author; the nearest department's subtree and the program's people read; the strongest role wins", () => {
    expect(groups(audienceOf(PLAIN, { scope: 'checkout', program: 'program:tills', level: 'internal' }, access))).toEqual([
      'author checkout-people (owner checkout)',
      'viewer fraud-people (department payments)',
      'viewer ledger-people (department payments)',
      'viewer till-builders (program program:tills)',
      'viewer till-testers (program program:tills)',
    ]);
  });

  test("a program's own team reads through the program alone, never as the owner's or the department's", () => {
    expect(groups(audienceOf(PLAIN, { scope: 'checkout', program: null, level: 'internal' }, access))).not.toContain('author till-builders (owner checkout)');
    expect(groups(audienceOf(PLAIN, { scope: 'payments', program: null, level: 'internal' }, access)).some((g) => g.includes('till-builders'))).toBe(false);
    expect(groups(audienceOf(PLAIN, { scope: 'checkout', program: null, level: 'internal' }, { viewers: ['department'] }))).toContain('author till-builders (owner checkout)');
  });

  test("a department owner authors through its own teams and stops at a department below it", () => {
    expect(groups(audienceOf(PLAIN, { scope: 'payments', program: null, level: 'internal' }, access))).toEqual([
      'author checkout-people (owner payments)',
      'author ledger-people (owner payments)',
      'viewer fraud-people (department payments)',
    ]);
  });

  test('restricted keeps only the owner; general opens it to the organization', () => {
    expect(groups(audienceOf(PLAIN, { scope: 'checkout', program: 'program:tills', level: 'restricted' }, access))).toEqual(['author checkout-people (owner checkout)']);
    expect(groups(audienceOf(PLAIN, { scope: 'acme', program: null, level: 'general' }, access))).toEqual(['viewer org (level general)']);
  });

  test('with no viewer kinds only the owner and the program read', () => {
    expect(groups(audienceOf(PLAIN, { scope: 'checkout', program: null, level: 'internal' }, { viewers: [], programs: ['program'] }))).toEqual(['author checkout-people (owner checkout)']);
  });
});

describe('the catalog names each team\'s group and the programs it serves', () => {
  const at = '2026-11-01T00:00:00Z';
  const entity = (source: string, id: string, type: string, name: string): ObservedModel['entities'][string] => ({ key: `c:${id}`, source, id, type, name, facts: {}, tags: [], firstObserved: at, observed: at, provenance: { source, sourceId: id, observed: at } });
  const relation = (from: string, to: string, label: string): ObservedModel['relations'][string] => ({ key: `c:${from}>${to}#${label}#`, source: 'c', from, to, label, tags: [label], firstObserved: at, observed: at, provenance: { source: 'c', sourceId: `${from}>${to}`, observed: at } });
  const model: ObservedModel = {
    entities: { 'c:team:checkout': entity('c', 'team:checkout', 'team', 'Checkout'), 'c:program:tills': entity('c', 'program:tills', 'program', 'Tills'), 'c:group:7f3a': entity('c', 'group:7f3a', 'group', 'Checkout People') },
    relations: { r1: relation('team:checkout', 'group:7f3a', 'group'), r2: relation('team:checkout', 'program:tills', 'develops') },
  };
  const setting = { connector: 'platform/catalog', kinds: ['team', 'program'], steward: {}, facets: 'facets', addresses: [], groups: { team: 'group' }, serves: { team: ['develops'] } };

  test("a group is named as the sign-in names it: the group's name, or the id in its key", () => {
    const [byName] = scopesFromCatalog(model, { ...setting, groupClaim: 'name' }, []);
    expect(byName!.groups).toEqual(['Checkout People']);
    expect(byName!.serves).toEqual(['program:tills']);
    expect(scopesFromCatalog(model, { ...setting, groupClaim: 'id' }, [])[0]!.groups).toEqual(['7f3a']);
  });
});

const TREE = `source: hub
access:
  viewers: [department]
  programs: [program]
scopes:
  - id: acme
    name: Acme
    kind: organization
  - id: payments
    name: Payments
    kind: department
    parent: acme
  - id: checkout
    name: Checkout
    kind: team
    parent: payments
    groups: [checkout-people]
  - id: ledger
    name: Ledger
    kind: team
    parent: payments
    groups: [ledger-people]
  - id: program:tills
    name: Tills
    kind: program
    parent: checkout
  - id: till-testers
    name: Till testers
    kind: team
    groups: [till-testers]
    serves: [program:tills]
workspaces: {}
`;

const KIND = 'title: Till work\nkind: { prefix: TW, name: Till work, base: work-item }\nviews: []\n';

describe('the hub keeps grants from the tree', () => {
  let t: TestApp;
  let admin: Agent;
  let owner: Agent;
  beforeAll(async () => {
    t = await testApp();
    admin = await agent(t, (await t.bearer('ada', { admin: true })).headers);
    owner = await agent(t, (await t.bearer('bob')).headers);
    await owner.call('vantage_workspaces', { action: 'create', name: 'Tills' });
    await owner.call('vantage_workspaces', { action: 'create', name: 'Vault' });
    await owner.call('vantage_write', { writes: [{ address: 'tills/till-work', text: KIND }] });
    await owner.call('vantage_write', { writes: [{ address: 'vault/keys', text: 'title: Keys\nviews: []\n' }] });
    await admin.call('vantage_write', { writes: [{ address: 'scopes', text: TREE }] });
  });
  afterAll(async () => {
    await t.ctx.db.close();
  });

  test('a workspace that names its place is shared with its owner, department, and program at once', async () => {
    const said = await owner.call('vantage_patch', { edits: [{ address: 'scopes', old: 'workspaces: {}', new: 'workspaces:\n  tills: { owner: checkout, program: "program:tills", work: tw }\n  vault: { owner: checkout, level: restricted }' }] });
    expect(said).toContain('tills keeps its work in TW');
    expect(said).toContain('vault is restricted');
    expect(said).toContain('access: 4 grants added');
    const profile = await owner.call('vantage_outline', { address: 'tills' });
    expect(profile).toContain("level: internal (states none), what its owner, its department, and its program's people may read; a thing goes here only when it is general or internal (VAN-2015)");
    expect(profile).toContain('work kind: TW');
    expect(profile).toContain('author team checkout-people (from the tree: owner checkout)');
    expect(profile).toContain('viewer team ledger-people (from the tree: department payments)');
    expect(profile).toContain('viewer team till-testers (from the tree: program program:tills)');
    expect(profile).toContain('author user bob@example.com (set by hand)');
    expect(await owner.call('vantage_outline', { address: 'vault' })).toContain('audience: author team checkout-people (from the tree: owner checkout); author user bob@example.com (set by hand)');
  });

  test('the hub shows the level, and marks each member as kept by the tree or set by hand', async () => {
    const { headers } = await t.bearer('bob');
    const vault = bootOf(await (await t.app.request('/w/vault', { headers })).text()).page.view;
    expect('head' in vault ? vault.head.pills[0] : undefined).toEqual({ word: 'Restricted', warn: true, title: 'Who can see it: only its owner team. For passwords, personal data, security findings, and contracts' });
    const members = await (await t.app.request('/settings/spaces/tills', { headers })).text();
    expect(members).toContain('<b>checkout-people</b><small>Team</small></span></div><div class="st-td" data-l="In by">From the org chart: owner checkout<small>A role set here is kept; the org chart stops changing it.</small></div>');
    // The one hand-set grant is its maker's, who owns it: one row, marked as the owner.
    expect(members).toContain('data-l="In by"><span class="pill info">Owner</span>');
  });

  test("a person in a group opens the workspace at the group's role, and only that", async () => {
    const tester = await agent(t, (await t.bearer('tess', { groups: ['till-testers'] })).headers);
    expect(await tester.call('vantage_outline', { address: 'tills' })).toContain('you are viewer');
    expect((await tester.attempt('vantage_outline', { address: 'vault' })).text).toContain('not found');
    const dev = await agent(t, (await t.bearer('cy', { groups: ['checkout-people'] })).headers);
    expect(await dev.call('vantage_outline', { address: 'vault' })).toContain('you are author');
  });

  test('the program answers its workspaces and their work kinds in one read', async () => {
    expect(await owner.call('vantage_read', { addresses: ['scopes/program:tills'] })).toContain('work:\n  tills: TW');
    expect(await owner.call('vantage_outline', { address: 'scopes' })).toContain('served by tills (work TW)');
  });

  test('a work kind must be a kind of the workspace', async () => {
    expect((await owner.attempt('vantage_patch', { edits: [{ address: 'scopes', old: 'level: restricted', new: 'level: restricted\n    work: TW' }] })).text).toContain('vault names work kind TW, which is not a kind in it (it has none)');
  });

  test('a hand-set grant stays when the tree takes its own back', async () => {
    const tills = (await t.json('/api/v1/workspaces/tills', { headers: (await t.bearer('bob')).headers })).body as { grants: { id: string; subject_kind: string; origin: string }[] };
    const teams = (await t.json('/api/v1/admin/teams', { headers: (await t.bearer('ada', { admin: true })).headers })).body['teams'] as { id: string; external_group: string }[];
    const ledger = teams.find((x) => x.external_group === 'ledger-people')!.id;
    const bob = await t.bearer('bob');
    expect((await t.json('/api/v1/workspaces/tills/grants', { method: 'POST', headers: bob.headers, body: JSON.stringify({ role: 'author', subjectKind: 'team', subjectId: ledger }) })).status).toBe(201);
    expect(tills.grants.filter((g) => g.origin === 'tree')).toHaveLength(3);
    expect(await owner.call('vantage_patch', { edits: [{ address: 'scopes', old: '  tills:\n    owner: checkout\n    program: program:tills\n    work: TW', new: '  tills:\n    level: internal' }] })).toContain('2 taken back');
    const after = await owner.call('vantage_outline', { address: 'tills' });
    expect(after).toContain('author team ledger-people (set by hand)');
    expect(after).not.toContain('from the tree');
  });

  test('a document never moves to a workspace below its level', async () => {
    const refused = await owner.attempt('vantage_tool', { tool: 'vantage_move', arguments: { address: 'vault/keys', to: 'tills' } });
    expect(refused.text).toContain('keys sits in vault, which is restricted; tills is internal, and a thing goes only into a workspace at its level or higher (VAN-2015)');
  });

  test('turning access off takes back every tree grant and keeps the hand-set ones', async () => {
    const text = (await admin.call('vantage_read', { addresses: ['scopes'] })).replace(/^=== .*\n/, '').replace(/access:\n(  .*\n)+?(?=scopes:)/, '');
    expect(await admin.call('vantage_write', { writes: [{ address: 'scopes', text }] })).toContain('access from the tree is off');
    expect(await owner.call('vantage_outline', { address: 'vault' })).toContain('audience: author user bob@example.com (set by hand)');
  });
});
