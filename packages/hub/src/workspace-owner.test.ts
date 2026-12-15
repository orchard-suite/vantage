/** Handing a team workspace to a new owner: who may, who may receive it, what the old owner keeps, and how the Members table and activity show it. */
import { describe, expect, test } from 'bun:test';
import { agent } from './mcp/testing.ts';
import { world } from './testing.ts';
import { workspaceActivity, workspaceMembers } from './web/workspace-data.ts';
import { requireWorkspace } from './authz.ts';

const shop = world(async (t) => {
  const ada = await t.bearer('ada', { admin: false });
  const bo = await t.bearer('bo', { admin: false });
  const cy = await t.bearer('cy', { admin: false });
  const admin = await t.bearer('root', { admin: true });
  expect((await t.json('/api/v1/workspaces', { method: 'POST', headers: ada.headers, body: JSON.stringify({ name: 'Shop' }) })).status).toBe(201);
  expect((await t.json('/api/v1/workspaces/shop/members', { method: 'PUT', headers: ada.headers, body: JSON.stringify({ members: [{ who: 'bo@example.com', role: 'viewer' }, { who: 'cy@example.com', role: 'viewer' }] }) })).status).toBe(200);
  return { ada, bo, cy, admin };
});

async function seeded() {
  const t = await shop();
  const { ada, bo, cy, admin } = t.made;
  const handOver = (headers: Record<string, string>, owner: string, slug = 'shop') => t.json(`/api/v1/workspaces/${slug}/owner`, { method: 'PUT', headers, body: JSON.stringify({ owner }) });
  return { t, ada, bo, cy, admin, handOver };
}

describe('space owner', () => {
  test('the owner hands it over; the new owner rules it, and the old owner keeps it as an author', async () => {
    const { t, ada, bo, handOver } = await seeded();
    const r = await handOver(ada.headers, 'BO@example.com');
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ slug: 'shop', owner: 'bo@example.com', from: 'ada@example.com', changed: true });
    expect((await t.json('/api/v1/workspaces/shop', { headers: bo.headers })).body['owner']).toBe('bo@example.com');
    // The new owner sets the owner's rules; the old one no longer does, yet still writes.
    expect((await t.json('/api/v1/workspaces/shop/read-only', { method: 'PUT', headers: bo.headers, body: JSON.stringify({ on: false }) })).status).toBeLessThan(300);
    expect((await handOver(ada.headers, 'ada@example.com')).status).toBe(403);
    const kept = await requireWorkspace(t.ctx.db, ada.principal, 'shop', 'author');
    expect(kept.role).toBe('author');
    const grant = await t.ctx.db.query<{ role: string; origin: string }>("select g.role, g.origin from grants g join workspaces w on w.id = g.workspace_id where w.slug = 'shop' and g.subject_kind = 'user' and g.subject_id = $1", [ada.principal.userId]);
    expect(grant[0]).toEqual({ role: 'author', origin: 'hand' });
  });

  test('the Members table shows the owner once, first, and the change is in the activity', async () => {
    const { t, ada, bo, handOver } = await seeded();
    await handOver(ada.headers, 'bo@example.com');
    const ws = await requireWorkspace(t.ctx.db, bo.principal, 'shop', 'author');
    const members = await workspaceMembers(t.ctx.db, ws);
    expect(members.filter((m) => m.subject === bo.principal.userId)).toHaveLength(1);
    expect(members[0]).toMatchObject({ subject: bo.principal.userId, owner: true, role: 'author' });
    expect(members.find((m) => m.subject === ada.principal.userId)).toMatchObject({ role: 'author' });
    expect(members.find((m) => m.subject === ada.principal.userId)?.owner).toBeUndefined();
    const activity = await workspaceActivity(t.ctx.db, ws, 'nobody');
    expect(activity[0]).toMatchObject({ what: 'workspace.owner', subject: 'bo@example.com', who: 'ada' });
  });

  test('a Platform admin hands it over through the agent tool', async () => {
    const { t, admin, cy } = await seeded();
    const hub = await agent(t, admin.headers);
    expect(await hub.call('vantage_workspaces', { action: 'owner', slug: 'shop', owner: 'cy@example.com' })).toBe('cy@example.com owns shop now; ada@example.com keeps it as an author');
    expect((await t.json('/api/v1/workspaces/shop', { headers: cy.headers })).body['owner']).toBe('cy@example.com');
    expect(await hub.call('vantage_workspaces', { action: 'owner', slug: 'shop', owner: 'cy@example.com' })).toBe('cy@example.com already owns shop');
  });

  test('~ names the caller\'s own personal space and its owner', async () => {
    const { t, bo } = await seeded();
    const r = await t.json('/api/v1/workspaces/~', { headers: bo.headers });
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ kind: 'personal', owner: 'bo@example.com' });
  });

  test('a member who is not the owner is refused, even an author', async () => {
    const { t, ada, bo, handOver } = await seeded();
    await t.json('/api/v1/workspaces/shop/members', { method: 'PUT', headers: ada.headers, body: JSON.stringify({ members: [{ who: 'bo@example.com', role: 'author' }] }) });
    const r = await handOver(bo.headers, 'bo@example.com');
    expect(r.status).toBe(403);
    expect((await t.json('/api/v1/workspaces/shop', { headers: bo.headers })).body['owner']).toBe('ada@example.com');
    const hub = await agent(t, bo.headers);
    expect((await hub.attempt('vantage_workspaces', { action: 'owner', slug: 'shop', owner: 'bo@example.com' })).isError).toBe(true);
  });

  test('a personal space is refused', async () => {
    const own = await seeded();
    const slug = (await own.t.ctx.db.query<{ slug: string }>("select slug from workspaces where kind = 'personal' and owner_user_id = $1", [own.ada.principal.userId]))[0]!.slug;
    const p = await own.handOver(own.ada.headers, 'bo@example.com', slug);
    expect(p.status).toBe(400);
    expect(String(p.body['error'])).toContain('personal space');
  });

  test('a person who has not signed in, or is disabled, is refused with why', async () => {
    const { t, ada, cy, handOver } = await seeded();
    const unknown = await handOver(ada.headers, 'new@example.com');
    expect(unknown.status).toBe(400);
    expect(String(unknown.body['error'])).toContain('has not signed in here yet');
    await t.ctx.db.query('update users set disabled_at = now() where id = $1', [cy.principal.userId]);
    const off = await handOver(ada.headers, 'cy@example.com');
    expect(off.status).toBe(400);
    expect(String(off.body['error'])).toContain('disabled');
    expect((await t.json('/api/v1/workspaces/shop', { headers: ada.headers })).body['owner']).toBe('ada@example.com');
  });
});
