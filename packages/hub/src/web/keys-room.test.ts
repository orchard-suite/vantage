/** The Keys and secrets room: every token with its end, the hub's default end with its preview and who is told, secrets with what names them, guest links, and the move to space key codes. */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { pageModel, testApp, type TestApp } from '../testing.ts';

describe('the Keys and secrets room', () => {
  let t: TestApp;
  let ada: Awaited<ReturnType<TestApp['bearer']>>;
  let bob: Awaited<ReturnType<TestApp['bearer']>>;
  const room = async (path: string) => (await pageModel(t, path, ada.headers, 'admin-keys')).view;
  const told = async (userId: string) => (await t.ctx.db.query<{ title: string }>("select title from notifications where user_id = $1 and kind = 'token' order by created_at", [userId])).map((r) => r.title);

  beforeAll(async () => {
    t = await testApp();
    ada = await t.bearer('ada', { admin: true });
    bob = await t.bearer('bob');
    expect((await t.json('/api/v1/tokens', { method: 'POST', headers: bob.headers, body: JSON.stringify({ name: 'deploy script' }) })).status).toBe(201);
    const ws = (await t.json('/api/v1/workspaces', { method: 'POST', headers: ada.headers, body: JSON.stringify({ name: 'Harbor' }) })).body as { id: string; slug: string };
    await t.json(`/api/v1/workspaces/${ws.slug}/documents`, { method: 'POST', headers: ada.headers, body: JSON.stringify({ name: 'Port map', yaml: 'title: Port map\nviews: []\n' }) });
    expect((await t.json(`/api/v1/workspaces/${ws.slug}/documents/port-map/guest-links`, { method: 'POST', headers: ada.headers, body: JSON.stringify({ expiresInHours: 48 }) })).status).toBe(201);
    await t.json('/api/v1/secrets/forge-token', { method: 'PUT', headers: ada.headers, body: JSON.stringify({ value: 'not-a-real-token' }) });
    await t.json('/api/v1/secrets/unused-key', { method: 'PUT', headers: ada.headers, body: JSON.stringify({ value: 'not-a-real-key' }) });
    await t.ctx.db.query("insert into sources (id, org_id, workspace_id, name, slug, connector, config, client_id, enabled) values ('s1', 'default', $1, 'Forge', 'forge', 'github', '{\"repo\":\"harbor/port\",\"token\":\"forge-token\"}', 'client-1', true)", [ws.id]);
  }, 30_000);
  afterAll(async () => {
    await t.ctx.db.close();
  });

  test('every token shows its maker, reach, last use, and end; the ones with no end come first', async () => {
    const m = await room('/admin/keys');
    expect(m.tabs.map((x) => x.id)).toEqual(['tokens', 'secrets', 'links', 'rekey']);
    const k = m.tokens!;
    expect(k.policy).toBe('A new token never ends unless its maker picks a date.');
    expect(k.forever).toBe(k.rows.length);
    expect(k.rows.find((r) => r.name === 'deploy script')).toMatchObject({ maker: 'bob@example.com', what: 'Acts as its maker', reach: 'All its maker may do', tone: 'warn' });
    expect(k.rows.find((r) => r.name === 'deploy script')?.ends).toBeUndefined();
    expect((await t.app.request('/admin/keys', { headers: bob.headers })).status).toBe(403);
  });

  test('a default end previews what it dates and who is told, then dates them, tells each maker, and dates new tokens', async () => {
    const forever = (await room('/admin/keys')).tokens!.forever;
    const dry = (await t.json('/api/v1/admin/token-ends', { method: 'POST', headers: ada.headers, body: JSON.stringify({ days: 90 }) })).body as { dryRun: boolean; tokens: unknown[]; makers: { label: string }[]; ends: string };
    expect([dry.dryRun, dry.tokens.length, dry.makers.map((x) => x.label).sort()]).toEqual([true, forever, ['bob@example.com']]);
    expect((await room('/admin/keys')).tokens!.forever).toBe(forever);
    expect(await told(bob.principal.userId)).toEqual([]);
    const done = (await t.json('/api/v1/admin/token-ends', { method: 'POST', headers: ada.headers, body: JSON.stringify({ days: 90, dryRun: false }) })).body as { ends: string };
    const after = (await room('/admin/keys')).tokens!;
    expect([after.forever, after.policy]).toEqual([0, 'A new token ends after 90 days.']);
    expect(after.rows.find((r) => r.name === 'deploy script')?.ends).toBe(done.ends);
    expect(await told(bob.principal.userId)).toEqual([`2 tokens of yours end on ${done.ends}`]);
    expect(await told(ada.principal.userId)).toEqual([]);
    const made = (await t.json('/api/v1/tokens', { method: 'POST', headers: bob.headers, body: JSON.stringify({ name: 'later script' }) })).body as { expiresAt: string };
    expect(made.expiresAt.slice(0, 10)).toBe(done.ends);
  });

  test("an admin sets one token's end and its maker is told; a person may not set another's", async () => {
    const row = (await room('/admin/keys')).tokens!.rows.find((r) => r.name === 'deploy script')!;
    const set = await t.json(`/api/v1/tokens/${row.id}`, { method: 'PATCH', headers: ada.headers, body: JSON.stringify({ ends: '2027-01-31' }) });
    expect(set.body).toMatchObject({ ends: '2027-01-31', told: true });
    expect((await told(bob.principal.userId)).at(-1)).toBe('deploy script ends on 2027-01-31');
    const mine = (await room('/admin/keys')).tokens!.rows.find((r) => r.maker === 'ada@example.com')!;
    expect((await t.json(`/api/v1/tokens/${mine.id}`, { method: 'PATCH', headers: bob.headers, body: JSON.stringify({ ends: null }) })).status).toBe(404);
  });

  test('secrets name what uses them, beside the model key and the apps; guest links and key codes have their tabs', async () => {
    const s = (await room('/admin/keys?tab=secrets')).secrets!;
    expect(s.rows.map((r) => [r.name, r.usedBy])).toEqual([
      ['forge-token', ['connector Forge in harbor']],
      ['unused-key', []],
    ]);
    expect(s.model.text).toBe('No model key');
    const g = (await room('/admin/keys?tab=links')).links!;
    expect(g.rows.map((r) => [r.title, r.maker, r.line])).toEqual([['Port map', 'ada@example.com', '0 opens, no passcode']]);
    const r = (await room('/admin/keys?tab=rekey')).rekey!;
    expect(r.pending).toBe(0);
    expect(r.say).toContain("Every item carries its space's code");
  });
});
