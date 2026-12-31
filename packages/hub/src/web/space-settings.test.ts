/** A space's settings routes: a member's role moves both ways, only the owner sets where the space sits, and only the owner changes its instructions for Sprout. */
import { describe, expect, test } from 'bun:test';
import { world } from '../testing.ts';
import { randomId } from '../crypto.ts';

type Headers = Record<string, string>;

/** Ada owns the Shop space; Grace and a builder are people of the hub; an admin keeps the scope tree. */
const shop = world(async (t) => {
  const admin = (await t.bearer('admin', { admin: true })).headers;
  const ada = (await t.bearer('ada', { admin: false })).headers;
  const grace = await t.bearer('grace', { admin: false });
  const builder = await t.bearer('builder', { admin: false });
  await t.json('/api/v1/workspaces', { method: 'POST', headers: ada, body: JSON.stringify({ name: 'Shop' }) });
  return { admin, ada, grace: grace.headers, graceId: grace.principal.userId, builderId: builder.principal.userId };
});

async function seeded() {
  const t = await shop();
  const members = (headers: Headers, list: { who: string; role: string }[]) => t.json('/api/v1/workspaces/shop/members', { method: 'PUT', headers, body: JSON.stringify({ members: list }) });
  const grantOf = async (userId: string) => (await t.ctx.db.query<{ role: string; origin: string }>("select g.role, g.origin from grants g join workspaces w on w.id = g.workspace_id where w.slug = 'shop' and g.subject_kind = 'user' and g.subject_id = $1", [userId]))[0];
  return { t, ...t.made, members, grantOf };
}

describe('member roles', () => {
  test("a role set through members goes down as well as up, makes an org chart grant hand-set, and moves a waiting invite's role", async () => {
    const { t, ada, graceId, builderId, members, grantOf } = await seeded();
    await members(ada, [{ who: 'grace@example.com', role: 'author' }]);
    expect((await grantOf(graceId))?.role).toBe('author');
    await members(ada, [{ who: 'grace@example.com', role: 'viewer' }]);
    expect((await grantOf(graceId))?.role).toBe('viewer');
    // A grant the org chart keeps becomes hand-set once a person sets its role, so the chart's sync leaves it be.
    const ws = (await t.ctx.db.query<{ id: string; org_id: string }>("select id, org_id from workspaces where slug = 'shop'"))[0]!;
    await t.ctx.db.query("insert into grants (id, org_id, workspace_id, role, subject_kind, subject_id, origin, via) values ($1, $2, $3, 'viewer', 'user', $4, 'tree', 'Shop team')", [randomId(), ws.org_id, ws.id, builderId]);
    await members(ada, [{ who: 'builder@example.com', role: 'author' }]);
    expect(await grantOf(builderId)).toEqual({ role: 'author', origin: 'hand' });
    await members(ada, [{ who: 'new@example.com', role: 'viewer' }]);
    await members(ada, [{ who: 'new@example.com', role: 'author' }]);
    expect((await t.ctx.db.query<{ role: string }>("select role from invites where email = 'new@example.com'"))[0]?.role).toBe('author');
  });
});

describe('where a space sits', () => {
  test('only its owner sets its scope, program, level, and work kind, in one route; a part left out stays and null clears one', async () => {
    const { t, admin, ada, grace, members } = await seeded();
    expect((await t.json('/api/v1/scopes', { method: 'PUT', headers: admin, body: JSON.stringify({ source: 'hub', scopes: [{ id: 'retail', name: 'Retail', kind: 'department' }, { id: 'launch', name: 'Launch', kind: 'program' }] }) })).status).toBe(200);
    await t.json('/api/v1/workspaces/shop/documents', { method: 'POST', headers: ada, body: JSON.stringify({ name: 'Order kind', yaml: 'title: Order\nkind: { prefix: ORD, name: Order, base: work-item }\nviews: []\n' }) });
    const put = (body: Record<string, unknown>, headers = ada) => t.json('/api/v1/workspaces/shop/scope', { method: 'PUT', headers, body: JSON.stringify(body) });
    await members(ada, [{ who: 'grace@example.com', role: 'author' }]);
    expect((await put({ level: 'general' }, grace)).status).toBe(403);
    expect((await put({ scope: 'retail', program: 'launch', level: 'restricted', workKind: 'ORD' })).body['status']).toBe('saved');
    expect((await t.json('/api/v1/workspaces/shop', { headers: ada })).body).toMatchObject({ level: 'restricted', workKind: 'ORD' });
    expect((await t.ctx.db.query<{ scope: string; program: string }>("select scope, program from workspaces where slug = 'shop'"))[0]).toEqual({ scope: 'retail', program: 'launch' });
    expect((await put({ level: null })).body['status']).toBe('saved');
    expect((await t.json('/api/v1/workspaces/shop', { headers: ada })).body).toMatchObject({ level: 'internal', workKind: 'ORD' });
    expect((await put({})).status).toBe(400);
  });

  test("a person's own space is never restricted, so what it holds can always be exported", async () => {
    const { t, ada } = await seeded();
    const own = (await t.ctx.db.query<{ slug: string }>("select w.slug from workspaces w join users u on u.id = w.owner_user_id where w.kind = 'personal' and u.email = 'ada@example.com'"))[0]!.slug;
    const put = (level: string) => t.json(`/api/v1/workspaces/${own}/scope`, { method: 'PUT', headers: ada, body: JSON.stringify({ level }) });
    const refused = await put('restricted');
    expect(refused.status).toBe(400);
    expect(String(refused.body['error'])).toContain('restricted area inside it');
    expect((await put('general')).body['status']).toBe('saved');
    expect((await t.app.request(`/api/v1/workspaces/${own}/export`, { headers: ada })).status).toBe(200);
  });
});

describe("a space's instructions for Sprout", () => {
  test('its owner saves them, Sprout reads them next, and a member cannot change them', async () => {
    const { t, ada, grace, members } = await seeded();
    await members(ada, [{ who: 'grace@example.com', role: 'author' }]);
    const write = (headers: Headers, text: string) => t.json('/api/v1/text/write', { method: 'POST', headers, body: JSON.stringify({ writes: [{ address: 'instructions/shop', text }] }) });
    expect(((await write(ada, 'Name the shop order behind each answer.')).body['results'] as { status: string }[])[0]!.status).toBe('saved');
    // What Sprout is told where the work is in the space carries its layer, and in no space it does not.
    const told = async (query: string) => String((await t.json(`/api/v1/me/stack${query}`, { headers: grace })).body['text']);
    expect(await told('?space=shop')).toContain('Name the shop order behind each answer.');
    expect(await told('')).not.toContain('Name the shop order');
    expect(((await write(grace, 'Something else.')).body['results'] as { status: string }[])[0]!.status).not.toBe('saved');
    expect(String((await t.json('/api/v1/text/read?address=instructions/shop', { headers: ada })).body['text'])).toContain('Name the shop order behind each answer.');
  });
});
