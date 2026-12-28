import { describe, expect, test } from 'bun:test';
import { withReader, world } from '../testing.ts';
import { createWorker } from '../worker/loop.ts';
import { headVersion, documentBySlug } from './repo.ts';
import { storedBundle } from './derived.ts';
import { PAGE_TYPE, servedInputs } from './files.ts';
import { SLIDE_PAGE_POLICY } from '../http.ts';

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

/** A Team space holding the Shots document, with its picture, drawn. */
const shots = world(async (t) => {
  const me = await t.bearer('reader', { admin: true });
  const ws = await t.json('/api/v1/workspaces', { method: 'POST', headers: me.headers, body: JSON.stringify({ name: 'Team' }) });
  const slug = String(ws.body['slug']);
  const doc = await t.json(`/api/v1/workspaces/${slug}/documents`, { method: 'POST', headers: me.headers, body: JSON.stringify({ yaml: YAML, pages: { 'pages/guide.md': PAGE }, assets: { 'assets/shot.png': PNG } }) });
  expect(doc.status).toBe(201);
  await createWorker(t.ctx).drain();
  return { slug };
});

async function setup() {
  const t = await shots();
  const { slug } = t.made;
  const me = await t.bearer('reader', { admin: true });
  const path = `/w/${slug}/shots/api`;
  const res = await t.app.request(`${path}/bundle`, { headers: me.headers });
  const listed = withReader(res, (await res.json()) as Record<string, unknown>) as unknown as Listed;
  const guide = listed.views.find((v) => v.id === 'guide')!;
  const entry = await (await t.app.request(`${path}/bundle/view?view=guide&d=${guide.digest}`, { headers: me.headers })).text();
  const hash = /vantage-file:([0-9a-f]{64})/.exec(entry)?.[1];
  return { t, me, slug, path, entry, hash };
}

describe('pictures by address (VAN-3039)', () => {
  test('a reader reads the picture by its address; another hash, another document, or a stranger gets nothing; a guest reads it through the guest link', async () => {
    const { t, me, slug, path, entry, hash } = await setup();
    expect(hash).toBeDefined();
    expect(entry).not.toContain('data:image/png');
    const res = await t.app.request(`${path}/bundle/file/${hash}`, { headers: me.headers });
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toBe('image/png');
    expect(res.headers.get('cache-control')).toContain('immutable');
    expect(res.headers.get('content-security-policy')).toContain('sandbox');
    expect(Buffer.from(await res.arrayBuffer()).toString('base64')).toBe(PNG);

    expect((await t.app.request(`${path}/bundle/file/${'0'.repeat(64)}`, { headers: me.headers })).status).toBe(404);
    expect((await t.app.request(`${path}/bundle/file/not-a-hash`, { headers: me.headers })).status).toBe(404);
    const other = await t.json(`/api/v1/workspaces/${slug}/documents`, { method: 'POST', headers: me.headers, body: JSON.stringify({ yaml: 'title: Other\nnodes:\n  - { id: a, name: A }\nviews:\n  - { id: main, title: Main }\n' }) });
    expect(other.status).toBe(201);
    expect((await t.app.request(`/w/${slug}/other/api/bundle/file/${hash}`, { headers: me.headers })).status).toBe(404);
    const stranger = await t.bearer('stranger');
    expect((await t.app.request(`${path}/bundle/file/${hash}`, { headers: stranger.headers })).status).not.toBe(200);

    const link = await t.json(`/api/v1/workspaces/${slug}/documents/shots/guest-links`, { method: 'POST', headers: me.headers, body: JSON.stringify({ expiresInHours: 24 }) });
    const token = new URL(link.body['url'] as string).pathname.slice(3);
    expect((await t.app.request(`/api/bundle/file/${hash}?file=g/${token}`)).status).toBe(200);
  });

  test('a copy that stands alone carries the picture, not its address', async () => {
    const t = await shots();
    const ws = (await t.ctx.db.query<{ id: string }>('select id from workspaces where slug = $1', [t.made.slug]))[0]!;
    const doc = (await documentBySlug(t.ctx.db, ws.id, 'shots'))!;
    const stored = await storedBundle(t.ctx, (await headVersion(t.ctx.db, doc))!);
    expect(stored!.bundle).not.toContain('vantage-file:');
    expect(stored!.bundle).toContain(`data:image/png;base64,${PNG}`);
  });
});

const TALK = 'title: Talk\nviews:\n  - id: talk\n    kind: deck\n    title: Talk\n    file: talk.md\n';
const SLIDE = '<!doctype html><html><head><link rel="stylesheet" href="deck.css"></head><body><h1>Spring prices</h1></body></html>';

