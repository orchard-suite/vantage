import { describe, expect, test } from 'bun:test';
import { world } from '../testing.ts';
import { createWorker } from '../worker/loop.ts';
import { openCounts } from '../api/viewer.ts';
import type { Cited } from '../documents/cited.ts';
import type { CommentRow } from '../comments.ts';

const YAML = `title: Steerable
nodes:
  - name: Shoppers
    type: users
  - id: apps
    name: Apps
    children:
      - name: Web App # the front
        type: web
      - name: Orders API
        type: api
  - name: Orders DB
    type: database
relations:
  - { from: shoppers, to: web-app, label: buys, tags: [context] }
  - { from: web-app, to: orders-api, label: calls, tags: [context] }
  - { from: orders-api, to: orders-db, label: writes, tags: [context] }
views:
  - id: context
    title: Context
    include: { tags: [context] }
`;

/** Ada's diagram in her own space; Grace reads the space; a stranger is in the hub. */
const shop = world(async (t) => {
  const me = (await t.bearer('ada')).headers;
  const grace = await t.bearer('grace');
  const stranger = (await t.bearer('stranger')).headers;
  const ws = ((await t.json('/api/v1/workspaces', { headers: me })).body['workspaces'] as { slug: string }[])[0]!.slug;
  const created = await t.json(`/api/v1/workspaces/${ws}/documents`, { method: 'POST', headers: me, body: JSON.stringify({ yaml: YAML, message: 'first' }) });
  expect(created.status).toBe(201);
  await t.json(`/api/v1/workspaces/${ws}/grants`, { method: 'POST', headers: me, body: JSON.stringify({ role: 'viewer', subjectKind: 'user', subjectId: grace.principal.userId }) });
  return { headers: me, grace: grace.headers, stranger, ws, id: (created.body['document'] as { id: string }).id, v1: (created.body['version'] as { id: string }).id };
});

async function setup() {
  const t = await shop();
  return { t, ...t.made };
}

