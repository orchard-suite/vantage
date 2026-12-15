/** A workspace's members name a sign-in group, granted before anyone in it signs in (VAN-3076, VAN-2015). */
import { describe, expect, test } from 'bun:test';
import { agent } from './mcp/testing.ts';
import { world } from './testing.ts';

const shop = world(async (t) => {
  const admin = await t.bearer('root', { admin: true });
  const ada = await t.bearer('ada', { admin: false });
  expect((await t.json('/api/v1/workspaces', { method: 'POST', headers: ada.headers, body: JSON.stringify({ name: 'Shop' }) })).status).toBe(201);
  return { admin, ada };
});

async function seeded() {
  const t = await shop();
  const { admin, ada } = t.made;
  const members = (headers: Record<string, string>, who: string) => t.json('/api/v1/workspaces/shop/members', { method: 'PUT', headers, body: JSON.stringify({ members: [{ who, role: 'viewer' }] }) });
  const teams = (group: string) => t.ctx.db.query<{ id: string; slug: string }>('select id, slug from teams where external_group = $1', [group]);
  const grants = (teamId: string) => t.ctx.db.query<{ role: string; origin: string }>("select g.role, g.origin from grants g join workspaces w on w.id = g.workspace_id where w.slug = 'shop' and g.subject_kind = 'team' and g.subject_id = $1", [teamId]);
  return { t, admin, ada, members, teams, grants };
}

describe('a sign-in group as a member', () => {
  test('a group nobody has signed in with gets its team and a hand-set grant, and a later sign-in joins that team and reads', async () => {
    const { t, admin, members, teams, grants } = await seeded();
    const r = await members(admin.headers, 'group:Shop Engineering');
    expect(r.body).toEqual({ granted: 1, invited: 0, removed: 0, refused: [] });
    const made = await teams('Shop Engineering');
    expect(made).toHaveLength(1);
    expect(await grants(made[0]!.id)).toEqual([{ role: 'viewer', origin: 'hand' }]);

    const bo = await t.bearer('bo', { groups: ['Shop Engineering'] });
    expect(bo.principal.teamIds).toEqual([made[0]!.id]);
    expect(await teams('Shop Engineering')).toHaveLength(1);
    expect((await t.json('/api/v1/workspaces/shop', { headers: bo.headers })).status).toBe(200);
  });

  test('a group whose team a sign-in already made is reused, not made again', async () => {
    const { t, admin, members, teams, grants } = await seeded();
    const cy = await t.bearer('cy', { groups: ['Ledger'] });
    const before = await teams('Ledger');
    expect((await t.json('/api/v1/workspaces/shop', { headers: cy.headers })).status).toBe(403);
    expect((await members(admin.headers, 'group:Ledger')).body).toMatchObject({ granted: 1, refused: [] });
    expect(await teams('Ledger')).toEqual(before);
    expect(await grants(before[0]!.id)).toEqual([{ role: 'viewer', origin: 'hand' }]);
    expect((await t.json('/api/v1/workspaces/shop', { headers: cy.headers })).status).toBe(200);
  });

  test("an author who is not a Platform admin grants a group's team that exists, and never makes one", async () => {
    const { t, ada, members, teams } = await seeded();
    expect((await members(ada.headers, 'group:Nobody Yet')).body).toMatchObject({ granted: 0, refused: ['group:Nobody Yet: nobody in this group has signed in yet, and only a Platform admin grants it first'] });
    expect(await teams('Nobody Yet')).toHaveLength(0);
    await t.bearer('dee', { groups: ['Ledger'] });
    expect((await members(ada.headers, 'group:Ledger')).body).toMatchObject({ granted: 1, refused: [] });
  });

  test('the agent tool takes a group the same way', async () => {
    const { t, admin, teams } = await seeded();
    const hub = await agent(t, admin.headers);
    await hub.call('vantage_workspaces', { action: 'members', slug: 'shop', members: [{ who: 'group:Shop Support', role: 'author' }] });
    expect(await teams('Shop Support')).toHaveLength(1);
  });
});
