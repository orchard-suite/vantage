/** A scope whose id moved in the catalog keeps what the hub held under the old one (ORC-1029): a kind read from a field, the one list of places an id is kept, and the move. */
import { describe, expect, test } from 'bun:test';
import type { ObservedModel } from '@vantage/connectors';
import { world, type TestApp } from '../testing.ts';
import { DEFAULT_ORG } from '../auth/authenticate.ts';
import { kindOf, scopesFromCatalog } from './catalog.ts';
import { fold, appendGovernance, governanceState } from './governance.ts';
import { governanceDiff, governanceMoved, PLACES } from './moved.ts';
import { scopeNow, standardNow } from './now.ts';
import { replaceScopes, setWorkspaceProgram, setWorkspaceScope, type Scope } from './repo.ts';
import { statusOutline } from '../status/write.ts';
import { checkScope } from '../tracking/owner.ts';
import { createAgent } from '../auth/agents.ts';
import { rebuildStanding, standingByNumber } from '../tracking/standing.ts';
import { grantStanding } from '../tracking/standing-write.ts';
import { rebuild } from '../tracking/store.ts';
import { put } from '../tracking/write.ts';

const scope = (id: string, kind: string, more: Partial<Scope> = {}): Scope => ({ id, name: id, kind, facets: [], profile: {}, topics: {}, ...more });

const base = world(async (t) => {
  const ada = await t.bearer('ada');
  const ws = ((await t.json('/api/v1/workspaces', { headers: ada.headers })).body['workspaces'] as { slug: string }[])[0]!;
  expect((await t.json(`/api/v1/workspaces/${ws.slug}/documents`, { method: 'POST', headers: ada.headers, body: JSON.stringify({ yaml: 'title: Shop work\nkind: { prefix: SW, name: Shop work, base: work-item }\nviews: []\n' }) })).status).toBe(201);
  const wsId = (await t.ctx.db.query<{ id: string }>('select id from workspaces where slug = $1', [ws.slug]))[0]!.id;
  return { ada, wsId, slug: ws.slug };
});

const one = async <T extends object>(t: TestApp, sql: string, params: unknown[] = []): Promise<T | undefined> => (await t.ctx.db.query<T>(sql, params))[0];

describe('a kind read from a field', () => {
  const setting = { kinds: ['organization', 'department', 'team'], kindFrom: { team: 'level' } };

  test('a team whose level names a kind is that kind; any other level leaves it a team', () => {
    expect(kindOf({ type: 'team', tags: ['team'], facts: { level: 'department' } }, setting)).toBe('department');
    expect(kindOf({ type: 'team', tags: ['team'], facts: { level: 'program team' } }, setting)).toBe('team');
    expect(kindOf({ type: 'team', tags: ['team'], facts: {} }, setting)).toBe('team');
    // The field is read only on an entry that is a scope already, and only where the setting names one for its kind.
    expect(kindOf({ type: 'service', tags: ['service'], facts: { level: 'department' } }, setting)).toBeUndefined();
    expect(kindOf({ type: 'department', tags: [], facts: { level: 'team' } }, setting)).toBe('department');
    expect(kindOf({ type: 'team', tags: [], facts: { level: 'department' } }, { kinds: setting.kinds })).toBe('team');
  });

  test('the tree gives each scope the kind its level says, the settings of that kind, and the ids it had', () => {
    const at = '2026-11-01T00:00:00Z';
    const entity = (id: string, type: string, name: string, facts: Record<string, unknown>, more: Record<string, unknown> = {}) => ({ key: `c:${id}`, source: 'c', id, type, name, facts, tags: [type], firstObserved: at, observed: at, provenance: { source: 'c', sourceId: id, observed: at }, ...more });
    const rel = (from: string, to: string, label: string) => ({ key: `${from}>${to}`, source: 'c', from, to, label, firstObserved: at, observed: at, tags: [], provenance: { source: 'c', sourceId: `${from}>${to}`, observed: at } });
    const model = {
      entities: {
        a: entity('team:platform', 'team', 'Platform', { level: 'department' }, { formerly: ['department:1', 'department:platform'] }),
        b: entity('team:web', 'team', 'Web', { level: 'team' }, { parent: 'team:platform' }),
        c: entity('person:ada', 'person', 'Ada', { email: 'ada@example.com' }),
        d: entity('person:bob', 'person', 'Bob', { email: 'bob@example.com' }),
      },
      relations: { r: rel('team:platform', 'person:ada', 'person'), s: rel('team:platform', 'person:bob', 'lead'), u: rel('team:web', 'person:bob', 'lead') },
    } as unknown as ObservedModel;
    const tree = scopesFromCatalog(model, { connector: 'w/catalog', kinds: ['department', 'team'], kindFrom: { team: 'level' }, steward: { department: 'person', team: 'lead' }, facets: 'facets', addresses: ['email'] }, []);
    expect(tree.map((s) => [s.id, s.kind, s.parent, s.steward])).toEqual([['team:platform', 'department', undefined, 'person:ada'], ['team:web', 'team', 'team:platform', 'person:bob']]);
    expect(tree[0]!.formerly).toEqual(['department:1', 'department:platform']);
    expect(tree[1]!.formerly).toBeUndefined();
  });
});

