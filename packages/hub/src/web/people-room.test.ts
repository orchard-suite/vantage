/** The People and agents room: people signed in or named, every agent with its tokens and what it may do alone, renaming and revoking in place, and teams. */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { pageModel, testApp, type TestApp } from '../testing.ts';
import { createAgent } from '../auth/agents.ts';
import { replaceScopes } from '../scopes/repo.ts';
import { grantStanding } from '../tracking/standing-write.ts';

const nextYear = `${new Date().getUTCFullYear() + 1}-06-30`;

describe('the People and agents room', () => {
  let t: TestApp;
  let ada: Awaited<ReturnType<TestApp['bearer']>>;
  let bob: Awaited<ReturnType<TestApp['bearer']>>;
  let unnamed: string;
  let helper: string;
  const room = async (path: string, headers = ada.headers) => (await pageModel(t, path, headers, 'admin-people')).view;

  beforeAll(async () => {
    t = await testApp();
    ada = await t.bearer('ada', { admin: true });
    bob = await t.bearer('bob');
    const cy = await t.bearer('cy');
    await t.ctx.db.query('update users set pending_since = now() where id = $1', [cy.principal.userId]);
    await replaceScopes(t.ctx.db, ada.principal.orgId, 'hub', [{ id: 'payments', name: 'Payments', kind: 'program', steward: 'ada@example.com', facets: [], profile: {}, topics: {} }]);
    unnamed = (await createAgent(t.ctx.db, { orgId: ada.principal.orgId, userId: ada.principal.userId, name: 'a1b2c3d4e5f6a7b8c9d0', client: 'a1b2c3d4e5f6a7b8c9d0', host: 'laptop-1' })).id;
    const made = await t.json('/api/v1/tokens', { method: 'POST', headers: ada.headers, body: JSON.stringify({ name: 'release key', kind: 'automation', workspace: '*', role: 'viewer', agent: 'Release helper', expiresInDays: 30 }) });
    expect(made.status).toBe(201);
    helper = (await t.ctx.db.query<{ id: string }>("select id from agents where name = 'Release helper'"))[0]!.id;
    await grantStanding(t.ctx, ada.principal, { agent: helper, scope: 'payments', policy: ['file'], never: [], ends: nextYear });
  }, 30_000);
  afterAll(async () => {
    await t.ctx.db.close();
  });

  test('people: who is in and who is only named, with roles, and the old link redirects', async () => {
    const m = await room('/admin/people-and-agents');
    expect(m.tabs.map((x) => x.id)).toEqual(['people', 'agents', 'teams']);
    expect(m.sum).toBe('2 people signed in, 1 named and not yet in, 2 agents at work for them.');
    const rows = m.people!.rows;
    expect(rows.find((r) => r.label === 'ada@example.com')).toMatchObject({ status: { text: 'Signed in' }, roles: ['Platform admin'] });
    expect(rows.find((r) => r.label === 'cy@example.com')?.status.text).toBe('Named, not yet in');
    expect(m.people!.filters.map((f) => [f.id, f.n])).toEqual([
      ['all', 3],
      ['in', 2],
      ['pending', 1],
      ['disabled', 0],
    ]);
    expect((await room('/admin/people-and-agents?show=pending')).people!.rows.map((r) => r.label)).toEqual(['cy@example.com']);
    const old = await t.app.request('/admin/people', { headers: ada.headers });
    expect([old.status, old.headers.get('location')]).toEqual([301, '/admin/people-and-agents']);
    expect((await t.app.request('/admin/people-and-agents', { headers: bob.headers })).status).toBe(403);
  });

  test('agents: each with its person, tokens, and what it may do alone; one named by an app id comes first', async () => {
    const m = (await room('/admin/people-and-agents?tab=agents')).agents!;
    expect(m.rows.map((r) => [r.name, r.unnamed])).toEqual([
      ['a1b2c3d4e5f6a7b8c9d0', true],
      ['Release helper', false],
    ]);
    expect(m.unnamed).toBe('1 agent goes by an app\'s id only. Give it a name people can read.');
    const h = m.rows[1]!;
    expect([h.person, h.tokens.map((x) => x.name), h.delegations.map((d) => [d.number, d.over, d.ends])]).toEqual(['ada@example.com', ['release key'], [[1, 'area payments', nextYear]]]);
  });

  test('an admin renames an agent and revokes its token; its person may rename it, nobody else', async () => {
    expect((await t.json(`/api/v1/agents/${unnamed}`, { method: 'PATCH', headers: bob.headers, body: JSON.stringify({ name: 'Mine now' }) })).status).toBe(404);
    const r = await t.json(`/api/v1/agents/${unnamed}`, { method: 'PATCH', headers: ada.headers, body: JSON.stringify({ name: 'Night triage' }) });
    expect([r.status, r.body['name']]).toEqual([200, 'Night triage']);
    const token = (await room('/admin/people-and-agents?tab=agents')).agents!.rows.find((x) => x.name === 'Release helper')!.tokens[0]!;
    expect((await t.app.request(`/api/v1/tokens/${token.id}`, { method: 'DELETE', headers: ada.headers })).status).toBe(204);
    const after = (await room('/admin/people-and-agents?tab=agents')).agents!;
    expect(after.unnamed).toBe('');
    expect(after.rows.map((x) => [x.name, x.tokens.length]).sort()).toEqual([
      ['Night triage', 0],
      ['Release helper', 0],
    ]);
  });

  test('teams: an admin makes one and adds a person', async () => {
    const made = await t.json('/api/v1/admin/teams', { method: 'POST', headers: ada.headers, body: JSON.stringify({ name: 'Release crew' }) });
    const id = made.body['id'] as string;
    expect((await t.app.request(`/api/v1/admin/teams/${id}/members/${bob.principal.userId}`, { method: 'PUT', headers: ada.headers })).status).toBe(204);
    const m = (await room('/admin/people-and-agents?tab=teams')).teams!;
    expect(m.rows.map((r) => [r.name, r.members.map((x) => x.id), r.group ?? ''])).toEqual([['Release crew', [bob.principal.userId], '']]);
    expect(m.people.map((p) => p.label)).toEqual(expect.arrayContaining(['ada@example.com', 'bob@example.com']));
  });
});
