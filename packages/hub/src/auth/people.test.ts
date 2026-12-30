/** A person is one user with every address they are known by, and a steward the tree names is an owner before they sign in (VAN-3024). */
import { describe, expect, test } from 'bun:test';
import { world, type TestApp } from '../testing.ts';
import { DEFAULT_ORG } from './authenticate.ts';
import { ensureUser, learnAddresses } from './identity.ts';
import { addressesOf, personByAddress } from './people.ts';
import { replaceScopes, setWorkspaceScope } from '../scopes/repo.ts';
import { mailOf, people } from '../shared/facts.ts';
import { membersOf } from '../tracking/gate.ts';
import { get } from '../tracking/read.ts';
import { put } from '../tracking/write.ts';
import { runCommand } from '../tracking/command.ts';
import { actsFor } from '../standards/steward.ts';
import { gatherFacts } from '../insights/facts.ts';
import { stewardUnresolved } from '../insights/detectors/steward-unresolved.ts';
import { runDetectors } from '../insights/run.ts';
import type { KindDef } from '../tracking/kinds.ts';
import type { ObservedModel } from '@vantage/connectors';
import { scopesFromCatalog } from '../scopes/catalog.ts';
import type { Principal } from './principal.ts';

const scope = (id: string, steward?: string, parent?: string) => ({ id, name: id, kind: 'team', ...(parent ? { parent } : {}), ...(steward ? { steward } : {}), facets: [], profile: {}, topics: {} });

/** Ada's own space holds a work kind and an insight kind; no scope tree yet. */
const shop = world(async (t) => {
  const ada = await t.bearer('ada');
  const ws = ((await t.json('/api/v1/workspaces', { headers: ada.headers })).body['workspaces'] as { slug: string; id: string }[])[0]!;
  for (const yaml of ['title: Shop work\nkind: { prefix: SW, name: Shop work, base: work-item }\nviews: []\n', 'title: Shop insights\nkind: { prefix: SI, name: Shop insights, base: insight }\nviews: []\n']) {
    expect((await t.json(`/api/v1/workspaces/${ws.slug}/documents`, { method: 'POST', headers: ada.headers, body: JSON.stringify({ yaml }) })).status).toBe(201);
  }
  const wsId = (await t.ctx.db.query<{ id: string }>('select id from workspaces where slug = $1', [ws.slug]))[0]!.id;
  return { ada: ada.principal as Principal, wsId };
});

const ownerOf = async (t: TestApp, key: string) => (await t.ctx.db.query<{ owner_id: string | null }>('select owner_id from items where key = $1', [key]))[0]!.owner_id;
const signIn = (t: TestApp, who: Parameters<typeof ensureUser>[3]) => ensureUser(t.ctx.db, t.ctx.log, DEFAULT_ORG, who);

