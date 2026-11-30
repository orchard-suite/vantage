import { describe, expect, test } from 'bun:test';
import type { Ticket } from '@vantage/connectors';
import { testApp, testUser } from '../testing.ts';
import { connectorFileKey } from '../api/push.ts';
import { mirrorTickets } from './mirror.ts';
import { sourceById } from './repo.ts';

const SHOP = `title: Shop
kind:
  prefix: SHOP
  name: Shop
  base: work-item
  parts: [SHOP]
  labels:
    - { name: priority, type: choice, choices: [high, medium, low] }
views: []
`;

const MAPPING = `
type: Issue Type
state: Status
states:
  SHOP: { To Do: open, In Progress: doing, Done: done }
owner: Assignee
people: { acct-ada: ada@example.com, acct-bob: bob@example.com }
labels:
  Priority: { label: priority, values: { High: high, Medium: medium } }
`;

const f = (v: string) => ({ type: 'choice' as const, values: [v] });
const who = (login: string) => ({ type: 'people' as const, people: [{ login }] });
const SHA = 'a'.repeat(64);

function ticket(key: string, over: Partial<Ticket> = {}): Ticket {
  return { key, url: `https://example.atlassian.net/browse/${key}`, title: `Ticket ${key}`, body: 'What to do.', created: '2026-01-01T00:00:00.000Z', updated: '2026-01-02T00:00:00.000Z', fields: { 'Issue Type': f('Task'), Status: f('To Do'), Assignee: who('acct-ada'), Priority: f('High') }, links: [], comments: [], attachments: [], ...over };
}

