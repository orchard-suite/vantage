import { describe, expect, test } from 'bun:test';
import { fakeFetch, testApp } from '../testing.ts';
import { DEFAULT_ORG } from '../auth/authenticate.ts';
import { notify, notifyPerson } from './notify.ts';

async function seeded() {
  const dispatch = fakeFetch([{ match: 'dispatch.example.test/v1/events', status: 202, json: { queued: 0, messages: 1, pages: 0, repeat: false } }]);
  const t = await testApp({ fetch: dispatch.fetch, env: { DISPATCH_URL: 'https://dispatch.example.test/', DISPATCH_TOKEN: 'vantage-token' } });
  const admin = await t.bearer('admin', { admin: true });
  const ada = await t.bearer('ada');
  const bob = await t.bearer('bob');
  const ws = ((await t.json('/api/v1/workspaces', { headers: ada.headers })).body['workspaces'] as { slug: string; id: string }[])[0]!;
  const reach = (only: string[] | null, headers = admin.headers) => t.json('/api/v1/admin/notices', { method: 'PUT', headers, body: JSON.stringify({ only }) });
  const tell = (userId: string) => notifyPerson(t.ctx, { orgId: DEFAULT_ORG, workspaceId: ws.id, userId, kind: 'bundle-ask', title: 'May I read it', body: 'The bundle.' });
  const told = async () => (await t.ctx.db.query<{ user_id: string | null }>('select user_id from notifications order by created_at')).map((r) => r.user_id);
  const sentTo = () => dispatch.calls.map((c) => (JSON.parse(c.body!) as { to?: unknown }).to);
  return { t, admin, ada, bob, ws, reach, tell, told, sentTo };
}

describe("an organization names who its notices reach (VAN-6004)", () => {
  test('only an admin sets the list, and anyone off it hears nothing, in the inbox or by email', async () => {
    const s = await seeded();
    expect((await s.reach(['ada@example.com'], s.bob.headers)).status).toBe(403);
    const set = await s.reach(['Ada@Example.com']);
    expect(set.status).toBe(200);
    expect(set.body['only']).toEqual(['ada@example.com']);
    expect((await s.t.json('/api/v1/admin/notices', { headers: s.admin.headers })).body['only']).toEqual(['ada@example.com']);

    expect((await s.tell(s.bob.principal.userId)).row).toBe(null);
    await (await s.tell(s.ada.principal.userId)).delivery;
    expect(await s.told()).toEqual([s.ada.principal.userId]);
    expect(s.sentTo()).toEqual([[{ person: 'ada@example.com' }]]);

    // Cleared, it reaches everyone again; nothing held back is sent later.
    expect((await s.reach(null)).body['only']).toBe(null);
    await (await s.tell(s.bob.principal.userId)).delivery;
    expect(await s.told()).toEqual([s.ada.principal.userId, s.bob.principal.userId]);
  });

  test("a workspace's own list reaches only its people on the organization's list, never a group, and sends nothing when no one is left", async () => {
    const s = await seeded();
    await s.t.json(`/api/v1/workspaces/${s.ws.slug}`, { method: 'PATCH', headers: s.ada.headers, body: JSON.stringify({ settings: { notifications: { to: [{ person: 'ada@example.com' }, { person: 'bob@example.com' }, { group: 'architects' }] } } }) });
    const failed = () => notify(s.t.ctx, { orgId: DEFAULT_ORG, workspaceId: s.ws.id, kind: 'publication-failed', title: 'A publication failed', body: 'It did.' });
    await s.reach(['ada@example.com']);
    await failed();
    expect(s.sentTo()).toEqual([[{ person: 'ada@example.com' }]]);
    await s.reach(['cy@example.com']);
    await failed();
    expect(s.sentTo()).toHaveLength(1);
    await s.reach(null);
    await failed();
    expect(s.sentTo()[1]).toEqual([{ person: 'ada@example.com' }, { person: 'bob@example.com' }, { group: 'architects' }]);
  });
});
