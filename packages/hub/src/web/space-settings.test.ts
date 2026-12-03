/** A space's settings controls: each one's server path, and each shown only to the people its route lets use it. */
import { describe, expect, test } from 'bun:test';
import { testApp } from '../testing.ts';
import { randomId } from '../crypto.ts';

type T = Awaited<ReturnType<typeof testApp>>;

const page = async (t: T, path: string, headers: Record<string, string>): Promise<string> => (await t.app.request(path, { headers })).text();

async function seeded() {
  const t = await testApp();
  const admin = await t.bearer('root', { admin: true });
  const ada = await t.bearer('ada', { admin: false });
  const bo = await t.bearer('bo', { admin: false });
  const cy = await t.bearer('cy', { admin: false });
  await t.json('/api/v1/workspaces', { method: 'POST', headers: ada.headers, body: JSON.stringify({ name: 'Shop' }) });
  const members = (headers: Record<string, string>, list: { who: string; role: string }[]) => t.json('/api/v1/workspaces/shop/members', { method: 'PUT', headers, body: JSON.stringify({ members: list }) });
  const grantOf = async (userId: string) => (await t.ctx.db.query<{ role: string; origin: string }>("select g.role, g.origin from grants g join workspaces w on w.id = g.workspace_id where w.slug = 'shop' and g.subject_kind = 'user' and g.subject_id = $1", [userId]))[0];
  return { t, admin, ada, bo, cy, members, grantOf };
}

describe('member roles', () => {
  test('a role set through members goes down as well as up', async () => {
    const { ada, bo, members, grantOf } = await seeded();
    await members(ada.headers, [{ who: 'bo@example.com', role: 'author' }]);
    expect((await grantOf(bo.principal.userId))?.role).toBe('author');
    await members(ada.headers, [{ who: 'bo@example.com', role: 'viewer' }]);
    expect((await grantOf(bo.principal.userId))?.role).toBe('viewer');
  });

  test("a role set on an org chart grant makes it hand-set, so the chart's sync leaves it be", async () => {
    const { t, ada, cy, members, grantOf } = await seeded();
    const ws = (await t.ctx.db.query<{ id: string; org_id: string }>("select id, org_id from workspaces where slug = 'shop'"))[0]!;
    await t.ctx.db.query("insert into grants (id, org_id, workspace_id, role, subject_kind, subject_id, origin, via) values ($1, $2, $3, 'viewer', 'user', $4, 'tree', 'Shop team')", [randomId(), ws.org_id, ws.id, cy.principal.userId]);
    expect(await page(t, '/settings/spaces/shop', ada.headers)).toContain('A role set here is kept; the org chart stops changing it.');
    await members(ada.headers, [{ who: 'cy@example.com', role: 'author' }]);
    expect(await grantOf(cy.principal.userId)).toEqual({ role: 'author', origin: 'hand' });
  });

  test("a waiting invite's role changes through the same call", async () => {
    const { t, ada, members } = await seeded();
    await members(ada.headers, [{ who: 'new@example.com', role: 'viewer' }]);
    await members(ada.headers, [{ who: 'new@example.com', role: 'author' }]);
    expect((await t.ctx.db.query<{ role: string }>("select role from invites where email = 'new@example.com'"))[0]?.role).toBe('author');
  });

  test('each row but the owner has a role picker for an author, and none for a viewer', async () => {
    const { t, ada, bo, members } = await seeded();
    await members(ada.headers, [{ who: 'bo@example.com', role: 'viewer' }, { who: 'new@example.com', role: 'viewer' }]);
    const html = await page(t, '/settings/spaces/shop', ada.headers);
    expect(html).toContain('data-ws-role data-who="bo@example.com"');
    expect(html).toContain('data-ws-role data-who="new@example.com"');
    expect(html).not.toContain('data-who="ada@example.com"');
    expect(html).toContain('<span class="pill info">Owner</span>');
    await members(ada.headers, [{ who: 'bo@example.com', role: 'author' }]);
    await t.ctx.db.query("update grants set role = 'viewer' where subject_id = $1", [bo.principal.userId]);
    expect(await page(t, '/settings/spaces/shop', bo.headers)).not.toContain('data-ws-role data-');
  });
});

