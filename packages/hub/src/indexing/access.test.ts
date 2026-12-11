/** Access lists in the search index (VAN-3084): nobody is granted an item Vantage would not show them, for each workspace kind and audience, and members groups keep in step. */
import { describe, expect, test } from 'bun:test';
import { fixtureIndexTarget, type AccessEntry, type IndexedItem } from '@vantage/publish';
import { testApp, testUser } from '../testing.ts';
import { accessibleWorkspaces, memberWorkspaces } from '../authz.ts';
import { ensureUser } from '../auth/identity.ts';
import { runIndex } from './feed.ts';

/** An identity-provider group whose groups claim carries its object id. */
const ENGINEERS = '6f1c2a40-8b7d-4e3a-9c15-2d4e8f0a7b31';

const NOTES = (name: string) => ({ name, yaml: `title: ${name}\nviews:\n  - { id: notes, kind: doc, title: Notes, file: pages/notes.md }\n`, pages: { 'pages/notes.md': `# ${name}\n\nWhat we know.\n` } });

async function seeded() {
  const index = fixtureIndexTarget();
  const t = await testApp({ env: { INDEX_TARGET: 'fixture' }, indexTargets: [index] });
  const ada = await t.bearer('ada');
  // Engineers arrives by object id; Designers by display name, as a claim with cloud display names carries it.
  const ben = await t.bearer('ben', { groups: [ENGINEERS, 'Designers'] });
  const cy = await t.bearer('cy', { groups: [ENGINEERS, 'Designers'] });
  const dee = await t.bearer('dee');
  const people = { ada, ben, cy, dee };
  const orgId = ada.principal.orgId;
  const wsId = async (slug: string) => (await t.ctx.db.query<{ id: string }>('select id from workspaces where slug = $1', [slug]))[0]!.id;
  const team = async (who: typeof ada, name: string) => {
    const made = await t.json('/api/v1/workspaces', { method: 'POST', headers: who.headers, body: JSON.stringify({ name }) });
    expect(made.status).toBe(201);
    const slug = String(made.body['slug']);
    expect((await t.json(`/api/v1/workspaces/${slug}/documents`, { method: 'POST', headers: who.headers, body: JSON.stringify(NOTES(name)) })).status).toBe(201);
    return { slug, id: await wsId(slug) };
  };
  const grant = async (who: typeof ada, slug: string, subjectKind: 'user' | 'team' | 'org', subjectId: string) =>
    expect((await t.json(`/api/v1/workspaces/${slug}/grants`, { method: 'POST', headers: who.headers, body: JSON.stringify({ role: 'viewer', subjectKind, subjectId }) })).status).toBe(201);
  const teamOf = async (group: string) => (await t.ctx.db.query<{ id: string }>('select id from teams where external_group = $1', [group]))[0]!.id;
  const engineers = await teamOf(ENGINEERS);
  const designers = await teamOf('Designers');
  const push = () => runIndex(t.ctx, orgId);
  const page = (slug: string): IndexedItem => [...index.items.values()].find((i) => i.properties.workspace === slug)!;
  return { t, index, people, orgId, team, grant, engineers, designers, push, page };
}

/** Whether an access list lets the person with this object id and these identity-provider groups find an item, as the index reads it. */
const finds = (acl: readonly AccessEntry[], groupsOf: Map<string, Set<string>>, objectId: string, groups: readonly string[]): boolean =>
  acl.some((a) => (a.kind === 'person' ? a.objectId === objectId : a.kind === 'group' ? groups.includes(a.groupId) : (groupsOf.get(a.workspaceId)?.has(objectId) ?? false)));