describe('viewer api by document id', () => {
  test('steer actions each save a version with a message and the one YAML change', async () => {
    const { t, headers, id, v1 } = await setup();
    const steer = async (action: Record<string, unknown>, expectedVersion: string): Promise<{ status: number; body: Record<string, unknown> }> =>
      t.json(`/api/v1/documents/${id}/steer`, { method: 'POST', headers, body: JSON.stringify({ action, expectedVersion }) });
    const yamlOf = async (version: string): Promise<string> => (await t.ctx.db.query<{ yaml: string }>('select yaml from versions where id = $1', [version]))[0]!.yaml;

    let head = v1;
    const steps: { action: Record<string, unknown>; message: string; expect: string }[] = [
      { action: { kind: 'order', view: 'context', node: 'apps', order: ['orders-api', 'web-app'] }, message: 'steer: reorder apps', expect: 'order: [ orders-api, web-app ]' },
      { action: { kind: 'collapse', view: 'context', node: 'apps', on: true }, message: 'steer: collapse apps', expect: 'collapse: [ apps ]' },
      { action: { kind: 'expand', view: 'context', node: 'apps', on: true }, message: 'steer: expand apps', expect: 'expand: [ apps ]' },
      { action: { kind: 'hide', view: 'context', node: 'orders-db' }, message: 'steer: hide orders-db', expect: 'hide: [ orders-db ]' },
      { action: { kind: 'arrange', view: 'context', node: 'root', as: 'grid', direction: 'down' }, message: 'steer: arrange root as grid, direction down', expect: 'as: grid' },
      { action: { kind: 'note', view: 'context', text: 'Entry point.', at: 'web-app' }, message: 'steer: note on web-app', expect: '{ text: Entry point., at: web-app }' },
      { action: { kind: 'question', view: 'context', text: 'Who buys?' }, message: 'steer: question for context', expect: 'question: Who buys?' },
      { action: { kind: 'bind', node: 'web-app', bind: 'orrery:app-1' }, message: 'steer: bind web-app', expect: 'bind: orrery:app-1' },
      { action: { kind: 'rename', node: 'web-app', name: 'Storefront' }, message: 'steer: rename web-app to Storefront', expect: 'name: Storefront # the front' },
      { action: { kind: 'link', view: 'context', from: 'orders-db', to: 'shoppers', label: 'mails' }, message: 'steer: link orders-db to shoppers', expect: '- {from: orders-db, to: shoppers, label: mails}' },
    ];
    for (const s of steps) {
      const r = await steer(s.action, head);
      expect(r.status).toBe(200);
      expect(r.body['message']).toBe(s.message);
      const version = r.body['version'] as { id: string; message: string };
      expect(version.message).toBe(s.message);
      const yaml = await yamlOf(version.id);
      expect(yaml).toContain(s.expect);
      expect(yaml).toContain('# the front');
      head = version.id;
    }
    const final = await yamlOf(head);
    expect(final).not.toContain('collapse:');
    expect(final.match(/node: apps/g)?.length).toBe(1);

    const stale = await steer({ kind: 'hide', view: 'context', node: 'shoppers' }, v1);
    expect(stale.status).toBe(409);
    expect((stale.body['details'] as { head: { id: string } }).head.id).toBe(head);

    const bad = await steer({ kind: 'hide', view: 'nope', node: 'shoppers' }, head);
    expect(bad.status).toBe(400);

    const versions = await t.json(`/api/v1/documents/${id}/versions`, { headers });
    expect((versions.body['versions'] as { message: string }[]).map((v) => v.message)[0]).toBe('steer: link orders-db to shoppers');
    expect((versions.body['versions'] as unknown[]).length).toBe(steps.length + 1);
  });

  test('a viewer may not steer, and a stranger reads no comments', async () => {
    const { t, grace, stranger, id, v1 } = await setup();
    const r = await t.json(`/api/v1/documents/${id}/steer`, { method: 'POST', headers: grace, body: JSON.stringify({ action: { kind: 'hide', view: 'context', node: 'shoppers' }, expectedVersion: v1 }) });
    expect(r.status).toBe(403);
    expect((await t.json(`/api/v1/documents/${id}/cited?box=shoppers`, { headers: grace })).status).toBe(403);
    const hidden = await t.json(`/api/v1/documents/${id}/comments`, { headers: stranger });
    expect(hidden.status).toBe(403);
  });

  test('a box taken out is first told with what names it, and then no page points at nothing', async () => {
    const { t, headers, ws, id, v1 } = await setup();
    const save = (yaml: string, pages: Record<string, string>, slug?: string): Promise<{ status: number; body: Record<string, unknown> }> =>
      t.json(slug ? `/api/v1/workspaces/${ws}/documents/${slug}` : `/api/v1/workspaces/${ws}/documents`, { method: slug ? 'PUT' : 'POST', headers, body: JSON.stringify({ yaml, pages, message: 'pages', ...(slug ? { expectedVersion: v1 } : {}) }) });
    const own = await save(`${YAML}  - { id: tour, title: Tour, kind: doc, file: pages/tour.md }\n`, { 'pages/tour.md': '# Tour\n\nBuying starts at the [front](node:web-app).\n' }, 'steerable');
    expect(own.status).toBe(200);
    const other = await save('title: Floor\nnodes: [{ name: Desk }]\nviews:\n  - { id: tills, title: Tills, kind: doc, file: pages/tills.md }\n', { 'pages/tills.md': '# Tills\n\nA till calls the [web app](view:steerable>context/web-app).\n' });
    expect(other.status).toBe(201);

    const cited = (await t.json(`/api/v1/documents/${id}/cited?box=web-app`, { headers })).body as unknown as Cited;
    const rows = Object.fromEntries(cited.groups.map((g) => [g.title, g.rows.map((r) => r.text)]));
    expect(rows['Linked from elsewhere']).toEqual(['Floor']);
    expect(rows['Pages that name it, which keep the words']).toEqual(['Tour']);
    expect(rows['Views that show it']).toContain('Context');
    expect(rows['Links that go with it']).toEqual(['Shoppers → Web App, buys', 'Web App → Orders API, calls']);

    const r = await t.json(`/api/v1/documents/${id}/steer`, { method: 'POST', headers, body: JSON.stringify({ action: { kind: 'remove', node: 'web-app' }, expectedVersion: cited.version }) });
    expect(r.status).toBe(200);
    const page = await t.app.request(`/api/v1/workspaces/${ws}/documents/steerable/pages?path=pages/tour.md`, { headers });
    expect(await page.text()).toContain('Buying starts at the front.');
  });

  test('a diff names what changed, and a restore saves the old text as a new version', async () => {
    const { t, headers, id, v1 } = await setup();
    const r = await t.json(`/api/v1/documents/${id}/steer`, { method: 'POST', headers, body: JSON.stringify({ action: { kind: 'hide', view: 'context', node: 'orders-db' }, expectedVersion: v1 }) });
    const v2 = (r.body['version'] as { id: string }).id;
    const svg = await t.app.request(`/api/v1/documents/${id}/diff/${v1}/${v2}/context.svg`, { headers });
    expect(svg.status).toBe(200);
    expect(svg.headers.get('content-type')).toContain('svg');
    const json = await t.json(`/api/v1/documents/${id}/diff/${v1}/${v2}/context.json`, { headers });
    expect((json.body['changes'] as { kind: string; id: string }[]).map((c) => `${c.kind}:${c.id}`)).toContain('vanished:orders-db');
    expect((await t.app.request(`/api/v1/documents/${id}/diff/${v1}/${v2}/nope.svg`, { headers })).status).toBe(404);

    const restored = await t.json(`/api/v1/documents/${id}/restore`, { method: 'POST', headers, body: JSON.stringify({ version: v1, expectedVersion: v2 }) });
    expect(restored.status).toBe(200);
    const v3 = (restored.body['version'] as { id: string; message: string });
    expect(v3.message).toBe(`restore: version ${v1}`);
    expect((await t.ctx.db.query<{ yaml: string }>('select yaml from versions where id = $1', [v3.id]))[0]!.yaml).toBe(YAML);
    const stale = await t.json(`/api/v1/documents/${id}/restore`, { method: 'POST', headers, body: JSON.stringify({ version: v1, expectedVersion: v1 }) });
    expect(stale.status).toBe(409);
    expect((await t.json(`/api/v1/documents/${id}/versions`, { headers })).body['head']).toBe(v3.id);
  });

  test('the bundle carries hub for a signed-in reader and not for the embed', async () => {
    const { t, headers, id, v1, ws: slug } = await setup();
    const ws = { slug };
    const pending = await t.json(`/w/${ws.slug}/steerable/api/bundle`, { headers });
    expect(pending.body['pending']).toBe(true);
    expect((pending.body['hub'] as { version: string }).version).toBe(v1);
    await createWorker(t.ctx).drain();
    const bundle = await t.json(`/w/${ws.slug}/steerable/api/bundle`, { headers });
    expect(bundle.body['pending']).toBeUndefined();
    expect(bundle.body['hub']).toMatchObject({ documentId: id, version: v1, canEdit: true, canDelete: true });
    const embed = await t.app.request(`/embed/${ws.slug}/steerable/context`, { headers });
    expect(embed.status).toBe(200);
    expect(await embed.text()).not.toContain('"hub"');
  });
});

describe('openCounts', () => {
  test('counts no settled comment, and no reply in a settled thread', () => {
    const row = (over: Partial<CommentRow>): CommentRow => ({ id: 'c', org_id: 'o', document_id: 'd', decision_id: null, reply_to: null, view_id: 'v', targets: [], text: 't', author_user_id: 'u', agent: null, resolved_by: null, resolved_at: null, settled: null, anchor: null, place: null, edit: null, edit_state: null, edit_by: null, edit_at: null, edited_at: null, created_at: new Date(), ...over });
    const counts = openCounts([row({}), row({ targets: ['n', 'm'] }), row({ id: 'settled', targets: ['n'], resolved_at: new Date(), resolved_by: 'u' }), row({ id: 'reply', reply_to: 'settled', targets: ['n'] })]);
    expect(counts).toEqual({ total: 2, byView: { v: 2 }, byNode: { n: 1, m: 1 } });
  });
});
