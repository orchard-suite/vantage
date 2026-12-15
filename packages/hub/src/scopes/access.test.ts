/** A workspace's audience comes from the scope tree, it carries one level, and it names its work kind (VAN-2015). */
import { describe, expect, test } from 'bun:test';
import { world, type TestApp } from '../testing.ts';
import { agent } from '../mcp/testing.ts';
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

const PLACES = 'workspaces:\n  tills: { owner: checkout, program: "program:tills", work: tw }\n  vault: { owner: checkout, level: restricted }';

/** Ada, an admin, wrote the tree; Grace made the Tills and Vault spaces and placed them in it. */
const shop = world(async (t) => {
  const admin = (await t.bearer('ada', { admin: true })).headers;
  const grace = (await t.bearer('grace')).headers;
  const owner = await agent(t, grace);
  await owner.call('vantage_workspaces', { action: 'create', name: 'Tills' });
  await owner.call('vantage_workspaces', { action: 'create', name: 'Vault' });
  await owner.call('vantage_write', { writes: [{ address: 'tills/till-work', text: KIND }] });
  await owner.call('vantage_write', { writes: [{ address: 'vault/keys', text: 'title: Keys\nviews: []\n' }] });
  await (await agent(t, admin)).call('vantage_write', { writes: [{ address: 'scopes', text: TREE }] });
  await owner.call('vantage_patch', { edits: [{ address: 'scopes', old: 'workspaces: {}', new: PLACES }] });
  return { admin, grace };
});

type Grant = { role: string; subject_kind: string; origin: string };
const grantsOf = async (t: TestApp, slug: string, headers: Record<string, string>): Promise<string[]> =>
  ((await t.json(`/api/v1/workspaces/${slug}`, { headers })).body['grants'] as Grant[]).map((g) => `${g.role} ${g.subject_kind} ${g.origin}`).sort();

describe('the hub keeps grants from the tree', () => {
  test('a space that names its place is shared with its owner, department, and program at once; a restricted one with its owner alone', async () => {
    const t = await shop();
    const { grace } = t.made;
    expect(await grantsOf(t, 'tills', grace)).toEqual(['author team tree', 'author user hand', 'viewer team tree', 'viewer team tree']);
    expect(await grantsOf(t, 'vault', grace)).toEqual(['author team tree', 'author user hand']);
  });

  test("a person in a group opens the space at the group's role, and only that", async () => {
    const t = await shop();
    const tester = await agent(t, (await t.bearer('tester', { groups: ['till-testers'] })).headers);
    expect(await tester.call('vantage_outline', { address: 'tills' })).toContain('you are viewer');
    expect((await tester.attempt('vantage_outline', { address: 'vault' })).isError).toBe(true);
    const builder = await agent(t, (await t.bearer('builder', { groups: ['checkout-people'] })).headers);
    expect(await builder.call('vantage_outline', { address: 'vault' })).toContain('you are author');
  });

  test('a work kind must be a kind of the space, and a document never moves to a space below its level', async () => {
    const t = await shop();
    const owner = await agent(t, t.made.grace);
    expect((await owner.attempt('vantage_patch', { edits: [{ address: 'scopes', old: 'level: restricted', new: 'level: restricted\n    work: TW' }] })).isError).toBe(true);
    expect((await owner.attempt('vantage_tool', { tool: 'vantage_move', arguments: { address: 'vault/keys', to: 'tills' } })).isError).toBe(true);
    expect((await t.json('/api/v1/workspaces/vault/documents/keys', { headers: t.made.grace })).status).toBe(200);
  });

  test('a hand-set grant stays when the tree takes its own back, and turning access off takes back every tree grant', async () => {
    const t = await shop();
    const { admin, grace } = t.made;
    const teams = (await t.json('/api/v1/admin/teams', { headers: admin })).body['teams'] as { id: string; external_group: string }[];
    const ledger = teams.find((x) => x.external_group === 'ledger-people')!.id;
    expect((await t.json('/api/v1/workspaces/tills/grants', { method: 'POST', headers: grace, body: JSON.stringify({ role: 'author', subjectKind: 'team', subjectId: ledger }) })).status).toBe(201);
    const owner = await agent(t, grace);
    await owner.call('vantage_patch', { edits: [{ address: 'scopes', old: '  tills:\n    owner: checkout\n    program: program:tills\n    work: TW', new: '  tills:\n    level: internal' }] });
    expect(await grantsOf(t, 'tills', grace)).toEqual(['author team hand', 'author user hand']);
    const boss = await agent(t, admin);
    const text = (await boss.call('vantage_read', { addresses: ['scopes'] })).replace(/^=== .*\n/, '').replace(/access:\n(  .*\n)+?(?=scopes:)/, '');
    await boss.call('vantage_write', { writes: [{ address: 'scopes', text }] });
    expect(await grantsOf(t, 'vault', grace)).toEqual(['author user hand']);
  });
});