describe('where a space sits', () => {
  test('its owner sets its scope, program, level, and work kind in one route, and it shows in the activity', async () => {
    const { t, admin, ada } = await seeded();
    expect((await t.json('/api/v1/scopes', { method: 'PUT', headers: admin.headers, body: JSON.stringify({ source: 'hub', scopes: [{ id: 'retail', name: 'Retail', kind: 'department' }, { id: 'launch', name: 'Launch', kind: 'program' }] }) })).status).toBe(200);
    await t.json('/api/v1/workspaces/shop/documents', { method: 'POST', headers: ada.headers, body: JSON.stringify({ name: 'Order kind', yaml: 'title: Order\nkind: { prefix: ORD, name: Order, base: work-item }\nviews: []\n' }) });
    const put = (body: Record<string, unknown>, headers = ada.headers) => t.json('/api/v1/workspaces/shop/scope', { method: 'PUT', headers, body: JSON.stringify(body) });
    expect((await put({ scope: 'retail', program: 'launch', level: 'restricted', workKind: 'ORD' })).body['status']).toBe('saved');
    let ws = (await t.json('/api/v1/workspaces/shop', { headers: ada.headers })).body;
    expect(ws).toMatchObject({ level: 'restricted', workKind: 'ORD' });
    const row = (await t.ctx.db.query<{ scope: string; program: string }>("select scope, program from workspaces where slug = 'shop'"))[0];
    expect(row).toEqual({ scope: 'retail', program: 'launch' });
    // A part left out stays; null clears one.
    expect((await put({ level: null })).body['status']).toBe('saved');
    ws = (await t.json('/api/v1/workspaces/shop', { headers: ada.headers })).body;
    expect(ws).toMatchObject({ level: 'internal', workKind: 'ORD' });
    expect((await put({})).status).toBe(400);
    expect(await page(t, '/settings/spaces/shop', ada.headers)).toContain('changed where the workspace sits');
  });

  test('an author who is not the owner is refused, and sees no controls for it', async () => {
    const { t, ada, bo, members } = await seeded();
    await members(ada.headers, [{ who: 'bo@example.com', role: 'author' }]);
    expect((await t.json('/api/v1/workspaces/shop/scope', { method: 'PUT', headers: bo.headers, body: JSON.stringify({ level: 'general' }) })).status).toBe(403);
    const html = await page(t, '/settings/spaces/shop', bo.headers);
    expect(html).not.toContain('data-ws-field="level"');
    expect(html).not.toContain('/owner"');
    const own = await page(t, '/settings/spaces/shop', ada.headers);
    expect(own).toContain('data-ws-field="level"');
    expect(own).toContain('data-url="/api/v1/workspaces/shop/owner"');
  });
});

describe('how a space keeps diagrams and who hears of it', () => {
  test('an author sets versions kept, staleness, guest links, and notifications; a viewer reads them', async () => {
    const { t, ada, bo, members } = await seeded();
    const r = await t.json('/api/v1/workspaces/shop', { method: 'PATCH', headers: ada.headers, body: JSON.stringify({ settings: { retentionVersions: 20, freshnessDays: 14, guestLinks: false, notifications: { to: [{ person: 'bo@example.com' }, { group: 'ops' }], kinds: ['drift'] } } }) });
    expect(r.status).toBe(200);
    const html = await page(t, '/settings/spaces/shop', ada.headers);
    expect(html).toContain('name="settings.retentionVersions" type="number" min="1" max="1000" step="1" value="20"');
    expect(html).toContain('value="14"');
    expect(html).toContain('value="bo@example.com, group:ops"');
    expect(html).toContain('id="sp-notify"');
    await members(ada.headers, [{ who: 'bo@example.com', role: 'viewer' }]);
    const seen = await page(t, '/settings/spaces/shop', bo.headers);
    expect(seen).toContain('The last 20 versions of each diagram.');
    expect(seen).toContain('Off in this space.');
    expect(seen).not.toContain('name="settings.retentionVersions"');
  });
});