describe('the places a scope id is kept', () => {
  test('every column of the schema named for a scope is in the list, or named here as no scope id', async () => {
    const t = await base();
    // A token's scope is what the token may do, and a term's scope_mode is a word: neither holds a scope's id. `items` is a view of item_rows. The tree itself is replaced, never moved. An item's kept facts and parts copy the scope of the item and its space, and its kept open leaf and count copy the item's own: each is worked out again when it moves. A person's place is read again with every fill of the catalog.
    const not = new Set(['tokens.scope', 'glossary_terms.scope_mode', 'items.scope', 'item_facts.scope', 'item_parts.scope', 'open_leaves.scope', 'open_counts.scope', 'person_places.scope']);
    const columns = await t.ctx.db.query<{ at: string }>("select table_name || '.' || column_name as at from information_schema.columns where table_schema = 'public' and column_name ~ '(^|_)scope(_|$)' and table_name <> 'scopes' order by 1");
    const listed = new Set(PLACES.map((p) => `${p.table}.${p.column}`));
    expect(columns.map((c) => c.at).filter((at) => !listed.has(at) && !not.has(at))).toEqual([]);
    // And every place names a column the schema has.
    const all = new Set((await t.ctx.db.query<{ at: string }>("select table_name || '.' || column_name as at from information_schema.columns where table_schema = 'public'")).map((c) => c.at));
    expect(PLACES.flatMap((p) => [`${p.table}.${p.column}`, ...('key' in p && p.key ? p.key.map((k) => `${p.table}.${k}`) : [])]).filter((at) => !all.has(at))).toEqual([]);
  });
});

