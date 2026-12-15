/** A person is one user with every address they are known by, and a steward the tree names is an owner before they sign in (VAN-3024). */
import { describe, expect, test } from 'bun:test';
import { testApp } from '../testing.ts';
import { DEFAULT_ORG } from './authenticate.ts';
import { ensureUser, learnAddresses } from './identity.ts';
import { addressesOf, personByAddress } from './people.ts';
import { replaceScopes, setWorkspaceScope } from '../scopes/repo.ts';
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

const WORK = `title: Shop work
kind: { prefix: SW, name: Shop work, base: work-item }
views: []
`;

const scope = (id: string, steward?: string, parent?: string) => ({ id, name: id, kind: 'team', ...(parent ? { parent } : {}), ...(steward ? { steward } : {}), facets: [], profile: {}, topics: {} });

async function seeded(stewards: readonly ReturnType<typeof scope>[]) {
  const t = await testApp();
  const ada = await t.bearer('ada');
  const ws = ((await t.json('/api/v1/workspaces', { headers: ada.headers })).body['workspaces'] as { slug: string }[])[0]!;
  expect((await t.json(`/api/v1/workspaces/${ws.slug}/documents`, { method: 'POST', headers: ada.headers, body: JSON.stringify({ yaml: WORK }) })).status).toBe(201);
  const wsId = (await t.ctx.db.query<{ id: string }>('select id from workspaces where slug = $1', [ws.slug]))[0]!.id;
  await replaceScopes(t.ctx.db, DEFAULT_ORG, 'hub', [...stewards]);
  return { t, ada, wsId };
}

const ownerOfItem = async (t: Awaited<ReturnType<typeof seeded>>['t'], key: string) => (await t.ctx.db.query<{ owner_id: string | null }>('select owner_id from items where key = $1', [key]))[0]!.owner_id;

