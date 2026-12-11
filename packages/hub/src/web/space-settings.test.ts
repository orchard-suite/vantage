/** A space's settings controls: each one's server path, and each shown only to the people its route lets use it. */
import { describe, expect, test } from 'bun:test';
import { spaceSettings, testApp } from '../testing.ts';
import { randomId } from '../crypto.ts';

type T = Awaited<ReturnType<typeof testApp>>;

const page = (t: T, headers: Record<string, string>) => spaceSettings(t, 'shop', headers);
const picks = (m: Awaited<ReturnType<typeof page>>) => (m.members?.rows ?? []).flatMap((r) => (r.pick && 'who' in r.pick ? [r.pick.who] : []));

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
    const m = (await page(t, ada.headers)).members!;
    expect(m.author).toBe(true);
    expect(m.rows.find((r) => r.name.startsWith('cy'))?.how).toEqual({ tree: 'Shop team' });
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
    const own = await page(t, ada.headers);
    expect(picks(own)).toEqual(expect.arrayContaining(['bo@example.com', 'new@example.com']));
    expect(picks(own)).not.toContain('ada@example.com');
    expect(own.members?.rows.filter((r) => 'owner' in r.how)).toHaveLength(1);
    await members(ada.headers, [{ who: 'bo@example.com', role: 'author' }]);
    await t.ctx.db.query("update grants set role = 'viewer' where subject_id = $1", [bo.principal.userId]);
    expect(picks(await page(t, bo.headers))).toEqual([]);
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
    expect((await page(t, ada.headers)).activity.map((a) => a.verb)).toContain('changed where the workspace sits');
  });

  test('an author who is not the owner is refused, and sees no controls for it', async () => {
    const { t, ada, bo, members } = await seeded();
    await members(ada.headers, [{ who: 'bo@example.com', role: 'author' }]);
    expect((await t.json('/api/v1/workspaces/shop/scope', { method: 'PUT', headers: bo.headers, body: JSON.stringify({ level: 'general' }) })).status).toBe(403);
    const theirs = (await page(t, bo.headers)).general;
    expect(theirs.place).toMatchObject({ area: false, edit: false });
    expect(theirs.owner.handOver).toBe(false);
    const own = (await page(t, ada.headers)).general;
    expect(own.place).toMatchObject({ area: false, edit: true });
    expect(own.owner.handOver).toBe(true);
  });
});

describe('how a space keeps diagrams and who hears of it', () => {
  test('an author sets versions kept, staleness, guest links, and notifications; a viewer reads them', async () => {
    const { t, ada, bo, members } = await seeded();
    const r = await t.json('/api/v1/workspaces/shop', { method: 'PATCH', headers: ada.headers, body: JSON.stringify({ settings: { retentionVersions: 20, freshnessDays: 14, guestLinks: false, notifications: { to: [{ person: 'bo@example.com' }, { group: 'ops' }], kinds: ['drift'] } } }) });
    expect(r.status).toBe(200);
    const own = await page(t, ada.headers);
    expect(own.general.keeping).toMatchObject({ edit: true, keep: 20, fresh: 14, guest: false });
    expect(own.notify).toMatchObject({ edit: true, to: 'bo@example.com, group:ops' });
    expect(own.notify?.kinds.filter((k) => k.on).map((k) => k.kind)).toEqual(['drift']);
    await members(ada.headers, [{ who: 'bo@example.com', role: 'viewer' }]);
    const seen = await page(t, bo.headers);
    expect(seen.general.keeping).toMatchObject({ edit: false, keep: 20, guest: false });
    expect(seen.notify?.edit).toBe(false);
  });
});

describe('the board a space opens on (VAN-5034)', () => {
  test('an author pins one of its boards, a board of no space is refused, and null unpins it', async () => {
    const { t, ada } = await seeded();
    const send = (body: unknown) => t.json('/api/v1/workspaces/shop', { method: 'PATCH', headers: ada.headers, body: JSON.stringify(body) });
    for (const [name, prefix] of [['Shop work', 'SHW'], ['Shop roadmap', 'SHR']])
      await t.json('/api/v1/workspaces/shop/documents', { method: 'POST', headers: { 'idempotency-key': randomId(), ...ada.headers }, body: JSON.stringify({ name: `${name} kind`, yaml: `title: ${name}\nkind: { prefix: ${prefix}, name: ${name}, base: work-item }\nviews: []\n` }) });
    expect((await page(t, ada.headers)).general.keeping.boards.map((b) => b.address)).toEqual(['shop/shop-roadmap-kind', 'shop/shop-work-kind']);
    expect((await send({ settings: { board: 'SHR' } })).status).toBe(200);
    expect((await page(t, ada.headers)).general.keeping.board).toBe('shop/shop-roadmap-kind');
    expect((await send({ settings: { board: 'NOPE' } })).status).toBe(400);
    expect((await send({ settings: { board: null } })).status).toBe(200);
    expect((await page(t, ada.headers)).general.keeping.board).toBeUndefined();
  });
});

describe("a space's instructions for Sprout", () => {
  test('its owner saves them, Sprout reads them next, and a member reads them and cannot change them', async () => {
    const { t, ada, bo, members } = await seeded();
    await members(ada.headers, [{ who: 'bo@example.com', role: 'author' }]);
    expect((await page(t, ada.headers)).sprout).toMatchObject({ address: 'instructions/shop', owner: true, text: '', version: 0 });
    const write = (headers: Record<string, string>, text: string) => t.json('/api/v1/text/write', { method: 'POST', headers, body: JSON.stringify({ writes: [{ address: 'instructions/shop', text }] }) });
    expect(((await write(ada.headers, 'Name the shop order behind each answer.')).body['results'] as { status: string }[])[0]!.status).toBe('saved');
    const own = (await page(t, ada.headers)).sprout!;
    expect(own).toMatchObject({ text: 'Name the shop order behind each answer.', version: 1, by: 'ada@example.com' });
    // What Sprout is told in a new conversation carries the space's layer.
    const told = await t.json('/api/v1/text/read?address=instructions/%40me', { headers: bo.headers });
    expect(String(told.body['text'])).toContain('Name the shop order behind each answer.');
    const theirs = (await page(t, bo.headers)).sprout!;
    expect(theirs).toMatchObject({ owner: false, text: 'Name the shop order behind each answer.', version: 1 });
    expect(JSON.stringify((await write(bo.headers, 'Something else.')).body)).toContain("only shop's owner or an admin changes its instructions");
    expect((await page(t, ada.headers)).sprout!.version).toBe(1);
  });
});
