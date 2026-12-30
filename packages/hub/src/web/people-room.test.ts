/** What an admin does about agents and teams (VAN-5048): renaming and revoking an agent in place, and teams, by an admin alone. */
import { describe, expect, test } from 'bun:test';
import { pageModel, world } from '../testing.ts';
import type { Sheet } from './admin-pane/shape.ts';
import { createAgent } from '../auth/agents.ts';

/** An admin with an agent named by an app id and a Release helper holding one token, and someone with no role. */
const people = world(async (t) => {
  const ada = await t.bearer('ada', { admin: true });
  const other = await t.bearer('grace');
  const unnamed = (await createAgent(t.ctx.db, { orgId: ada.principal.orgId, userId: ada.principal.userId, name: 'a1b2c3d4e5f6a7b8c9d0', client: 'a1b2c3d4e5f6a7b8c9d0', host: 'laptop-1' })).id;
  expect((await t.json('/api/v1/tokens', { method: 'POST', headers: ada.headers, body: JSON.stringify({ name: 'release key', kind: 'automation', workspace: '*', role: 'viewer', agent: 'Release helper', expiresInDays: 30 }) })).status).toBe(201);
  return { ada: ada.headers, other: other.headers, otherId: other.principal.userId, unnamed };
});

describe('agents and teams, for an admin', () => {
  test('an admin renames an agent and disconnects one; nobody else may rename it, or read the list', async () => {
    const t = await people();
    const { ada, other, unnamed } = t.made;
    const agents = async () => ((await t.json('/api/v1/admin/pane/part/agents', { headers: ada })).body as unknown as Sheet).groups.flatMap((g) => g.rows);
    expect((await t.json('/api/v1/admin/pane/part/agents', { headers: other })).status).toBe(403);
    expect((await t.json(`/api/v1/agents/${unnamed}`, { method: 'PATCH', headers: other, body: JSON.stringify({ name: 'Mine now' }) })).status).toBe(404);
    const r = await t.json(`/api/v1/agents/${unnamed}`, { method: 'PATCH', headers: ada, body: JSON.stringify({ name: 'Night triage' }) });
    expect([r.status, r.body['name']]).toEqual([200, 'Night triage']);
    const line = (await agents()).find((x) => x.name === 'Release helper')!;
    const off = line.act?.kind === 'form' ? line.act.form.remove : undefined;
    expect((await t.app.request(off!.url, { method: off!.method, headers: ada })).status).toBeLessThan(300);
    expect((await agents()).map((x) => x.name)).toEqual(['Night triage']);
  });

  test('teams: an admin makes one and adds a person', async () => {
    const t = await people();
    const { ada, otherId } = t.made;
    const id = (await t.json('/api/v1/admin/teams', { method: 'POST', headers: ada, body: JSON.stringify({ name: 'Release crew' }) })).body['id'] as string;
    expect((await t.app.request(`/api/v1/admin/teams/${id}/members/${otherId}`, { method: 'PUT', headers: ada })).status).toBe(204);
    expect((await pageModel(t, '/admin/organization?tab=teams', ada, 'admin-organization')).view.teams!.rows.map((r) => [r.name, r.members.map((x) => x.id)])).toEqual([['Release crew', [otherId]]]);
  });
});