describe('a scope that moved', () => {
  const before = [scope('organization:acme', 'organization'), scope('department:1', 'department', { parent: 'organization:acme' }), scope('program:7', 'program')];
  const after = [scope('organization:acme', 'organization'), scope('team:platform', 'department', { parent: 'organization:acme', formerly: ['department:1', 'department:platform'] }), scope('program:7', 'program')];

  test('what the hub kept under the old id is under the new one, once, and nothing is left behind', async () => {
    const t = await base();
    const { db } = t.ctx;
    const user = t.made.ada.principal.userId;
    await replaceScopes(db, DEFAULT_ORG, 'catalog', before);
    await setWorkspaceScope(db, DEFAULT_ORG, t.made.wsId, 'department:1');
    await setWorkspaceProgram(db, DEFAULT_ORG, t.made.wsId, 'program:7');
    await db.query("insert into steering (org_id, scope) values ($1, 'department:1')", [DEFAULT_ORG]);
    // An item and an agent's delegation name the scope; both are folded from their own logs.
    await put(t.ctx, t.made.ada.principal, { kind: 'SW', title: 'Stock the shelves', scope: 'department:1' }, 'p1');
    const itemId = (await one<{ id: string }>(t, "select id from items where scope = 'department:1'"))!.id;
    const agent = await createAgent(db, { orgId: DEFAULT_ORG, userId: user, name: 'vantage', client: 'vantage', host: 'laptop-1' });
    const standing = await grantStanding(t.ctx, t.made.ada.principal, { agent: agent.id, scope: 'department:1', policy: ['file'], ends: `${new Date().getUTCFullYear() + 1}-06-30` });
    await db.query("insert into status_watchers (org_id, scope, user_id) values ($1, 'department:1', $2)", [DEFAULT_ORG, user]);
    await db.query("insert into ruling_policies (org_id, layer, policy) values ($1, 'scope:department:1', '{}'::jsonb)", [DEFAULT_ORG]);
    await appendGovernance(db, DEFAULT_ORG, 'ada', 'api', [
      { what: 'topic', scope: 'department:1', topic: 'delivery', grant: { workspace: t.made.slug } },
      { what: 'home', scope: 'department:1', workspace: t.made.slug },
      { what: 'topic', scope: 'organization:acme', topic: 'security', grant: { owner: 'department:1' } },
      { what: 'rules_from', scope: 'program:7', from: 'department:1' },
    ]);

    const counts = await replaceScopes(db, DEFAULT_ORG, 'catalog', after);
    expect(counts).toMatchObject({ added: 1, removed: 1, moved: 1 });
    expect(await one(t, 'select scope, program from workspaces where id = $1', [t.made.wsId])).toEqual({ scope: 'team:platform', program: 'program:7' });
    expect((await db.query<{ scope: string }>('select scope from steering where org_id = $1', [DEFAULT_ORG])).map((r) => r.scope)).toEqual(['team:platform']);
    expect((await db.query<{ scope: string }>('select scope from status_watchers where org_id = $1', [DEFAULT_ORG])).map((r) => r.scope)).toEqual(['team:platform']);
    expect((await db.query<{ layer: string }>("select layer from ruling_policies where org_id = $1 and layer like 'scope:%'", [DEFAULT_ORG])).map((r) => r.layer)).toEqual(['scope:team:platform']);
    const g = await governanceState(db, DEFAULT_ORG);
    expect(Object.fromEntries(g.topics)).toEqual({ 'team:platform': { delivery: { workspace: t.made.slug } }, 'organization:acme': { security: { owner: 'team:platform' } } });
    expect(Object.fromEntries(g.homes)).toEqual({ 'team:platform': t.made.slug });
    expect(Object.fromEntries(g.rulesFrom)).toEqual({ 'program:7': 'team:platform' });
    expect(await db.query('select was, became from scope_moves where org_id = $1 order by was', [DEFAULT_ORG])).toEqual([{ was: 'department:1', became: 'team:platform' }, { was: 'department:platform', became: 'team:platform' }]);
    // The item and the delegation moved by an event of the hub's, so each row still equals its log.
    const item = await rebuild(db, itemId);
    expect([item.stored?.scope, item.folded?.scope]).toEqual(['team:platform', 'team:platform']);
    expect(await one(t, "select type, actor_kind from item_events where item_id = $1 order by position desc limit 1", [itemId])).toEqual({ type: 'scoped', actor_kind: 'system' });
    const held = (await standingByNumber(db, DEFAULT_ORG, standing.number))!;
    expect(held.over).toEqual({ scope: 'team:platform' });
    expect((await rebuildStanding(db, held.id)).folded).toEqual(held);

    // The tree read again moves nothing and writes no event.
    const events = (await one<{ n: number }>(t, 'select count(*)::int as n from governance_events where org_id = $1', [DEFAULT_ORG]))!.n;
    expect(await replaceScopes(db, DEFAULT_ORG, 'catalog', after)).toMatchObject({ added: 0, changed: 0, removed: 0, moved: 0 });
    expect((await one<{ n: number }>(t, 'select count(*)::int as n from governance_events where org_id = $1', [DEFAULT_ORG]))!.n).toBe(events);
  });

  test('two scopes that became one: what the one that stays holds stands, it takes what it lacked, and nothing is deleted', async () => {
    const t = await base();
    const { db } = t.ctx;
    const user = t.made.ada.principal.userId;
    await replaceScopes(db, DEFAULT_ORG, 'catalog', [...before, scope('team:platform', 'team', { parent: 'department:1' })]);
    await setWorkspaceScope(db, DEFAULT_ORG, t.made.wsId, 'department:1');
    await db.query("insert into status_watchers (org_id, scope, user_id) values ($1, 'department:1', $2), ($1, 'team:platform', $2)", [DEFAULT_ORG, user]);
    await db.query("insert into ruling_policies (org_id, layer, policy) values ($1, 'scope:department:1', '{\"from\":\"department\"}'::jsonb), ($1, 'scope:team:platform', '{\"from\":\"team\"}'::jsonb)", [DEFAULT_ORG]);
    await appendGovernance(db, DEFAULT_ORG, 'ada', 'api', [
      { what: 'topic', scope: 'department:1', topic: 'delivery', grant: { workspace: 'theirs' } },
      { what: 'topic', scope: 'department:1', topic: 'security', grant: { workspace: 'theirs' } },
      { what: 'topic', scope: 'team:platform', topic: 'delivery', grant: { workspace: 'ours' } },
      { what: 'rules_from', scope: 'team:platform', from: 'department:1' },
    ]);

    expect(await replaceScopes(db, DEFAULT_ORG, 'catalog', after)).toMatchObject({ removed: 1, moved: 1 });
    expect((await one<{ scope: string }>(t, 'select scope from workspaces where id = $1', [t.made.wsId]))!.scope).toBe('team:platform');
    // The watcher both held is one row under the new id; the old row stays where it was.
    expect((await db.query<{ scope: string }>('select scope from status_watchers where org_id = $1 order by scope', [DEFAULT_ORG])).map((r) => r.scope)).toEqual(['department:1', 'team:platform']);
    expect(await db.query("select layer, policy ->> 'from' as held from ruling_policies where org_id = $1 and layer like 'scope:%' order by layer", [DEFAULT_ORG])).toEqual([{ layer: 'scope:department:1', held: 'department' }, { layer: 'scope:team:platform', held: 'team' }]);
    const g = await governanceState(db, DEFAULT_ORG);
    expect(Object.fromEntries(g.topics)).toEqual({ 'team:platform': { delivery: { workspace: 'ours' }, security: { workspace: 'theirs' } } });
    // A scope never takes its house lines from itself.
    expect(g.rulesFrom.size).toBe(0);
  });

  test('an old id keeps answering at the doors, and the key of an owner and a program moves on either side', async () => {
    const t = await base();
    const { db } = t.ctx;
    await replaceScopes(db, DEFAULT_ORG, 'catalog', before);
    const edition = (key: string, version: number) => db.query("insert into standard_editions (org_id, scope, version, state, hash, body, manifest) values ($1, $2, $3, 'published', $4, '{}', '{}')", [DEFAULT_ORG, key, version, `sha256:${key}:${version}`]);
    for (const [key, version] of [['department:1', 1], ['department:1', 2], ['department:1+program:7', 1], ['estate+program:7', 1]] as const) await edition(key, version);
    await db.query(`insert into decision_registries (id, org_id, workspace_id, prefix, name, categories) values ('r', $1, $2, 'SHOP', 'Shop', '[{"digit": 2, "name": "Security"}]')`, [DEFAULT_ORG, t.made.wsId]);
    const inherits = [{ line: 'a', stance: 'builds', scope: 'department:1+program:7', version: 1 }, { line: 'b', stance: 'builds', scope: 'department:1', version: 2 }, { line: 'c', stance: 'builds', scope: 'estate+program:7', version: 1 }];
    await db.query("insert into decisions (id, org_id, registry_id, number, category, title, status, updated_on, inherits) values ('d', $1, 'r', 2001, 2, 'One writer', 'accepted', '2026-11-01', $2::jsonb)", [DEFAULT_ORG, JSON.stringify(inherits)]);

    await replaceScopes(db, DEFAULT_ORG, 'catalog', after);
    expect((await db.query<{ scope: string; version: number }>('select scope, version from standard_editions where org_id = $1 order by scope, version', [DEFAULT_ORG])).map((r) => `${r.scope}@${r.version}`)).toEqual(['estate+program:7@1', 'team:platform@1', 'team:platform@2', 'team:platform+program:7@1']);
    expect(((await one<{ inherits: { scope: string }[] }>(t, "select inherits from decisions where id = 'd'"))!.inherits).map((i) => i.scope)).toEqual(['team:platform+program:7', 'team:platform', 'estate+program:7']);

    // A link someone kept, a pin, another product's setting: each still names the old id.
    expect(await scopeNow(db, DEFAULT_ORG, 'department:1')).toBe('team:platform');
    expect(await scopeNow(db, DEFAULT_ORG, 'department:platform')).toBe('team:platform');
    expect(await scopeNow(db, DEFAULT_ORG, 'program:7')).toBe('program:7');
    expect(await scopeNow(db, DEFAULT_ORG, 'department:9')).toBe('department:9');
    expect(await standardNow(db, DEFAULT_ORG, 'department:1+program:7@1')).toBe('team:platform+program:7@1');
    expect(await standardNow(db, DEFAULT_ORG, 'estate')).toBe('estate');
    expect(await checkScope(db, DEFAULT_ORG, 'department:1')).toBe('team:platform');
    expect((await statusOutline(t.ctx, t.made.ada.principal, 'department:1')).split('\n')[0]).toStartWith('status/team:platform:');
    await put(t.ctx, t.made.ada.principal, { kind: 'SW', title: 'Sweep the floor', scope: 'department:1' }, 'p2');
    expect((await one<{ scope: string }>(t, "select scope from items where title = 'Sweep the floor'"))!.scope).toBe('team:platform');
    await expect(checkScope(db, DEFAULT_ORG, 'department:9')).rejects.toThrow('no scope department:9');
  });

  test('a former id that is still a scope of its own is left alone', async () => {
    const t = await base();
    const { db } = t.ctx;
    await replaceScopes(db, DEFAULT_ORG, 'catalog', before);
    await setWorkspaceScope(db, DEFAULT_ORG, t.made.wsId, 'department:1');
    expect(await replaceScopes(db, DEFAULT_ORG, 'catalog', [...before, scope('team:platform', 'team', { formerly: ['department:1'] })])).toMatchObject({ added: 1, moved: 0 });
    expect((await one<{ scope: string }>(t, 'select scope from workspaces where id = $1', [t.made.wsId]))!.scope).toBe('department:1');
  });
});

describe('governance under a moved id', () => {
  test('the diff of a move sets each key under the new id and clears it under the old', () => {
    const s = fold([
      { change: { what: 'topic', scope: 'a', topic: 'x', grant: { owner: 'a' } } },
      { change: { what: 'home', scope: 'a', workspace: 'front' } },
    ]);
    const changes = governanceDiff(s, governanceMoved(s, new Map([['a', 'b']])));
    expect(changes).toEqual([
      { what: 'topic', scope: 'a', topic: 'x', grant: null },
      { what: 'topic', scope: 'b', topic: 'x', grant: { owner: 'b' } },
      { what: 'home', scope: 'a', workspace: null },
      { what: 'home', scope: 'b', workspace: 'front' },
    ]);
  });
});
