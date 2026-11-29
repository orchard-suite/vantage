import { describe, expect, test } from 'bun:test';
import { testApp, withReader } from '../testing.ts';
import { createWorker } from '../worker/loop.ts';
import { headVersion, documentBySlug } from './repo.ts';
import { storedBundle } from './derived.ts';

// A 1 by 1 PNG.
const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

const YAML = `title: Shots
nodes:
  - { id: api, name: API }
views:
  - id: main
    title: Main
  - id: guide
    kind: doc
    title: Guide
    file: pages/guide.md
`;
const PAGE = '# Guide\n\nThe [[api]] screen:\n\n![The screen](assets/shot.png)\n';

interface Listed {
  readonly views: readonly { id: string; digest: string }[];
}

async function setup() {
  const t = await testApp();
  const me = await t.bearer('reader', { admin: true });
  const ws = await t.json('/api/v1/workspaces', { method: 'POST', headers: me.headers, body: JSON.stringify({ name: 'Team' }) });
  const slug = String(ws.body['slug']);
  const doc = await t.json(`/api/v1/workspaces/${slug}/documents`, { method: 'POST', headers: me.headers, body: JSON.stringify({ yaml: YAML, pages: { 'pages/guide.md': PAGE }, assets: { 'assets/shot.png': PNG } }) });
  expect(doc.status).toBe(201);
  await createWorker(t.ctx).drain();
  const path = `/w/${slug}/shots/api`;
  const res = await t.app.request(`${path}/bundle`, { headers: me.headers });
  const listed = withReader(res, (await res.json()) as Record<string, unknown>) as unknown as Listed;
  const guide = listed.views.find((v) => v.id === 'guide')!;
  const entry = await (await t.app.request(`${path}/bundle/view?view=guide&d=${guide.digest}`, { headers: me.headers })).text();
  const hash = /vantage-file:([0-9a-f]{64})/.exec(entry)?.[1];
  return { t, me, slug, path, entry, hash };
}

describe('pictures by address (VAN-3039)', () => {
  test('a view entry names its picture by address and carries no bytes', async () => {
    const { entry, hash } = await setup();
    expect(hash).toBeDefined();
    expect(entry).not.toContain('data:image/png');
  });

  test('a reader of the document reads the picture by its address, and keeps it', async () => {
    const { t, me, path, hash } = await setup();
    const res = await t.app.request(`${path}/bundle/file/${hash}`, { headers: me.headers });
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toBe('image/png');
    expect(res.headers.get('cache-control')).toContain('immutable');
    expect(res.headers.get('content-security-policy')).toContain('sandbox');
    expect(Buffer.from(await res.arrayBuffer()).toString('base64')).toBe(PNG);
  });

  test('a hash the document never named, or a reader who may not read it, gets nothing', async () => {
    const { t, me, slug, path, hash } = await setup();
    expect((await t.app.request(`${path}/bundle/file/${'0'.repeat(64)}`, { headers: me.headers })).status).toBe(404);
    expect((await t.app.request(`${path}/bundle/file/not-a-hash`, { headers: me.headers })).status).toBe(404);
    const other = await t.json(`/api/v1/workspaces/${slug}/documents`, { method: 'POST', headers: me.headers, body: JSON.stringify({ yaml: 'title: Other\nnodes:\n  - { id: a, name: A }\nviews:\n  - { id: main, title: Main }\n' }) });
    expect(other.status).toBe(201);
    expect((await t.app.request(`/w/${slug}/other/api/bundle/file/${hash}`, { headers: me.headers })).status).toBe(404);
    const stranger = await t.bearer('stranger');
    expect((await t.app.request(`${path}/bundle/file/${hash}`, { headers: stranger.headers })).status).not.toBe(200);
  });

  test('a guest reads the picture through the guest link', async () => {
    const { t, me, slug, hash } = await setup();
    const link = await t.json(`/api/v1/workspaces/${slug}/documents/shots/guest-links`, { method: 'POST', headers: me.headers, body: JSON.stringify({ expiresInHours: 24 }) });
    const token = new URL(link.body['url'] as string).pathname.slice(3);
    const res = await t.app.request(`/api/bundle/file/${hash}?file=g/${token}`);
    expect(res.status).toBe(200);
  });

  test('a copy that stands alone carries the picture, not its address', async () => {
    const { t, slug } = await setup();
    const ws = (await t.ctx.db.query<{ id: string }>('select id from workspaces where slug = $1', [slug]))[0]!;
    const doc = (await documentBySlug(t.ctx.db, ws.id, 'shots'))!;
    const stored = await storedBundle(t.ctx, (await headVersion(t.ctx.db, doc))!);
    expect(stored!.bundle).not.toContain('vantage-file:');
    expect(stored!.bundle).toContain(`data:image/png;base64,${PNG}`);
  });
});
