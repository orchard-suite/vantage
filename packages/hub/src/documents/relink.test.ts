import { describe, expect, test } from 'bun:test';
import { headVersionOf, world } from '../testing.ts';
import { relinkText } from './relink.ts';

const MAP = (withSeam = true) => `title: Map
nodes:
  - { id: users, name: Users }
  - { id: catalog, name: Catalog }
relations:
  - { from: users, to: catalog, label: reads }
views:
  - id: whole
    title: The Whole Map
${withSeam ? `  - id: seam
    title: The Seam
    include: { nodes: [users, catalog] }
` : ''}`;

const PAGE = (slug: string) => `title: ${slug}
views:
  - id: ${slug}
    kind: doc
    title: ${slug}
    file: pages/${slug}.md
`;

/** The Team and Other spaces, the Map in Team. */
const spaces = world(async (t) => {
  const me = await t.bearer('reader', { admin: true });
  const space = async (name: string) => String((await t.json('/api/v1/workspaces', { method: 'POST', headers: me.headers, body: JSON.stringify({ name }) })).body['slug']);
  const team = await space('Team');
  const other = await space('Other');
  expect((await t.json(`/api/v1/workspaces/${team}/documents`, { method: 'POST', headers: me.headers, body: JSON.stringify({ yaml: MAP() }) })).status).toBe(201);
  return { team, other };
});

async function setup() {
  const t = await spaces();
  const me = await t.bearer('reader', { admin: true });
  const { team, other } = t.made;
  const create = (ws: string, body: Record<string, unknown>) => t.json(`/api/v1/workspaces/${ws}/documents`, { method: 'POST', headers: me.headers, body: JSON.stringify(body) });
  const put = async (ws: string, doc: string, body: Record<string, unknown>) => t.json(`/api/v1/workspaces/${ws}/documents/${doc}`, { method: 'PUT', headers: me.headers, body: JSON.stringify({ ...body, expectedVersion: await headVersionOf(t, ws, doc) }) });
  const page = async (ws: string, doc: string) => (await t.app.request(`/api/v1/workspaces/${ws}/documents/${doc}/pages?path=pages/${doc}.md`, { headers: me.headers })).text();
  return { t, me, team, other, create, put, page };
}