describe('a person by any of their addresses', () => {
  test('a steward named by any address owns new items, owner: steward, roles, and acting for them, with no second person made', async () => {
    const t = await shop();
    const { ada, wsId } = t.made;
    await replaceScopes(t.ctx.db, DEFAULT_ORG, 'hub', [scope('platform', 'person:GRACE@corp.example.com')]);
    await put(t.ctx, ada, { kind: 'SW', title: 'Made before the tree knew its scope', owner: null }, 'p1');
    // The issuer's email claim is the mail address; its preferred username is the directory's own name for the person.
    const grace = await signIn(t, { subject: 'grace-sub', email: 'grace@example.com', addresses: ['Grace@example.com', 'grace@corp.example.com'] });
    await setWorkspaceScope(t.ctx.db, DEFAULT_ORG, wsId, 'platform');
    await put(t.ctx, ada, { kind: 'SW', title: 'Retire the old ingress' }, 'p2');
    await put(t.ctx, ada, { kind: 'SW', title: 'Price the basket', owner: 'person:grace@corp.example.com' }, 'p3');
    expect([await ownerOf(t, 'ADA-2'), await ownerOf(t, 'ADA-3')]).toEqual([grace.user.id, grace.user.id]);
    expect(await addressesOf(t.ctx.db, grace.user.id)).toEqual(['grace@corp.example.com', 'grace@example.com']);
    expect((await t.ctx.db.query('select id from users where pending_since is not null')).length).toBe(0);
    // An item made before the tree knew its scope takes the steward through the gate.
    expect(await ownerOf(t, 'ADA-1')).toBeNull();
    expect(JSON.stringify(await runCommand(t.ctx, ada, 'kind: SW owner: none | owner: steward', 'c1'))).toContain('ADA-1');
    const [c] = await get(t.ctx, ada, ['ADA-1']);
    expect(c && 'card' in c && c.card.owner).toBe('grace@example.com');
    const def = { roles: { reviewer: ['grace@corp.example.com'] } } as unknown as KindDef;
    expect([...(await membersOf(t.ctx.db, DEFAULT_ORG, def)).get('reviewer')!.users]).toEqual([grace.user.id]);
    // Acting for a steward, by a plain principal that carries no override of its own.
    const plain = (userId: string, subject: string): Principal => ({ userId, orgId: DEFAULT_ORG, subject, teamIds: [], surface: 'api', via: 'token' });
    expect([await actsFor(t.ctx.db, plain(grace.user.id, 'grace-sub'), 'person:grace@corp.example.com'), await actsFor(t.ctx.db, plain(ada.userId, ada.subject), 'person:grace@corp.example.com')]).toEqual([true, false]);
  });

  test("a program's steward named as its team scope resolves to that team's steward", async () => {
    const t = await shop();
    await replaceScopes(t.ctx.db, DEFAULT_ORG, 'hub', [scope('team:shop', 'person:grace@corp.example.com'), scope('program:7', 'team:shop', 'team:shop')]);
    const grace = await signIn(t, { subject: 'grace-sub', email: 'grace@example.com', addresses: ['grace@corp.example.com'] });
    await setWorkspaceScope(t.ctx.db, DEFAULT_ORG, t.made.wsId, 'program:7');
    await put(t.ctx, t.made.ada, { kind: 'SW', title: 'Ship the storefront' }, 'p1');
    expect(await ownerOf(t, 'ADA-1')).toBe(grace.user.id);
  });

  test('a steward who never signed in is a pending person who owns what serves their scope, and their first sign-in makes the row theirs', async () => {
    const t = await shop();
    await replaceScopes(t.ctx.db, DEFAULT_ORG, 'hub', [scope('applied', 'person:steward@corp.example.com')]);
    await setWorkspaceScope(t.ctx.db, DEFAULT_ORG, t.made.wsId, 'applied');
    const pending = (await personByAddress(t.ctx.db, DEFAULT_ORG, 'steward@corp.example.com'))!;
    await put(t.ctx, t.made.ada, { kind: 'SW', title: 'Choose the device fleet' }, 'p1');
    expect(await ownerOf(t, 'ADA-1')).toBe(pending);
    const spaces = async () => (await t.ctx.db.query("select id from workspaces where kind = 'personal' and owner_user_id = $1", [pending])).length;
    expect(await spaces()).toBe(0);
    const steward = await signIn(t, { subject: 'steward-sub', person: 'steward-oid', email: 'steward@example.com', addresses: ['steward@example.com', 'steward@corp.example.com'], name: 'Steward' });
    expect(steward.user.id).toBe(pending);
    const row = (await t.ctx.db.query<{ subject: string; pending_since: Date | null; system_role: string | null }>('select subject, pending_since, system_role from users where id = $1', [pending]))[0]!;
    expect(row).toEqual({ subject: 'steward-sub', pending_since: null, system_role: null });
    expect(await spaces()).toBe(1);
    expect(await addressesOf(t.ctx.db, pending)).toEqual(['steward@corp.example.com', 'steward@example.com']);
  });

  test("a person who turns out to hold a pending address takes over what it owns, by the hub's own events", async () => {
    const t = await shop();
    await replaceScopes(t.ctx.db, DEFAULT_ORG, 'hub', [scope('platform', 'person:grace@corp.example.com')]);
    await setWorkspaceScope(t.ctx.db, DEFAULT_ORG, t.made.wsId, 'platform');
    const pending = (await personByAddress(t.ctx.db, DEFAULT_ORG, 'grace@corp.example.com'))!;
    await put(t.ctx, t.made.ada, { kind: 'SW', title: 'Retire the old ingress' }, 'p1');
    // Grace signed in before with the mail address alone; the directory name arrives later.
    const grace = await signIn(t, { subject: 'grace-sub', email: 'grace@example.com' });
    expect(grace.user.id).not.toBe(pending);
    await t.ctx.db.transaction((tx) => learnAddresses(tx, t.ctx.log, DEFAULT_ORG, grace.user.id, ['grace@corp.example.com'], 'admin'));
    expect(await ownerOf(t, 'ADA-1')).toBe(grace.user.id);
    expect(await personByAddress(t.ctx.db, DEFAULT_ORG, 'grace@corp.example.com')).toBe(grace.user.id);
    const last = (await t.ctx.db.query<{ type: string; actor_kind: string }>("select e.type, e.actor_kind from item_events e join items i on i.id = e.item_id where i.key = 'ADA-1' order by e.position desc limit 1"))[0];
    expect(last).toEqual({ type: 'assigned', actor_kind: 'system' });
    expect((await t.ctx.db.query<{ disabled: boolean }>('select disabled_at is not null as disabled from users where id = $1', [pending]))[0]!.disabled).toBe(true);
    // The closed row is Grace under another id, never a second person who left with an address of hers.
    const folk = await people(t.ctx.db, DEFAULT_ORG);
    expect([folk.byId.get(pending)?.id, folk.everyone.filter((u) => u.disabled || u.id === pending), mailOf(folk).get(grace.user.id)]).toEqual([grace.user.id, [], ['grace@example.com', 'grace@corp.example.com']]);
  });

  test("a steward the catalog names by its own key resolves through the addresses the steward's catalog entry lists", async () => {
    const at = '2026-11-01T00:00:00Z';
    const entity = (id: string, type: string, name: string, facts: Record<string, unknown>) => ({ key: `c:${id}`, source: 'c', id, type, name, facts, tags: [], firstObserved: at, observed: at, provenance: { source: 'c', sourceId: id, observed: at } });
    const model = {
      entities: { a: entity('team:shop', 'team', 'Shop', {}), b: entity('person:grace', 'person', 'Grace', { email: 'grace@example.com', emails: ['grace@example.com', 'Grace@corp.example.com'] }) },
      relations: { r: { key: 'r', source: 'c', from: 'team:shop', to: 'person:grace', label: 'lead', kind: 'manage', firstObserved: at, observed: at, provenance: { source: 'c', sourceId: 'r', observed: at } } },
    } as unknown as ObservedModel;
    const tree = scopesFromCatalog(model, { connector: 'w/catalog', kinds: ['team'], steward: { team: 'lead' }, facets: 'facets', addresses: ['email', 'emails'] }, []);
    expect(tree[0]).toMatchObject({ id: 'team:shop', steward: 'person:grace', stewardAddresses: ['grace@example.com', 'grace@corp.example.com'] });
    const t = await shop();
    await replaceScopes(t.ctx.db, DEFAULT_ORG, 'catalog', tree);
    const pending = (await personByAddress(t.ctx.db, DEFAULT_ORG, 'grace@corp.example.com'))!;
    expect(await addressesOf(t.ctx.db, pending)).toEqual(['grace@corp.example.com', 'grace@example.com']);
    await setWorkspaceScope(t.ctx.db, DEFAULT_ORG, t.made.wsId, 'team:shop');
    await put(t.ctx, t.made.ada, { kind: 'SW', title: 'Stock the shelves' }, 'p1');
    const grace = await signIn(t, { subject: 'grace-sub', email: 'grace@example.com' });
    expect([grace.user.id, await ownerOf(t, 'ADA-1')]).toEqual([pending, pending]);
  });
});