describe('access lists in the index (VAN-3084)', () => {
  test('for each workspace kind and audience, the index grants exactly the people Vantage shows it to', async () => {
    const s = await seeded();
    const { ada, ben, cy, dee } = s.people;
    const mine = (await s.t.ctx.db.query<{ slug: string }>("select slug from workspaces where kind = 'personal' and owner_user_id = $1", [ada.principal.userId]))[0]!.slug;
    expect((await s.t.json(`/api/v1/workspaces/${mine}/documents`, { method: 'POST', headers: ada.headers, body: JSON.stringify(NOTES('Mine')) })).status).toBe(201);
    // One identity-provider group, whose members include the owner.
    const eng = await s.team(ben, 'Platform');
    await s.grant(ben, eng.slug, 'team', s.engineers);
    // A person and a group: a members group of their own.
    const shop = await s.team(ada, 'Shop');
    await s.grant(ada, shop.slug, 'user', dee.principal.userId);
    await s.grant(ada, shop.slug, 'team', s.engineers);
    // The whole organization.
    const all = await s.team(dee, 'Handbook');
    await s.grant(dee, all.slug, 'org', s.orgId);
    // Nobody shared: only its owner.
    const solo = await s.team(cy, 'Notes');
    await s.push();

    expect(s.page(mine).acl).toEqual([{ kind: 'person', objectId: 'oid-ada' }]);
    expect(s.page(eng.slug).acl).toEqual([{ kind: 'group', groupId: ENGINEERS }]);
    expect(s.page(shop.slug).acl).toEqual([{ kind: 'members', workspaceId: shop.id }]);
    expect(s.index.groups.get(shop.id)).toEqual(new Set(['oid-ada', 'oid-ben', 'oid-cy', 'oid-dee']));
    expect(s.index.groups.get(all.id)).toEqual(new Set(['oid-ada', 'oid-ben', 'oid-cy', 'oid-dee']));
    expect(s.index.groups.get(solo.id)).toEqual(new Set(['oid-cy']));

    const groups: Record<string, string[]> = { ada: [], ben: [ENGINEERS, 'Designers'], cy: [ENGINEERS, 'Designers'], dee: [] };
    expect(ada.principal.system).toBe('platform');
    for (const [name, who] of Object.entries(s.people)) {
      // Never more than Vantage opens to them, a Platform admin's reach included; exactly the workspaces they are a member of.
      const opens = new Set((await accessibleWorkspaces(s.t.ctx.db, who.principal)).map((w) => w.slug));
      const member = new Set((await memberWorkspaces(s.t.ctx.db, who.principal)).map((w) => w.slug));
      for (const item of s.index.items.values()) {
        const found = finds(item.acl, s.index.groups, `oid-${name}`, groups[name]!);
        if (found) expect([name, item.properties.workspace, opens.has(item.properties.workspace)]).toEqual([name, item.properties.workspace, true]);
        expect([name, item.properties.workspace, found]).toEqual([name, item.properties.workspace, member.has(item.properties.workspace)]);
      }
    }
  });

  test('a team keyed by a group display name grants its members group, since the index takes only group object ids', async () => {
    const s = await seeded();
    const studio = await s.team(s.people.ben, 'Studio');
    await s.grant(s.people.ben, studio.slug, 'team', s.designers);
    await s.push();
    expect(s.page(studio.slug).acl).toEqual([{ kind: 'members', workspaceId: studio.id }]);
    expect(s.index.groups.get(studio.id)).toEqual(new Set(['oid-ben', 'oid-cy']));
  });

  test('a member added or taken away reaches the members group without pushing the items again', async () => {
    const s = await seeded();
    const { ada, dee } = s.people;
    const shop = await s.team(ada, 'Shop');
    await s.push();
    expect(s.index.groups.get(shop.id)).toEqual(new Set(['oid-ada']));
    s.index.log.length = 0;
    await s.grant(ada, shop.slug, 'user', dee.principal.userId);
    await s.push();
    expect(s.index.groups.get(shop.id)).toEqual(new Set(['oid-ada', 'oid-dee']));
    expect(s.index.log).toEqual([]);
    const grantId = (await s.t.ctx.db.query<{ id: string }>("select id from grants where subject_kind = 'user' and subject_id = $1", [dee.principal.userId]))[0]!.id;
    expect((await s.t.json(`/api/v1/workspaces/${shop.slug}/grants/${grantId}`, { method: 'DELETE', headers: ada.headers })).status).toBe(204);
    await s.push();
    expect(s.index.groups.get(shop.id)).toEqual(new Set(['oid-ada']));
    // Leaving an identity-provider group at sign-in leaves the members group too.
    await s.grant(ada, shop.slug, 'user', s.people.ben.principal.userId);
    await s.grant(ada, shop.slug, 'team', s.engineers);
    await s.push();
    expect(s.index.groups.get(shop.id)!.has('oid-cy')).toBe(true);
    await testUser(s.t.ctx, 'cy', { groups: [] });
    await s.push();
    expect(s.index.groups.get(shop.id)!.has('oid-cy')).toBe(false);
  });

  test('when the access list itself changes, every item in the workspace is pushed again with it', async () => {
    const s = await seeded();
    const eng = await s.team(s.people.ben, 'Platform');
    await s.push();
    expect(s.page(eng.slug).acl).toEqual([{ kind: 'members', workspaceId: eng.id }]);
    await s.grant(s.people.ben, eng.slug, 'team', s.engineers);
    await s.push();
    expect(s.page(eng.slug).acl).toEqual([{ kind: 'group', groupId: ENGINEERS }]);
  });

  test('a person with no object id is in no list, and their first sign-in that carries one adds them', async () => {
    const s = await seeded();
    const pat = await ensureUser(s.t.ctx.db, s.t.ctx.log, s.orgId, { subject: 'pat', email: 'pat@example.com', name: 'pat' });
    const shop = await s.team(s.people.ada, 'Shop');
    await s.grant(s.people.ada, shop.slug, 'user', pat.user.id);
    await s.push();
    expect(s.index.groups.get(shop.id)).toEqual(new Set(['oid-ada']));
    const mine = (await s.t.ctx.db.query<{ slug: string }>("select slug from workspaces where kind = 'personal' and owner_user_id = $1", [pat.user.id]))[0]!.slug;
    const patToken = await s.t.bearer('pat');
    expect((await s.t.json(`/api/v1/workspaces/${mine}/documents`, { method: 'POST', headers: patToken.headers, body: JSON.stringify(NOTES('Pat notes')) })).status).toBe(201);
    await s.push();
    expect(s.index.groups.get(shop.id)).toEqual(new Set(['oid-ada', 'oid-pat']));
    expect(s.page(mine).acl).toEqual([{ kind: 'person', objectId: 'oid-pat' }]);
  });

  test('a disabled person leaves every list', async () => {
    const s = await seeded();
    const shop = await s.team(s.people.ada, 'Shop');
    await s.grant(s.people.ada, shop.slug, 'user', s.people.dee.principal.userId);
    await s.push();
    expect(s.index.groups.get(shop.id)!.has('oid-dee')).toBe(true);
    await s.t.ctx.db.query('update users set disabled_at = now() where id = $1', [s.people.dee.principal.userId]);
    await s.push();
    expect(s.index.groups.get(shop.id)!.has('oid-dee')).toBe(false);
  });

  test('a members group the index refuses stays queued, and its items wait with it', async () => {
    const s = await seeded();
    const shop = await s.team(s.people.ada, 'Shop');
    s.index.failMembers(1);
    const first = await s.push();
    expect(first.failed).toBeGreaterThan(0);
    expect((await s.t.ctx.db.query<{ last_error: string }>("select last_error from index_feed where thing = 'access'"))[0]!.last_error).toContain(`members of ${shop.id}`);
    await runIndex(s.t.ctx, s.orgId, new Date(Date.now() + 120_000));
    expect(s.index.groups.get(shop.id)).toEqual(new Set(['oid-ada']));
    expect((await s.t.ctx.db.query('select 1 from index_feed')).length).toBe(0);
  });
});
