import { describe, expect, test } from 'bun:test';
import { frameOf, testUser, pageModel, spaceSettings } from '../testing.ts';
import { panelGroups } from '../web/shell-groups.ts';
import { sourceById } from './repo.ts';
import { connectorFileKey } from '../api/push.ts';
import { f, MAPPING, SHA, seeded, ticket, who } from './mirror-kit.ts';

let n = 0;
const keyed = (h: Record<string, string>): Record<string, string> => ({ ...h, 'idempotency-key': `k${++n}` });

const item = async (s: Awaited<ReturnType<typeof seeded>>, key: string) => (await s.t.json(`/api/v1/items/${key}`, { headers: s.ada.headers })).body;

describe('a Jira project mirrors into a workspace of its own (VAN-3076)', () => {
  test('every issue becomes an item with its fields, comments, links, files, and provenance, numbered as in Jira', async () => {
    const s = await seeded();
    const r = await s.push([
      ticket('SHOP-7', { title: 'Checkout epic', comments: [{ id: 'c1', author: { login: 'acct-bob', name: 'Bob' }, at: '2026-01-03T00:00:00.000Z', text: 'Started.' }], attachments: [{ id: 'att1', name: 'shot.png', url: 'https://example.atlassian.net/att1', contentType: 'image/png', sha256: SHA }] }),
      ticket('SHOP-8', { fields: { 'Issue Type': f('Task'), Status: f('In Progress'), Assignee: who('acct-bob'), Priority: f('Medium') }, links: [{ type: 'subtask-of', key: 'SHOP-7' }, { type: 'depends-on', key: 'SHOP-9' }] }),
    ]);
    expect(r).toMatchObject({ created: 2, changed: 0, notes: 1, files: 1, warnings: [] });
    const epic = await s.t.ctx.db.query<{ key: string; ref: string; state: string; title: string }>('select key, ref, state, title from items where workspace_id = $1 order by key', [s.workspaceId]);
    expect(epic.map((x) => [x.key, x.ref, x.state])).toEqual([['SHOP-7', 'SHOP-7', 'open'], ['SHOP-8', 'SHOP-8', 'doing']]);
    const created = (await s.t.ctx.db.query<{ data: { imported: { tracker: string; url: string } } }>("select e.data from item_events e join items i on i.id = e.item_id where i.key = 'SHOP-7' and e.type = 'created'"))[0]!;
    expect(created.data.imported).toMatchObject({ tracker: 'jira', url: 'https://example.atlassian.net/browse/SHOP-7' });
    const files = await s.t.ctx.db.query<{ name: string; ref: string }>("select f.name, f.ref from item_files f join items i on i.id = f.item_id where i.key = 'SHOP-7'");
    expect(files).toEqual([{ name: 'shot.png', ref: 'att1' }]);
    expect(await s.t.ctx.blob.get((await s.t.ctx.db.query<{ blob_key: string }>('select blob_key from item_files'))[0]!.blob_key)).toEqual(new TextEncoder().encode('a picture'));
    const child = await item(s, 'SHOP-8');
    expect(JSON.stringify(child)).toContain('SHOP-7');

    // The ticket it waits on comes in a later batch, and the link is made then.
    const later = await s.push([ticket('SHOP-9')]);
    expect(later.linked).toBe(1);
    const links = await s.t.ctx.db.query<{ rel: string; target: string }>("select l.rel, t.key as target from item_links l join items i on i.id = l.item_id join items t on t.id = l.target where i.key = 'SHOP-8' order by l.rel");
    expect(links).toEqual([{ rel: 'part-of', target: 'SHOP-7' }, { rel: 'waits-on', target: 'SHOP-9' }]);
  });

  test('a re-read writes only what changed, each comment and file once, and follows a new parent', async () => {
    const s = await seeded();
    const first = ticket('SHOP-1', { comments: [{ id: 'c1', at: '2026-01-03T00:00:00.000Z', text: 'One.' }] });
    await s.push([first, ticket('SHOP-8'), ticket('SHOP-3', { links: [{ type: 'subtask-of', key: 'SHOP-1' }] })]);
    expect(await s.push([first])).toMatchObject({ created: 0, changed: 0, unchanged: 1, notes: 0 });
    const moved = await s.push([
      ticket('SHOP-1', { title: 'Renamed', fields: { 'Issue Type': f('Task'), Status: f('Done'), Assignee: who('acct-bob'), Priority: f('Medium') }, comments: [...first.comments, { id: 'c2', at: '2026-01-04T00:00:00.000Z', text: 'Two.' }], updated: '2026-01-05T00:00:00.000Z' }),
      ticket('SHOP-3', { links: [{ type: 'subtask-of', key: 'SHOP-8' }] }),
    ]);
    expect(moved).toMatchObject({ changed: 1, notes: 1 });
    const row = (await s.t.ctx.db.query<{ title: string; state: string; notes: number }>("select title, state, (select count(*)::int from item_events e where e.item_id = i.id and e.type = 'noted') as notes from items i where key = 'SHOP-1'"))[0]!;
    expect(row).toEqual({ title: 'Renamed', state: 'done', notes: 2 });
    const parent = await s.t.ctx.db.query<{ target: string }>("select t.key as target from item_links l join items i on i.id = l.item_id join items t on t.id = l.target where i.key = 'SHOP-3' and l.rel = 'part-of'");
    expect(parent).toEqual([{ target: 'SHOP-8' }]);
    const mirrored = await s.t.ctx.db.query<{ actor_id: string; actor_kind: string }>("select actor_id, actor_kind from item_events where type = 'mirrored'");
    expect(mirrored).toEqual([{ actor_id: 'connector:jm1', actor_kind: 'app' }]);
  });

  test('a live mirror refuses every edit, even from its owner and the item\'s owner, and reads as before', async () => {
    const s = await seeded();
    await s.push([ticket('SHOP-1')]);
    const edit = await s.t.json('/api/v1/items', { method: 'PUT', headers: keyed(s.ada.headers), body: JSON.stringify({ item: 'SHOP-1', title: 'Mine now' }) });
    expect(edit.status).toBe(403);
    expect(String(edit.body['error'])).toBe('SHOP-1 is mirrored from Jira, SHOP-1, and is read-only in Vantage. Change it in Jira: https://example.atlassian.net/browse/SHOP-1');
    const note = await s.t.json('/api/v1/items/SHOP-1/notes', { method: 'POST', headers: keyed(s.ada.headers), body: JSON.stringify({ text: 'hello' }) });
    expect(note.status).toBe(403);
    const made = await s.t.json('/api/v1/items', { method: 'PUT', headers: keyed(s.ada.headers), body: JSON.stringify({ kind: 'shop-jira/shop', title: 'A new one' }) });
    expect(made.status).toBe(403);
    const doc = await s.t.json(`/api/v1/workspaces/${s.mirror}/documents`, { method: 'POST', headers: s.ada.headers, body: JSON.stringify({ yaml: 'title: Notes\nnodes: [{ name: A }]\nviews: []\n' }) });
    expect(doc.status).toBe(403);
    expect((await s.t.json('/api/v1/items/SHOP-1', { headers: s.ada.headers })).status).toBe(200);
    const listed = (await s.t.json('/api/v1/workspaces', { headers: s.ada.headers })).body['workspaces'] as { slug: string; role: string; lock?: string; sister?: string }[];
    expect(listed.find((w) => w.slug === s.mirror)).toMatchObject({ role: 'viewer', lock: 'mirror', sister: s.native });
  });

  test('cutover keeps every item and its provenance, stops the connector, and the workspace takes writes at once', async () => {
    const s = await seeded();
    await s.push([ticket('SHOP-1')]);
    const cut = await s.t.json(`/api/v1/workspaces/${s.mirror}/mirror`, { method: 'DELETE', headers: s.ada.headers });
    expect(cut.body).toMatchObject({ live: false, items: 1, project: 'SHOP' });
    expect((await sourceById(s.t.ctx.db, 'jm1'))!.enabled).toBe(false);
    const edit = await s.t.json('/api/v1/items', { method: 'PUT', headers: keyed(s.ada.headers), body: JSON.stringify({ item: 'SHOP-1', title: 'Ours now' }) });
    expect(edit.status).toBeLessThan(300);
    expect((await s.t.ctx.db.query<{ ref: string; title: string }>("select ref, title from items where key = 'SHOP-1'"))[0]).toEqual({ ref: 'SHOP-1', title: 'Ours now' });
    // A batch that comes after the cutover writes nothing.
    expect((await s.push([ticket('SHOP-1', { title: 'From Jira' })])).warnings[0]).toContain('no live mirror');
    expect((await s.t.json(`/api/v1/workspaces/${s.mirror}/mirror`, { method: 'PUT', headers: s.ada.headers, body: JSON.stringify({ connector: 'jira', kind: 'shop', mapping: MAPPING }) })).status).toBe(409);
  });

  test('the read-only switch is refused on a live mirror and locks any other workspace until it is turned off', async () => {
    const s = await seeded();
    expect((await s.t.json(`/api/v1/workspaces/${s.mirror}/read-only`, { method: 'PUT', headers: s.ada.headers, body: JSON.stringify({ on: true }) })).status).toBe(409);
    expect((await s.t.json(`/api/v1/workspaces/${s.native}/read-only`, { method: 'PUT', headers: s.bob.headers, body: JSON.stringify({ on: true }) })).status).toBe(403);
    expect((await s.t.json(`/api/v1/workspaces/${s.native}/read-only`, { method: 'PUT', headers: s.ada.headers, body: JSON.stringify({ on: true }) })).status).toBe(204);
    const doc = await s.t.json(`/api/v1/workspaces/${s.native}/documents`, { method: 'POST', headers: s.ada.headers, body: JSON.stringify({ yaml: 'title: Notes\nnodes: [{ name: A }]\nviews: []\n' }) });
    expect(doc.status).toBe(403);
    expect(String(doc.body['error'])).toContain('read-only');
    expect((await s.t.json(`/api/v1/workspaces/${s.native}/read-only`, { method: 'PUT', headers: s.ada.headers, body: JSON.stringify({ on: false }) })).status).toBe(204);
    expect((await s.t.json(`/api/v1/workspaces/${s.native}/documents`, { method: 'POST', headers: s.ada.headers, body: JSON.stringify({ yaml: 'title: Notes\nnodes: [{ name: A }]\nviews: []\n' }) })).status).toBe(201);
    // Once the mirror is cut over its own switch works.
    await s.t.json(`/api/v1/workspaces/${s.mirror}/mirror`, { method: 'DELETE', headers: s.ada.headers });
    expect((await s.t.json(`/api/v1/workspaces/${s.mirror}/read-only`, { method: 'PUT', headers: s.ada.headers, body: JSON.stringify({ on: true }) })).status).toBe(204);
  });

  test('the sister lists its mirrors, and a mirror cannot be a sister', async () => {
    const s = await seeded();
    const native = (await s.t.json(`/api/v1/workspaces/${s.native}`, { headers: s.ada.headers })).body;
    expect(native['mirrors']).toEqual([{ slug: s.mirror, name: 'Shop Jira', tracker: 'jira', project: 'SHOP', live: true }]);
    expect((await s.t.json(`/api/v1/workspaces/${s.native}/sister`, { method: 'PUT', headers: s.ada.headers, body: JSON.stringify({ sister: s.mirror }) })).status).toBe(400);
  });

  test('an agent sets members in bulk, also while the workspace is locked', async () => {
    const s = await seeded();
    await testUser(s.t.ctx, 'cy');
    const r = await s.t.json(`/api/v1/workspaces/${s.mirror}/members`, { method: 'PUT', headers: s.ada.headers, body: JSON.stringify({ members: [{ who: 'bob@example.com', role: 'viewer' }, { who: 'new@example.com', role: 'viewer' }, { who: 'team:nobody', role: 'viewer' }] }) });
    expect(r.body).toEqual({ granted: 1, invited: 1, removed: 0, refused: ['team:nobody: no such team'] });
    expect((await s.t.json(`/api/v1/items?kind=shop-jira/shop`, { headers: s.bob.headers })).status).toBe(200);
    const replaced = await s.t.json(`/api/v1/workspaces/${s.mirror}/members`, { method: 'PUT', headers: s.ada.headers, body: JSON.stringify({ members: [{ who: 'cy@example.com', role: 'viewer' }], replace: true }) });
    expect(replaced.body).toMatchObject({ granted: 1, invited: 0, removed: 2 });
    expect((await s.t.json(`/api/v1/workspaces/${s.mirror}`, { headers: s.bob.headers })).status).toBe(403);
  });

  test('the panel hides a mirror its reader holds nothing in and lists it after its sister once shown; the pages show its lock and disable read-only on it', async () => {
    const s = await seeded();
    // Bob holds the one ticket, so Ada holds nothing in the mirror.
    await s.push([ticket('SHOP-1', { fields: { 'Issue Type': f('Task'), Status: f('To Do'), Assignee: who('acct-bob'), Priority: f('High') } })]);
    const page = async (path: string): Promise<string> => (await s.t.app.request(path, { headers: s.ada.headers })).text();
    const panel = async () => {
      const f = await frameOf(s.t, s.ada.headers);
      return panelGroups(f.workspaces, f.shell.spaces, f.shell.scopes, f.shell.prefs['spaces.hidden'], undefined);
    };
    expect((await panel()).hidden.map((w) => w.slug)).toEqual([s.mirror]);
    await s.t.json('/api/v1/me/prefs', { method: 'PUT', headers: s.ada.headers, body: JSON.stringify({ 'spaces.hidden': { hide: [], show: [s.mirror] } }) });
    const shown = await panel();
    const rows = shown.groups.flatMap((g) => g.rows.map((w) => w.slug));
    expect(rows.indexOf(s.native)).toBeGreaterThan(-1);
    expect(rows.indexOf(s.mirror)).toBe(rows.indexOf(s.native) + 1);
    expect(shown.hidden).toEqual([]);
    const head = (await pageModel(s.t, `/w/${s.native}`, s.ada.headers, 'room')).view.head;
    expect(head.copies).toEqual([{ slug: s.mirror, name: expect.any(String), from: { tracker: 'Jira', project: 'SHOP', live: true } }]);
    const settings = await spaceSettings(s.t, s.mirror, s.ada.headers);
    expect(settings.lock).toMatchObject({ mirror: { tracker: 'Jira', project: 'SHOP' } });
    expect(settings.access?.readOnly).toMatchObject({ on: false, usable: false });
    expect(settings.access?.source?.switchOver).toContain('Switch over from Jira SHOP?');
    expect((await spaceSettings(s.t, s.native, s.ada.headers)).access?.readOnly).toMatchObject({ on: false, usable: true });
    const item = await page(`/w/${s.mirror}/work/SHOP-1`);
    expect(item).toContain('Mirrored from Jira SHOP-1');
    const text = (await s.t.json('/api/v1/items/SHOP-1', { headers: s.ada.headers })).body;
    expect(JSON.stringify(text)).toContain('https://example.atlassian.net/browse/SHOP-1');
  });
  test("a mail attachment's folded MIME type is stored and served bare, and a file with no bytes still attaches", async () => {
    const s = await seeded();
    const empty = 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855';
    const org = (await s.t.ctx.db.query<{ org_id: string }>('select org_id from workspaces where id = $1', [s.workspaceId]))[0]!.org_id;
    await s.t.ctx.blob.put(connectorFileKey(org, 'jm1', empty), new Uint8Array(), 'application/octet-stream');
    const folded = 'image/jpeg;\r\n\tname=image1.jpeg;\r\n\tx-apple-part-url=516F0000-AAAA';
    const r = await s.push([ticket('SHOP-4', { attachments: [{ id: 'att9', name: 'image1.jpeg', url: 'https://example.atlassian.net/att9', size: 0, contentType: folded, sha256: empty }] })]);
    expect(r).toMatchObject({ created: 1, files: 1 });
    const row = (await s.t.ctx.db.query<{ id: string; content_type: string; size: number }>("select f.id, f.content_type, f.size from item_files f join items i on i.id = f.item_id where i.key = 'SHOP-4'"))[0]!;
    expect(row).toMatchObject({ content_type: 'image/jpeg', size: 0 });
    // A row stored before types were made bare is still served with a header a client takes.
    await s.t.ctx.db.query('update item_files set content_type = $1 where id = $2', [folded, row.id]);
    const back = await s.t.app.request(`/api/v1/items/SHOP-4/files/${row.id}`, { headers: s.ada.headers });
    expect(back.status).toBe(200);
    expect(back.headers.get('content-type')).toBe('image/jpeg');
    expect((await back.arrayBuffer()).byteLength).toBe(0);
  });
});