describe('moves and splits leave a trail, and old broken links never block a save (VANW-910)', () => {
  test('a link rewrite skips pictures', () => {
    expect(relinkText('[a](view:map>seam) and ![b](view:map>seam)', 'map', 'ops/map')).toBe('[a](view:ops/map>seam) and ![b](view:map>seam)');
  });

  test('a save is refused only for a broken link it adds, one broken before warns, and a page links a view of another space but never a box', async () => {
    const s = await setup();
    // A page links a view of another space, never a box of it.
    const ok = await s.create(s.other, { yaml: PAGE('notes'), pages: { 'pages/notes.md': `See [the seam](view:${s.team}/map>seam).` } });
    expect(ok.status).toBe(201);
    expect(await s.page(s.other, 'notes')).toContain(`view:${s.team}/map>seam`);
    const missing = await s.create(s.other, { yaml: PAGE('nope'), pages: { 'pages/nope.md': `See [x](view:${s.team}/map>nope).` } });
    expect(missing.status).toBe(422);
    const box = await s.create(s.other, { yaml: PAGE('box'), pages: { 'pages/box.md': `The [[${s.team}/map>catalog]].` } });
    expect(box.status).toBe(422);
    expect(JSON.stringify(box.body)).toContain('a page only links a view of another space');

    // Then the seam goes, and the guide's link to it breaks.
    expect((await s.create(s.team, { yaml: PAGE('guide'), pages: { 'pages/guide.md': 'See [the seam](view:map>seam).' } })).status).toBe(201);
    expect((await s.put(s.team, 'map', { yaml: MAP(false) })).status).toBe(200);
    const edit = await s.put(s.team, 'guide', { yaml: PAGE('guide'), pages: { 'pages/guide.md': 'See [the seam](view:map>seam). One more line.' } });
    expect(edit.status).toBe(200);
    const added = await s.put(s.team, 'guide', { yaml: PAGE('guide'), pages: { 'pages/guide.md': 'See [the seam](view:map>seam) and [gone](view:map>nope).' } });
    expect(added.status).toBe(422);
    expect(JSON.stringify(added.body)).toContain('view map>nope');
    expect(JSON.stringify(added.body)).not.toContain('view map>seam');
  });

  test('a move to another space rewrites the links that named it, and lists what cannot follow', async () => {
    const s = await setup();
    expect((await s.create(s.team, { yaml: PAGE('guide'), pages: { 'pages/guide.md': 'See [the seam](view:map>seam).' } })).status).toBe(201);
    expect((await s.create(s.team, { yaml: PAGE('story'), pages: { 'pages/story.md': '![The seam](view:map>seam)' } })).status).toBe(201);
    const id = (await s.t.ctx.db.query<{ id: string }>("select id from documents where slug = 'map'"))[0]!.id;
    const moved = await s.t.json(`/api/v1/documents/${id}/move`, { method: 'POST', headers: s.me.headers, body: JSON.stringify({ workspace: s.other }) });
    expect(moved.status).toBe(200);
    const relinked = moved.body['relinked'] as { rewritten: string[]; left: string[] };
    expect(relinked.rewritten).toEqual([`${s.team}/guide`]);
    expect(relinked.left.join('\n')).toContain(`${s.team}/story#story: figure map>seam`);
    expect(await s.page(s.team, 'guide')).toContain(`view:${s.other}/map>seam`);

    // A link by the path of a page's file finds only a page of its own space, so its words stay and it is listed.
    expect((await s.create(s.team, { yaml: PAGE('index'), pages: { 'pages/index.md': 'See [the guide](../guide/guide.md).' } })).status).toBe(201);
    const guide = (await s.t.ctx.db.query<{ id: string }>("select id from documents where slug = 'guide'"))[0]!.id;
    const gone = await s.t.json(`/api/v1/documents/${guide}/move`, { method: 'POST', headers: s.me.headers, body: JSON.stringify({ workspace: s.other }) });
    expect(gone.status).toBe(200);
    expect((gone.body['relinked'] as { left: string[] }).left.join('\n')).toContain('guide/guide.md');
    expect(await s.page(s.team, 'index')).toContain('(../guide/guide.md)');
  });

  test('a move leaves the links it rewrites credited to their author, and an admin credits their cleanup to the author (VAN-3185)', async () => {
    const s = await setup();
    const writer = await s.t.bearer('writer', { admin: true });
    const made = await s.t.json(`/api/v1/workspaces/${s.team}/documents`, { method: 'POST', headers: writer.headers, body: JSON.stringify({ yaml: PAGE('guide'), pages: { 'pages/guide.md': 'See [the seam](view:map>seam).' } }) });
    expect(made.status).toBe(201);
    const id = (await s.t.ctx.db.query<{ id: string }>("select id from documents where slug = 'map'"))[0]!.id;
    expect((await s.t.json(`/api/v1/documents/${id}/move`, { method: 'POST', headers: s.me.headers, body: JSON.stringify({ workspace: s.other }) })).status).toBe(200);
    const credits = (slug: string) => s.t.ctx.db.query<{ author_user_id: string; credit_user_id: string }>('select v.author_user_id, v.credit_user_id from versions v join documents d on d.head_version_id = v.id where d.slug = $1', [slug]);
    expect(await credits('guide')).toEqual([{ author_user_id: s.me.principal.userId, credit_user_id: writer.principal.userId }]);

    const credit = (dryRun: boolean) => s.t.json('/api/v1/admin/credit', { method: 'POST', headers: s.me.headers, body: JSON.stringify({ workspace: s.other, documents: ['map'], to: 'writer@example.com', dryRun }) });
    expect((await credit(true)).body['credited']).toEqual([{ document: 'map', versions: 1, made: true }]);
    expect((await credits('map'))[0]!.credit_user_id).toBe(s.me.principal.userId);
    expect((await credit(false)).status).toBe(200);
    expect(await credits('map')).toEqual([{ author_user_id: s.me.principal.userId, credit_user_id: writer.principal.userId }]);
    expect((await s.t.ctx.db.query<{ created_by: string }>("select created_by from documents where slug = 'map'"))[0]!.created_by).toBe(writer.principal.userId);
    const reader = await s.t.bearer('reader2');
    expect((await s.t.json('/api/v1/admin/credit', { method: 'POST', headers: reader.headers, body: JSON.stringify({ workspace: s.other, to: 'writer@example.com', dryRun: false }) })).status).toBe(403);
  });

  test('a deleted document answers with where the views it held went, for agents and in the browser', async () => {
    const s = await setup();
    expect((await s.create(s.other, { yaml: MAP().replace('title: Map', 'title: Atlas') })).status).toBe(201);
    const id = (await s.t.ctx.db.query<{ id: string }>("select d.id from documents d join workspaces w on w.id = d.workspace_id where d.slug = 'map' and w.slug = $1", [s.team]))[0]!.id;
    const split = await s.t.json(`/api/v1/documents/${id}/move`, { method: 'POST', headers: s.me.headers, body: JSON.stringify({ views: ['seam'], into: `${s.other}/atlas` }) });
    expect(split.status).toBe(200);
    expect((await s.t.app.request(`/api/v1/workspaces/${s.team}/documents/map`, { method: 'DELETE', headers: s.me.headers })).status).toBeLessThan(300);
    const gone = await s.t.json(`/api/v1/workspaces/${s.team}/documents/map`, { headers: s.me.headers });
    expect(gone.status).toBe(410);
    expect(String(gone.body['error'])).toContain(`what it held is now at ${s.other}/atlas#seam`);
    // The app's frame shows the hub's words when they name what still exists.
    expect(gone.body['details']).toMatchObject({ exists: true, went: [`${s.other}/atlas#seam`] });
  });
});