describe('a person by any of their addresses', () => {
  test('a steward the tree names by the address the sign-in carried as its preferred username owns new items there', async () => {
    const { t, ada, wsId } = await seeded([scope('platform', 'person:pat@corp.example.com')]);
    // The issuer's email claim is the mail address; its preferred username is the directory's own name for the person.
    const pat = await ensureUser(t.ctx.db, t.ctx.log, DEFAULT_ORG, { subject: 'pat-sub', email: 'Pat@example.com', addresses: ['Pat@example.com', 'pat@corp.example.com'] });
    await setWorkspaceScope(t.ctx.db, DEFAULT_ORG, wsId, 'platform');
    await put(t.ctx, ada.principal, { kind: 'SW', title: 'Retire the old ingress' }, 'p1');
    expect(await ownerOfItem(t, 'ADA-1')).toBe(pat.user.id);
    expect(await addressesOf(t.ctx.db, pat.user.id)).toEqual(['pat@corp.example.com', 'pat@example.com']);
    // The scope tree made no second person for the address.
    expect((await t.ctx.db.query("select id from users where pending_since is not null")).length).toBe(0);
  });

  test('an owner, a role, and a steward check each resolve through any address', async () => {
    const { t, ada } = await seeded([scope('platform', 'person:PAT@corp.example.com')]);
    const pat = await ensureUser(t.ctx.db, t.ctx.log, DEFAULT_ORG, { subject: 'pat-sub', email: 'pat@example.com', addresses: ['pat@corp.example.com'] });
    const principal = { userId: pat.user.id, orgId: DEFAULT_ORG, subject: 'pat-sub', teamIds: [], surface: 'api' as const, via: 'token' as const };
    await put(t.ctx, ada.principal, { kind: 'SW', title: 'Price the basket', owner: 'person:pat@corp.example.com' }, 'p1');
    expect(await ownerOfItem(t, 'ADA-1')).toBe(pat.user.id);
    const def = { roles: { reviewer: ['pat@corp.example.com'] } } as unknown as KindDef;
    expect([...(await membersOf(t.ctx.db, DEFAULT_ORG, def)).get('reviewer')!.users]).toEqual([pat.user.id]);
    expect(await actsFor(t.ctx.db, principal, 'person:pat@corp.example.com')).toBe(true);
    expect(await actsFor(t.ctx.db, { userId: ada.principal.userId, orgId: ada.principal.orgId, subject: ada.principal.subject, teamIds: ada.principal.teamIds, surface: ada.principal.surface, via: ada.principal.via }, 'person:pat@corp.example.com')).toBe(false);
  });

  test('a steward who never signed in is a pending person who owns what serves their scope, and their first sign-in makes the row theirs', async () => {
    const { t, ada, wsId } = await seeded([scope('applied', 'person:cam@corp.example.com')]);
    await setWorkspaceScope(t.ctx.db, DEFAULT_ORG, wsId, 'applied');
    const pending = (await personByAddress(t.ctx.db, DEFAULT_ORG, 'cam@corp.example.com'))!;
    expect(pending).toBeDefined();
    await put(t.ctx, ada.principal, { kind: 'SW', title: 'Choose the device fleet' }, 'p1');
    expect(await ownerOfItem(t, 'ADA-1')).toBe(pending);
    // A pending person is not mailed and has no workspace of their own yet.
    expect((await t.ctx.db.query("select id from workspaces where kind = 'personal' and owner_user_id = $1", [pending])).length).toBe(0);
    const cam = await ensureUser(t.ctx.db, t.ctx.log, DEFAULT_ORG, { subject: 'cam-sub', person: 'cam-oid', email: 'cam@example.com', addresses: ['cam@example.com', 'cam@corp.example.com'], name: 'Cam' });
    expect(cam.user.id).toBe(pending);
    const row = (await t.ctx.db.query<{ subject: string; pending_since: Date | null; display_name: string; system_role: string | null }>('select subject, pending_since, display_name, system_role from users where id = $1', [pending]))[0]!;
    expect(row).toEqual({ subject: 'cam-sub', pending_since: null, display_name: 'Cam', system_role: null });
    expect((await t.ctx.db.query("select id from workspaces where kind = 'personal' and owner_user_id = $1", [pending])).length).toBe(1);
    expect(await addressesOf(t.ctx.db, pending)).toEqual(['cam@corp.example.com', 'cam@example.com']);
  });

  test("a person who turns out to hold a pending address takes over what it owns, by the hub's own events", async () => {
    const { t, ada, wsId } = await seeded([scope('platform', 'person:pat@corp.example.com')]);
    await setWorkspaceScope(t.ctx.db, DEFAULT_ORG, wsId, 'platform');
    const pending = (await personByAddress(t.ctx.db, DEFAULT_ORG, 'pat@corp.example.com'))!;
    await put(t.ctx, ada.principal, { kind: 'SW', title: 'Retire the old ingress' }, 'p1');
    // Pat signed in before with the mail address alone; the directory name arrives later.
    const pat = await ensureUser(t.ctx.db, t.ctx.log, DEFAULT_ORG, { subject: 'pat-sub', email: 'pat@example.com' });
    expect(pat.user.id).not.toBe(pending);
    await t.ctx.db.transaction((tx) => learnAddresses(tx, t.ctx.log, DEFAULT_ORG, pat.user.id, ['pat@corp.example.com'], 'admin'));
    expect(await ownerOfItem(t, 'ADA-1')).toBe(pat.user.id);
    expect(await personByAddress(t.ctx.db, DEFAULT_ORG, 'pat@corp.example.com')).toBe(pat.user.id);
    const last = (await t.ctx.db.query<{ type: string; actor_kind: string }>("select e.type, e.actor_kind from item_events e join items i on i.id = e.item_id where i.key = 'ADA-1' order by e.position desc limit 1"))[0];
    expect(last).toEqual({ type: 'assigned', actor_kind: 'system' });
    expect((await t.ctx.db.query<{ disabled: boolean }>('select disabled_at is not null as disabled from users where id = $1', [pending]))[0]!.disabled).toBe(true);
  });

  test('owner: steward gives each ownerless item its scope steward, through the gate', async () => {
    const { t, ada, wsId } = await seeded([scope('platform', 'person:pat@corp.example.com')]);
    await put(t.ctx, ada.principal, { kind: 'SW', title: 'Made before the tree knew its scope', owner: null }, 'p1');
    await setWorkspaceScope(t.ctx.db, DEFAULT_ORG, wsId, 'platform');
    expect(await ownerOfItem(t, 'ADA-1')).toBeNull();
    const pat = await ensureUser(t.ctx.db, t.ctx.log, DEFAULT_ORG, { subject: 'pat-sub', email: 'pat@example.com', addresses: ['pat@corp.example.com'] });
    const answer = await runCommand(t.ctx, ada.principal, 'kind: SW owner: none | owner: steward', 'c1');
    expect(JSON.stringify(answer)).toContain('ADA-1');
    expect(await ownerOfItem(t, 'ADA-1')).toBe(pat.user.id);
    const [c] = await get(t.ctx, ada.principal, ['ADA-1']);
    expect(c && 'card' in c && c.card.owner).toBe('pat@example.com');
  });

  test("a program's steward named as its team scope resolves to that team's steward", async () => {
    const { t, ada, wsId } = await seeded([scope('team:shop', 'person:pat@corp.example.com'), scope('program:7', 'team:shop', 'team:shop')]);
    const pat = await ensureUser(t.ctx.db, t.ctx.log, DEFAULT_ORG, { subject: 'pat-sub', email: 'pat@example.com', addresses: ['pat@corp.example.com'] });
    await setWorkspaceScope(t.ctx.db, DEFAULT_ORG, wsId, 'program:7');
    await put(t.ctx, ada.principal, { kind: 'SW', title: 'Ship the storefront' }, 'p1');
    expect(await ownerOfItem(t, 'ADA-1')).toBe(pat.user.id);
  });

  test("a steward the catalog names by its own key resolves through the addresses the steward's catalog entry lists", async () => {
    const at = '2026-11-01T00:00:00Z';
    const entity = (id: string, type: string, name: string, facts: Record<string, unknown>) => ({ key: `c:${id}`, source: 'c', id, type, name, facts, tags: [], firstObserved: at, observed: at, provenance: { source: 'c', sourceId: id, observed: at } });
    const model = {
      entities: { a: entity('team:shop', 'team', 'Shop', {}), b: entity('person:pat', 'person', 'Pat', { email: 'pat@example.com', emails: ['pat@example.com', 'Pat@corp.example.com'] }) },
      relations: { r: { key: 'r', source: 'c', from: 'team:shop', to: 'person:pat', label: 'lead', kind: 'manage', firstObserved: at, observed: at, provenance: { source: 'c', sourceId: 'r', observed: at } } },
    } as unknown as ObservedModel;
    const tree = scopesFromCatalog(model, { connector: 'w/catalog', kinds: ['team'], steward: { team: 'lead' }, facets: 'facets', addresses: ['email', 'emails'] }, []);
    expect(tree[0]).toMatchObject({ id: 'team:shop', steward: 'person:pat', stewardAddresses: ['pat@example.com', 'pat@corp.example.com'] });
    const { t, ada, wsId } = await seeded([]);
    await replaceScopes(t.ctx.db, DEFAULT_ORG, 'catalog', tree);
    // Pat has not signed in: a pending person holds both addresses.
    const pending = (await personByAddress(t.ctx.db, DEFAULT_ORG, 'pat@corp.example.com'))!;
    expect(await addressesOf(t.ctx.db, pending)).toEqual(['pat@corp.example.com', 'pat@example.com']);
    await setWorkspaceScope(t.ctx.db, DEFAULT_ORG, wsId, 'team:shop');
    await put(t.ctx, ada.principal, { kind: 'SW', title: 'Stock the shelves' }, 'p1');
    const pat = await ensureUser(t.ctx.db, t.ctx.log, DEFAULT_ORG, { subject: 'pat-sub', email: 'pat@example.com' });
    expect(pat.user.id).toBe(pending);
    expect(await ownerOfItem(t, 'ADA-1')).toBe(pat.user.id);
  });

  test("a steward the hub has no name for goes by the name their catalog entry gives, until a sign-in gives one", async () => {
    const at = '2026-11-01T00:00:00Z';
    const model = (name: string) =>
      ({
        entities: {
          a: { key: 'c:team:shop', source: 'c', id: 'team:shop', type: 'team', name: 'Shop', facts: {}, tags: [], firstObserved: at, observed: at, provenance: { source: 'c', sourceId: 'team:shop', observed: at } },
          b: { key: 'c:person:pat', source: 'c', id: 'person:pat', type: 'person', name, facts: { email: 'pat@example.com' }, tags: [], firstObserved: at, observed: at, provenance: { source: 'c', sourceId: 'person:pat', observed: at } },
        },
        relations: { r: { key: 'r', source: 'c', from: 'team:shop', to: 'person:pat', label: 'lead', kind: 'manage', firstObserved: at, observed: at, provenance: { source: 'c', sourceId: 'r', observed: at } } },
      }) as unknown as ObservedModel;
    const tree = (name: string) => scopesFromCatalog(model(name), { connector: 'w/catalog', kinds: ['team'], steward: { team: 'lead' }, facets: 'facets', addresses: ['email'] }, []);
    expect(tree('Pat Example')[0]).toMatchObject({ steward: 'person:pat', stewardName: 'Pat Example' });
    const { t } = await seeded([]);
    const name = async () => (await t.ctx.db.query<{ display_name: string | null }>("select display_name from users where subject = 'pending:pat@example.com'"))[0]?.display_name;
    await replaceScopes(t.ctx.db, DEFAULT_ORG, 'catalog', tree('Pat Example'));
    expect(await name()).toBe('Pat Example');
    // A pending person made before the tree carried names takes it on the next read.
    await t.ctx.db.query("update users set display_name = null where subject = 'pending:pat@example.com'");
    await replaceScopes(t.ctx.db, DEFAULT_ORG, 'catalog', tree('Patricia Example'));
    expect(await name()).toBe('Patricia Example');
    // A sign-in that gives no name keeps the catalog's; one that gives a name makes it their own.
    const signed = async () => (await t.ctx.db.query<{ display_name: string | null }>("select display_name from users where subject = 'pat-sub'"))[0]!.display_name;
    await ensureUser(t.ctx.db, t.ctx.log, DEFAULT_ORG, { subject: 'pat-sub', email: 'pat@example.com' });
    await t.ctx.db.query("update users set display_name = null where subject = 'pat-sub'");
    await replaceScopes(t.ctx.db, DEFAULT_ORG, 'catalog', tree('Pat Example'));
    expect(await signed()).toBe('Pat Example');
    await ensureUser(t.ctx.db, t.ctx.log, DEFAULT_ORG, { subject: 'pat-sub', email: 'pat@example.com', name: 'Pat Signed' });
    await replaceScopes(t.ctx.db, DEFAULT_ORG, 'catalog', tree('Patricia Example'));
    expect(await signed()).toBe('Pat Signed');
  });

  test('a scope whose steward names nobody is an insight, filed above it', async () => {
    const { t, ada, wsId } = await seeded([scope('estate'), { ...scope('ops', 'team:nobody', 'estate'), name: 'Operations' }, scope('fine', 'person:ada@example.com', 'estate')]);
    await setWorkspaceScope(t.ctx.db, DEFAULT_ORG, wsId, 'ops');
    await put(t.ctx, ada.principal, { kind: 'SW', title: 'Patch the hosts', owner: null }, 'p1');
    const found = stewardUnresolved.detect(await gatherFacts(t.ctx.db, DEFAULT_ORG));
    expect(found.map((f) => ({ subject: f.subject, scope: f.scope, severity: f.severity }))).toEqual([{ subject: 'scopes/ops', scope: 'estate', severity: 'high' }]);
    expect(found[0]!.title).toBe('Operations has no lead, so 1 open item has no owner');
  });

  test('a steward card ends itself once the steward names someone, and comes back if it breaks again', async () => {
    const tree = (steward: string) => [scope('estate', 'person:ada@example.com'), { ...scope('ops', steward, 'estate'), name: 'Operations' }];
    const { t, ada, wsId } = await seeded(tree('team:nobody'));
    const ws = ((await t.json('/api/v1/workspaces', { headers: ada.headers })).body['workspaces'] as { slug: string }[])[0]!;
    expect((await t.json(`/api/v1/workspaces/${ws.slug}/documents`, { method: 'POST', headers: ada.headers, body: JSON.stringify({ yaml: 'title: Shop insights\nkind: { prefix: SI, name: Shop insights, base: insight }\nviews: []\n' }) })).status).toBe(201);
    await setWorkspaceScope(t.ctx.db, DEFAULT_ORG, wsId, 'ops');
    const cards = async () => t.ctx.db.query<{ key: string; state: string }>("select key, state from items where labels ->> 'detector' = 'steward-unresolved' order by number");
    await runDetectors(t.ctx, DEFAULT_ORG, 'net', [stewardUnresolved]);
    expect(await cards()).toEqual([{ key: 'ADA-1', state: 'open' }]);
    // The tree is mended: the card ends with the hub's reason, and nobody has to dismiss it.
    await replaceScopes(t.ctx.db, DEFAULT_ORG, 'hub', tree('person:ada@example.com'));
    await runDetectors(t.ctx, DEFAULT_ORG, 'net', [stewardUnresolved]);
    expect(await cards()).toEqual([{ key: 'ADA-1', state: 'dismissed' }]);
    const moved = (await t.ctx.db.query<{ actor_kind: string; note: string }>("select e.actor_kind, e.data ->> 'note' as note from item_events e join items i on i.id = e.item_id where i.key = 'ADA-1' and e.type = 'moved'"))[0]!;
    expect(moved).toEqual({ actor_kind: 'system', note: expect.stringContaining('Vantage no longer sees') });
    // It breaks the same way again: the same facts raise a new card, since no person chose to keep it.
    await replaceScopes(t.ctx.db, DEFAULT_ORG, 'hub', tree('team:nobody'));
    await runDetectors(t.ctx, DEFAULT_ORG, 'net', [stewardUnresolved]);
    expect(await cards()).toEqual([{ key: 'ADA-1', state: 'dismissed' }, { key: 'ADA-2', state: 'open' }]);
  });
  test('a top scope with no steward is the admins\' to hold, and a scope that names a stewardless scope folds into its card (VAN-3100)', async () => {
    const tree = [scope('org'), scope('devs', undefined, 'org'), { ...scope('site', 'devs', 'devs'), kind: 'program' }];
    const { t, ada, wsId } = await seeded(tree);
    const found = async () => stewardUnresolved.detect(await gatherFacts(t.ctx.db, DEFAULT_ORG));
    await setWorkspaceScope(t.ctx.db, DEFAULT_ORG, wsId, 'org');
    expect(await found()).toEqual([]);
    // A program whose steward is a team scope that names nobody: the card names the team scope, not a missing team.
    await setWorkspaceScope(t.ctx.db, DEFAULT_ORG, wsId, 'site');
    const alone = await found();
    expect(alone.map((f) => f.subject)).toEqual(['scopes/site']);
    expect(alone[0]!.title).toBe('site has no lead');
    // Once the team scope is a finding of its own, the program folds into it: one card per missing steward.
    await put(t.ctx, ada.principal, { kind: 'SW', title: 'Pick a lead', scope: 'devs', owner: null }, 'p1');
    const folded = await found();
    expect(folded.map((f) => ({ subject: f.subject, scope: f.scope, severity: f.severity }))).toEqual([{ subject: 'scopes/devs', scope: 'org', severity: 'high' }]);
    expect(folded[0]!.evidence.map((e) => e.line)).toContain('site points to it for its lead, so it has no lead either');
    await t.ctx.db.close();
  });

  test("a steward card filed in a stewardless scope is not that scope's work, so it never folds into a card about it and back", async () => {
    const tree = [scope('org'), scope('devs', undefined, 'org'), { ...scope('site', 'devs', 'devs'), kind: 'program' }];
    const { t, ada, wsId } = await seeded(tree);
    const ws = ((await t.json('/api/v1/workspaces', { headers: ada.headers })).body['workspaces'] as { slug: string }[])[0]!;
    expect((await t.json(`/api/v1/workspaces/${ws.slug}/documents`, { method: 'POST', headers: ada.headers, body: JSON.stringify({ yaml: 'title: Shop insights\nkind: { prefix: SI, name: Shop insights, base: insight }\nviews: []\n' }) })).status).toBe(201);
    await setWorkspaceScope(t.ctx.db, DEFAULT_ORG, wsId, 'site');
    const cards = async () => t.ctx.db.query<{ subject: string; state: string }>("select labels ->> 'subject' as subject, state from items where labels ->> 'detector' = 'steward-unresolved' order by number");
    // The program's card is filed in the team scope with no owner; the next runs leave it as it is.
    for (let run = 0; run < 3; run++) await runDetectors(t.ctx, DEFAULT_ORG, 'net', [stewardUnresolved]);
    expect(await cards()).toEqual([{ subject: 'scopes/site', state: 'open' }]);
    await t.ctx.db.close();
  });
});