async function seeded() {
  const t = await testApp();
  const ada = await t.bearer('ada');
  const bob = await t.bearer('bob');
  const make = async (name: string): Promise<string> => {
    const r = await t.json('/api/v1/workspaces', { method: 'POST', headers: ada.headers, body: JSON.stringify({ name }) });
    expect(r.status).toBe(201);
    return String(r.body['slug']);
  };
  const native = await make('Shop');
  const mirror = await make('Shop Jira');
  expect((await t.json(`/api/v1/workspaces/${mirror}/documents`, { method: 'POST', headers: ada.headers, body: JSON.stringify({ yaml: SHOP }) })).status).toBe(201);
  const w = (await t.ctx.db.query<{ id: string; org_id: string }>('select id, org_id from workspaces where slug = $1', [mirror]))[0]!;
  await t.ctx.db.query("insert into sources (id, org_id, name, connector, workspace_id, slug, client_id, config) values ('jm1', $1, 'Jira SHOP', 'jira-mirror', $2, 'jira', 'jm-client', $3)", [w.org_id, w.id, JSON.stringify({ url: 'https://example.atlassian.net', project: 'SHOP', email: 'bot@example.com', token: 'https://vault.example.com/secrets/jira' })]);
  await t.ctx.blob.put(connectorFileKey(w.org_id, 'jm1', SHA), new TextEncoder().encode('a picture'), 'image/png');
  const on = await t.json(`/api/v1/workspaces/${mirror}/mirror`, { method: 'PUT', headers: ada.headers, body: JSON.stringify({ connector: 'jira', kind: 'SHOP', mapping: MAPPING, sister: native }) });
  expect(on.status).toBe(200);
  const source = (await sourceById(t.ctx.db, 'jm1'))!;
  const push = (tickets: Ticket[]) => mirrorTickets(t.ctx, source, tickets);
  return { t, ada, bob, native, mirror, push, workspaceId: w.id };
}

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
    await s.push([first, ticket('SHOP-2'), ticket('SHOP-3', { links: [{ type: 'subtask-of', key: 'SHOP-1' }] })]);
    expect(await s.push([first])).toMatchObject({ created: 0, changed: 0, unchanged: 1, notes: 0 });
    const moved = await s.push([
      ticket('SHOP-1', { title: 'Renamed', fields: { 'Issue Type': f('Task'), Status: f('Done'), Assignee: who('acct-bob'), Priority: f('Medium') }, comments: [...first.comments, { id: 'c2', at: '2026-01-04T00:00:00.000Z', text: 'Two.' }], updated: '2026-01-05T00:00:00.000Z' }),
      ticket('SHOP-3', { links: [{ type: 'subtask-of', key: 'SHOP-2' }] }),
    ]);
    expect(moved).toMatchObject({ changed: 1, notes: 1 });
    const row = (await s.t.ctx.db.query<{ title: string; state: string; notes: number }>("select title, state, (select count(*)::int from item_events e where e.item_id = i.id and e.type = 'noted') as notes from items i where key = 'SHOP-1'"))[0]!;
    expect(row).toEqual({ title: 'Renamed', state: 'done', notes: 2 });
    const parent = await s.t.ctx.db.query<{ target: string }>("select t.key as target from item_links l join items i on i.id = l.item_id join items t on t.id = l.target where i.key = 'SHOP-3' and l.rel = 'part-of'");
    expect(parent).toEqual([{ target: 'SHOP-2' }]);
    const mirrored = await s.t.ctx.db.query<{ actor_id: string; actor_kind: string }>("select actor_id, actor_kind from item_events where type = 'mirrored'");
    expect(mirrored).toEqual([{ actor_id: 'connector:jm1', actor_kind: 'app' }]);
  });

  test('a live mirror refuses every edit, even from its owner and the item\'s owner, and reads as before', async () => {
    const s = await seeded();
    await s.push([ticket('SHOP-1')]);
    const edit = await s.t.json('/api/v1/items', { method: 'PUT', headers: keyed(s.ada.headers), body: JSON.stringify({ item: 'SHOP-1', title: 'Mine now' }) });
    expect(edit.status).toBe(403);
    expect(String(edit.body['error'])).toContain('live mirror of Jira project SHOP');
    const note = await s.t.json('/api/v1/items/SHOP-1/notes', { method: 'POST', headers: keyed(s.ada.headers), body: JSON.stringify({ text: 'hello' }) });
    expect(note.status).toBe(403);
    const made = await s.t.json('/api/v1/items', { method: 'PUT', headers: keyed(s.ada.headers), body: JSON.stringify({ kind: 'SHOP', title: 'A new one' }) });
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
    expect((await s.t.json(`/api/v1/workspaces/${s.mirror}/mirror`, { method: 'PUT', headers: s.ada.headers, body: JSON.stringify({ connector: 'jira', kind: 'SHOP', mapping: MAPPING }) })).status).toBe(409);
  });

  test('the read-only switch is refused on a live mirror and locks any other workspace until it is turned off', async () => {
    const s = await seeded();
    expect((await s.t.json(`/api/v1/workspaces/${s.mirror}/read-only`, { method: 'PUT', headers: s.ada.headers, body: JSON.stringify({ on: true }) })).status).toBe(409);
    expect((await s.t.json(`/api/v1/workspaces/${s.native}/read-only`, { method: 'PUT', headers: s.bob.headers, body: JSON.stringify({ on: true }) })).status).toBe(404);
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
    expect((await s.t.json(`/api/v1/items?kind=SHOP`, { headers: s.bob.headers })).status).toBe(200);
    const replaced = await s.t.json(`/api/v1/workspaces/${s.mirror}/members`, { method: 'PUT', headers: s.ada.headers, body: JSON.stringify({ members: [{ who: 'cy@example.com', role: 'viewer' }], replace: true }) });
    expect(replaced.body).toMatchObject({ granted: 1, invited: 0, removed: 2 });
    expect((await s.t.json(`/api/v1/workspaces/${s.mirror}`, { headers: s.bob.headers })).status).toBe(404);
  });

  test('the pages nest a mirror under its sister with the Jira mark, show its lock, and disable read-only on it', async () => {
    const s = await seeded();
    await s.push([ticket('SHOP-1')]);
    const page = async (path: string): Promise<string> => (await s.t.app.request(path, { headers: s.ada.headers })).text();
    const home = await page(`/w/${s.native}`);
    const at = (slug: string): number => home.indexOf(`href="/w/${slug}"`);
    expect(home).toContain(`<a href="/w/${s.mirror}" class="nested"`);
    expect(at(s.mirror)).toBeGreaterThan(at(s.native));
    expect(home).toContain('aria-label="Live Jira mirror"');
    expect(home).toContain('the mirror of Jira project SHOP');
    const settings = await page(`/w/${s.mirror}?tab=settings`);
    expect(settings).toContain('A live mirror of Jira project <b>SHOP</b>');
    expect(settings).toMatch(/data-ws-put="\/api\/v1\/workspaces\/[^"]+\/read-only"[^>]*disabled>Make read-only/);
    expect(settings).toContain('>Cut over</button>');
    expect(await page(`/w/${s.native}?tab=settings`)).toMatch(/\/read-only"[^>]*aria-pressed="false">Make read-only/);
    const item = await page(`/w/${s.mirror}/work/SHOP-1`);
    expect(item).toContain('Mirrored from Jira SHOP-1');
    const text = (await s.t.json('/api/v1/items/SHOP-1', { headers: s.ada.headers })).body;
    expect(JSON.stringify(text)).toContain('https://example.atlassian.net/browse/SHOP-1');
  });
});