const b64 = (s: string): string => Buffer.from(s).toString('base64');
const TALK_BODY = { yaml: TALK, pages: { 'talk.md': '## Prices {#prices}\n\nlayout: drawn\n\n![Prices](slides/prices.html)\n' }, assets: { 'slides/prices.html': b64(SLIDE), 'slides/deck.css': b64('body{font-family:Inter}') } };

/** A deck whose one slide is HTML, drawn with no slide renderer. */
const talk = world(async (t) => {
  const me = await t.bearer('reader', { admin: true });
  const ws = await t.json('/api/v1/workspaces', { method: 'POST', headers: me.headers, body: JSON.stringify({ name: 'Talks' }) });
  const slug = String(ws.body['slug']);
  const doc = await t.json(`/api/v1/workspaces/${slug}/documents`, { method: 'POST', headers: me.headers, body: JSON.stringify(TALK_BODY) });
  expect(doc.status).toBe(201);
  await createWorker(t.ctx).drain();
  return { slug };
});

describe("an HTML slide's own page (VAN-3033)", () => {
  test('a reader opens it under the slide policy with its files carried, before any picture is drawn, and a copy that stands alone never carries it', async () => {
    const t = await talk();
    const me = await t.bearer('reader', { admin: true });
    const path = `/w/${t.made.slug}/talk/api`;
    const res = await t.app.request(`${path}/bundle`, { headers: me.headers });
    const listed = withReader(res, (await res.json()) as Record<string, unknown>) as unknown as Listed;
    const entry = await (await t.app.request(`${path}/bundle/view?view=talk&d=${listed.views[0]!.digest}`, { headers: me.headers })).text();
    const hash = /vantage-page:([0-9a-f]{64})/.exec(entry)?.[1];
    expect(hash).toBeDefined();
    const page = await t.app.request(`${path}/bundle/file/${hash}`, { headers: me.headers });
    expect([page.status, page.headers.get('content-type'), page.headers.get('content-security-policy')]).toEqual([200, PAGE_TYPE, SLIDE_PAGE_POLICY]);
    expect(await page.text()).toContain(`href="data:text/css;base64,${Buffer.from('body{font-family:Inter}').toString('base64')}"`);
    const stranger = await t.bearer('stranger');
    expect((await t.app.request(`${path}/bundle/file/${hash}`, { headers: stranger.headers })).status).not.toBe(200);
    // A second document with the same content shares its render, and reads the same files.
    const again = await t.json(`/api/v1/workspaces/${t.made.slug}/documents`, { method: 'POST', headers: me.headers, body: JSON.stringify(TALK_BODY) });
    expect(again.status).toBe(201);
    await createWorker(t.ctx).drain();
    expect((await t.app.request(`/w/${t.made.slug}/${String((again.body['document'] as { slug: string }).slug)}/api/bundle/file/${hash}`, { headers: me.headers })).status).toBe(200);
    const ws = (await t.ctx.db.query<{ id: string }>('select id from workspaces where slug = $1', [t.made.slug]))[0]!;
    const stored = await storedBundle(t.ctx, (await headVersion(t.ctx.db, (await documentBySlug(t.ctx.db, ws.id, 'talk'))!))!);
    expect(stored!.bundle).not.toContain('data:text/html');
  });

  test('a preview names the page a reader opens, and another preview makes and looks up no page again', async () => {
    const t = await talk();
    const ws = (await t.ctx.db.query<{ id: string }>('select id from workspaces where slug = $1', [t.made.slug]))[0]!;
    const doc = (await documentBySlug(t.ctx.db, ws.id, 'talk'))!;
    const version = (await headVersion(t.ctx.db, doc))!;
    const preview = () => servedInputs(t.ctx, { workspaceId: ws.id, documentId: doc.id, address: `${t.made.slug}/talk`, version });
    const first = await preview();
    const page = first.resources.addresses?.pages['slides/prices.html'];
    expect(page).toMatch(/^vantage-page:[0-9a-f]{64}$/);
    const asked: string[] = [];
    const { size, put } = t.ctx.blob;
    t.ctx.blob.size = (key) => (asked.push(key), size.call(t.ctx.blob, key));
    t.ctx.blob.put = (key, ...rest) => (asked.push(key), put.call(t.ctx.blob, key, ...rest));
    try {
      expect((await preview()).resources.addresses?.pages['slides/prices.html']).toBe(page);
    } finally {
      Object.assign(t.ctx.blob, { size, put });
    }
    expect(asked.filter((k) => k.startsWith('pages/'))).toEqual([]);
  });
});