describe('a scope whose steward names nobody', () => {
  test('is an insight filed above the scope', async () => {
    const t = await shop();
    await replaceScopes(t.ctx.db, DEFAULT_ORG, 'hub', [scope('estate'), scope('ops', 'team:nobody', 'estate'), scope('fine', 'person:ada@example.com', 'estate')]);
    await setWorkspaceScope(t.ctx.db, DEFAULT_ORG, t.made.wsId, 'ops');
    await put(t.ctx, t.made.ada, { kind: 'SW', title: 'Patch the hosts', owner: null }, 'p1');
    const found = stewardUnresolved.detect(await gatherFacts(t.ctx.db, DEFAULT_ORG));
    expect(found.map((f) => ({ subject: f.subject, scope: f.scope, severity: f.severity }))).toEqual([{ subject: 'scopes/ops', scope: 'estate', severity: 'high' }]);
  });

  test("a top scope with none is the admins' to hold, and a scope pointing at a stewardless one folds into its card (VAN-3100)", async () => {
    const t = await shop();
    const found = async () => stewardUnresolved.detect(await gatherFacts(t.ctx.db, DEFAULT_ORG));
    await replaceScopes(t.ctx.db, DEFAULT_ORG, 'hub', [scope('org'), scope('devs', undefined, 'org'), { ...scope('site', 'devs', 'devs'), kind: 'program' }]);
    await setWorkspaceScope(t.ctx.db, DEFAULT_ORG, t.made.wsId, 'org');
    expect(await found()).toEqual([]);
    await setWorkspaceScope(t.ctx.db, DEFAULT_ORG, t.made.wsId, 'site');
    expect((await found()).map((f) => f.subject)).toEqual(['scopes/site']);
    await put(t.ctx, t.made.ada, { kind: 'SW', title: 'Pick a lead', scope: 'devs', owner: null }, 'p1');
    expect((await found()).map((f) => ({ subject: f.subject, scope: f.scope, severity: f.severity }))).toEqual([{ subject: 'scopes/devs', scope: 'org', severity: 'high' }]);
  });

  test('its card ends itself once the steward names someone and comes back if it breaks again', async () => {
    const t = await shop();
    const tree = (steward: string) => [scope('estate', 'person:ada@example.com'), { ...scope('ops', steward, 'estate'), name: 'Operations' }];
    await replaceScopes(t.ctx.db, DEFAULT_ORG, 'hub', tree('team:nobody'));
    await setWorkspaceScope(t.ctx.db, DEFAULT_ORG, t.made.wsId, 'ops');
    const cards = async () => t.ctx.db.query<{ key: string; state: string }>("select key, state from items where labels ->> 'detector' = 'steward-unresolved' order by number");
    const run = () => runDetectors(t.ctx, DEFAULT_ORG, 'net', [stewardUnresolved]);
    await run();
    expect(await cards()).toEqual([{ key: 'ADA-1', state: 'open' }]);
    await replaceScopes(t.ctx.db, DEFAULT_ORG, 'hub', tree('person:ada@example.com'));
    await run();
    expect(await cards()).toEqual([{ key: 'ADA-1', state: 'dismissed' }]);
    const moved = (await t.ctx.db.query<{ actor_kind: string }>("select e.actor_kind from item_events e join items i on i.id = e.item_id where i.key = 'ADA-1' and e.type = 'moved'"))[0]!;
    expect(moved.actor_kind).toBe('system');
    await replaceScopes(t.ctx.db, DEFAULT_ORG, 'hub', tree('team:nobody'));
    await run();
    expect(await cards()).toEqual([{ key: 'ADA-1', state: 'dismissed' }, { key: 'ADA-2', state: 'open' }]);
  });

  test("a card filed in a stewardless scope is not that scope's work, so it never folds into a card about it and back", async () => {
    const t = await shop();
    await replaceScopes(t.ctx.db, DEFAULT_ORG, 'hub', [scope('org'), scope('devs', undefined, 'org'), { ...scope('site', 'devs', 'devs'), kind: 'program' }]);
    await setWorkspaceScope(t.ctx.db, DEFAULT_ORG, t.made.wsId, 'site');
    for (let run = 0; run < 3; run++) await runDetectors(t.ctx, DEFAULT_ORG, 'net', [stewardUnresolved]);
    expect(await t.ctx.db.query("select labels ->> 'subject' as subject, state from items where labels ->> 'detector' = 'steward-unresolved' order by number")).toEqual([{ subject: 'scopes/site', state: 'open' }]);
  });
});
