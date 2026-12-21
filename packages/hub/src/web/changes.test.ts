import { describe, expect, test } from 'bun:test';
import { pageModel, world } from '../testing.ts';
import { person } from '../mcp/testing.ts';

/** An admin who made and archived Harbor, and made the Floor crew team with grace in it. */
const changed = world(async (t) => {
  const admin = await t.bearer('admin', { admin: true });
  const grace = await t.bearer('grace');
  const harbor = (await t.json('/api/v1/workspaces', { method: 'POST', headers: admin.headers, body: JSON.stringify({ name: 'Harbor' }) })).body as { id: string; slug: string };
  await t.json(`/api/v1/workspaces/${harbor.slug}/archive`, { method: 'POST', headers: admin.headers });
  const team = ((await t.json('/api/v1/admin/teams', { method: 'POST', headers: admin.headers, body: JSON.stringify({ name: 'Floor crew' }) })).body as { id: string }).id;
  await t.app.request(`/api/v1/admin/teams/${team}/members/${grace.principal.userId}`, { method: 'PUT', headers: admin.headers });
  return { admin: admin.headers, other: grace.headers, otherId: grace.principal.userId, harbor: harbor.slug, team };
});

describe('the Changes room (VAN-5048 point 4)', () => {
  test('an act with an inverse has Undo, which puts it back; undone, the Undo moves to the act that undid it', async () => {
    const t = await changed();
    const { admin, harbor, team, otherId } = t.made;
    const acts = async () => (await pageModel(t, '/admin/changes', admin, 'admin-changes')).view.people.flatMap((d) => d.rows);
    const before = await acts();
    expect(before.find((a) => a.verb === 'archived')?.undo).toMatchObject({ method: 'POST', url: `/api/v1/admin/workspaces/${harbor}/restore` });
    expect(before.find((a) => a.verb === 'made Harbor')?.undo).toBeUndefined();
    const added = before.find((a) => a.verb.startsWith('added '))!;
    expect(added.undo).toMatchObject({ method: 'DELETE', url: `/api/v1/admin/teams/${team}/members/${otherId}` });
    expect((await t.app.request(added.undo!.url, { method: added.undo!.method, headers: admin })).status).toBe(204);
    const after = await acts();
    expect(after.find((a) => a.id === added.id)?.undo).toBeUndefined();
    expect(after.find((a) => a.verb.startsWith('took '))?.undo).toMatchObject({ method: 'PUT' });
  });

  test('a reorganization nobody undid offers its undo; undone, it offers none, and the undo offers its own', async () => {
    const t = await changed();
    const { admin } = t.made;
    const moves = async () => (await pageModel(t, '/admin/changes?kind=Reorganizations', admin, 'admin-changes')).view.people.flatMap((d) => d.rows);
    const home = ((await t.json('/api/v1/workspaces', { headers: admin })).body['workspaces'] as { slug: string }[])[0]!.slug;
    await (await person(t, admin)).call('vantage_write', { writes: [{ address: `${home}/shop-map`, text: 'title: Shop map\nnodes:\n  - name: Orders API\n    type: api\n' }] });
    const done = await t.json('/api/v1/reorganizations', { method: 'POST', headers: admin, body: JSON.stringify({ steps: [{ thing: `${home}/shop-map`, slug: 'atlas' }] }) });
    expect(done.status).toBe(200);
    const moved = (await moves())[0];
    expect(moved?.undo).toMatchObject({ method: 'POST', url: `/api/v1/reorganizations/${(done.body as { id: string }).id}/undo` });
    expect((await t.app.request(moved!.undo!.url, { method: 'POST', headers: { ...admin, 'content-type': 'application/json' }, body: '{}' })).status).toBe(200);
    const after = await moves();
    expect(after.find((a) => a.id === moved!.id)?.undo).toBeUndefined();
    expect(after[0]?.undo?.method).toBe('POST');
  });

  test('only an admin opens the room', async () => {
    const t = await changed();
    expect((await t.app.request('/admin/changes', { headers: t.made.other })).status).toBe(403);
  });
});
