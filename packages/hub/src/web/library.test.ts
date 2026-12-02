import { beforeAll, describe, expect, test } from 'bun:test';
import { testApp, SAMPLE_YAML, type TestApp } from '../testing.ts';
import { createWorker } from '../worker/loop.ts';
import pkg from '../../../../package.json';
import { replacedBy } from './library-routes.ts';
import { libraryHref, libraryQuery } from './library-page.ts';
import { prose } from './search-page.ts';

let t: TestApp;
let me: { headers: Record<string, string> };
let other: { headers: Record<string, string> };
let mine: string;

const page = async (path: string, headers = me.headers): Promise<string> => (await t.app.request(path, { headers })).text();

beforeAll(async () => {
  t = await testApp();
  me = await t.bearer('author');
  other = await t.bearer('sam');
  mine = ((await t.json('/api/v1/workspaces', { headers: me.headers })).body['workspaces'] as { slug: string }[])[0]!.slug;
  const make = (headers: Record<string, string>, ws: string, body: Record<string, unknown>) => t.json(`/api/v1/workspaces/${ws}/documents`, { method: 'POST', headers, body: JSON.stringify(body) });
  expect((await make(me.headers, mine, { yaml: SAMPLE_YAML })).status).toBe(201);
  expect((await make(me.headers, mine, { yaml: 'title: Talk\nviews:\n  - { id: talk, kind: deck, title: Talk, file: pages/talk.md }\n', pages: { 'pages/talk.md': '## Cover\n\nHello.\n' } })).status).toBe(201);
  expect((await make(me.headers, mine, { yaml: 'title: Notes\nviews:\n  - { id: notes, kind: doc, title: Notes, file: pages/notes.md }\n', pages: { 'pages/notes.md': '# Notes\n\nThe harbor keeps its lamps lit.\n' } })).status).toBe(201);
  // Sam's team space, shared with the reader.
  const team = (await t.json('/api/v1/workspaces', { method: 'POST', headers: other.headers, body: JSON.stringify({ name: 'Harbor' }) })).body as { slug: string };
  const reader = (await t.json('/api/v1/me', { headers: me.headers })).body as { userId: string };
  await t.json(`/api/v1/workspaces/${team.slug}/grants`, { method: 'POST', headers: other.headers, body: JSON.stringify({ role: 'viewer', subjectKind: 'user', subjectId: reader.userId }) });
  expect((await make(other.headers, team.slug, { yaml: SAMPLE_YAML.replace('title: Sample', 'title: Harbor map'), name: 'Harbor map' })).status).toBe(201);
});

describe('the Library', () => {
  test('lists every document by space as cards with their form, owner, and picture once drawn', async () => {
    const before = await page('/library');
    expect(before).toContain('Rendering');
    await createWorker(t.ctx).drain();
    const html = await page('/library');
    expect(html).toContain('data-rail="library" aria-current="page"');
    expect(html).toContain(`href="/w/${mine}/sample"`);
    expect(html).toContain(`src="/w/${mine}/sample/thumb.svg"`);
    expect(html).toContain('Your space');
    expect(html).toContain('Harbor');
    expect(html).toMatch(/All 4/);
    expect(html).toContain('Deck 1');
    expect(html).toContain('1 slide');
    expect(html).toContain('1 page');
    expect(html).toContain(`Vantage ${pkg.version}`);
    // Your own space comes first.
    expect(html.indexOf('aria-label="Your space"')).toBeLessThan(html.indexOf('aria-label="Harbor"'));
    const thumb = async (doc: string): Promise<string> => page(`/w/${mine}/${doc}/thumb.svg`);
    expect(await thumb('notes')).toContain('>Notes</text>');
    expect(await thumb('talk')).toContain('viewBox="0 0 1920 1080"');
    expect((await t.app.request(`/w/${mine}/sample/thumb.svg`)).status).toBe(401);
    expect((await t.app.request('/library')).status).toBe(401);
  });

  test('narrows by kind, space, owner, starred, and shared with me, and switches to rows', async () => {
    const decks = await page('/library?kind=deck');
    expect(decks).toContain(`href="/w/${mine}/talk"`);
    expect(decks).not.toContain(`href="/w/${mine}/sample"`);
    const shared = await page('/library?show=shared');
    expect(shared).toContain('Harbor map');
    expect(shared).not.toContain(`href="/w/${mine}/sample"`);
    expect(await page('/library?show=starred')).toContain('No starred documents here.');
    const id = ((await t.json(`/api/v1/workspaces/${mine}/documents/sample`, { headers: me.headers })).body as { id: string }).id;
    expect((await t.app.request(`/api/v1/documents/${id}/star`, { method: 'PUT', headers: me.headers })).status).toBe(204);
    const starred = await page('/library?show=starred');
    expect(starred).toContain(`href="/w/${mine}/sample"`);
    expect(starred).not.toContain(`href="/w/${mine}/talk"`);
    // One star: the starred document sits in Starred in the Spaces panel too.
    expect(await page('/library')).toMatch(/aria-label="Starred documents"><a class="nv" href="\/w\/[^"]+\/sample">/);
    const rows = await page('/library?layout=list&sort=name');
    expect(rows).toContain('class="lr"');
    expect(rows.indexOf('>Harbor map<')).toBeGreaterThan(0);
    expect(await page('/library?owner=nobody-at-all')).toContain('Nothing matches these filters.');
  });

  test('narrowed to a space it is that space\'s Docs, with its folders, export, and import', async () => {
    const made = await t.json(`/api/v1/workspaces/${mine}/folders`, { method: 'POST', headers: me.headers, body: JSON.stringify({ name: 'Networks' }) });
    const folder = made.body['id'] as string;
    const html = await page(`/library?space=${mine}`);
    expect(html).toMatch(/href="\/library\?space=[^"]+" aria-current="page">.*?<span class="t">Docs<\/span>/);
    expect(html).toContain(`href="/library?space=${mine}&amp;folder=${folder}"`);
    expect(html).toContain(`/api/v1/workspaces/${mine}/export`);
    expect(html).toContain(`href="/import/${mine}"`);
    expect(html).toContain('New folder');
    expect(html).not.toContain('Harbor map');
    expect(await page(`/library?space=${mine}&folder=${folder}`)).toContain('Nothing matches these filters.');
  });

  test('sends the old addresses on: All documents, Starred, Shared, the home search, and a space\'s Documents tab', async () => {
    const go = async (path: string): Promise<string | null> => {
      const r = await t.app.request(path, { headers: me.headers });
      expect([path, r.status]).toEqual([path, 301]);
      return r.headers.get('location');
    };
    expect(await go('/?show=all')).toBe('/library');
    expect(await go('/?show=starred')).toBe('/library?show=starred');
    expect(await go(`/?show=shared&in=${mine}&layout=list`)).toBe(`/library?show=shared&space=${mine}&layout=list`);
    expect(await go('/?q=harbor%20lamps')).toBe('/search?q=harbor%20lamps');
    expect(await go(`/w/${mine}?tab=documents`)).toBe(`/library?space=${mine}`);
    expect(await go(`/w/${mine}?folder=f1`)).toBe(`/library?space=${mine}&folder=f1`);
    // Everything else still opens where it did.
    expect((await t.app.request('/', { headers: me.headers })).status).toBe(200);
    expect((await t.app.request(`/w/${mine}?tab=settings`, { headers: me.headers })).status).toBe(200);
    expect(replacedBy('/', { show: 'mentions' })).toBeUndefined();
  });

  test('keeps its filters in its address', () => {
    const q = libraryQuery({ kind: 'deck', space: 'harbor', folder: 'f', sort: 'name', layout: 'list', show: 'nope' });
    expect(q).toEqual({ kind: 'deck', space: 'harbor', folder: 'f', sort: 'name', layout: 'list' });
    expect(libraryHref(q, { space: undefined })).toBe('/library?kind=deck&sort=name&layout=list');
    expect(libraryHref(libraryQuery({}))).toBe('/library');
  });
});

describe('the search page', () => {
  test('finds documents and spaces by name and text, by kind, in the frame', async () => {
    const html = await page('/search?q=harbor');
    expect(html).toContain('data-rail="search" aria-current="page"');
    expect(html).toContain('Harbor map');
    expect(html).toMatch(/Spaces 1/);
    const docs = await page('/search?q=harbor&kind=docs');
    expect(docs).toContain('Harbor map');
    expect(docs).not.toMatch(/<li class="sr">[^]*?>Space</);
    // A text match says where it matched.
    const text = await page('/search?q=lamps');
    expect(text).toContain(`href="/w/${mine}/notes"`);
    expect(text).toContain('<mark>');
    expect(await page('/search?q=zzzz-nothing')).toContain('Nothing you can open matches');
    expect(await page('/search')).toContain('Type what you are looking for.');
  });

  test('a document match reads as words, not YAML', () => {
    expect(prose('title: Harbor map views: - { id: main, kind: doc, title: <b>Harbor</b> map')).toBe('Harbor map main, doc, <b>Harbor</b> map');
  });
});

describe('a document page', () => {
  test('opens inside the frame with its space\'s Docs tree, its star, and its link', async () => {
    const html = await page(`/w/${mine}/sample`);
    expect(html).toContain('<div class="shell');
    expect(html).toContain('id="vantage" class="vt-doc" data-frame');
    expect(html).toContain('/viewer.js?v=');
    expect(html).toMatch(/href="\/w\/[^"]+\/sample" aria-current="page">.*?<span class="t">Sample<\/span>/);
    expect(html).toContain(`href="/w/${mine}/talk"`);
    expect(html).toMatch(/data-star="[^"]+"/);
    expect(html).toContain('aria-label="Copy the link"');
    expect(html).toContain(`<a href="/library?space=${mine}">Docs</a>`);
  });

  test('a reader with no seat keeps the bare viewer', async () => {
    expect((await t.app.request(`/w/${mine}/sample`)).status).toBe(401);
    const link = await t.json(`/api/v1/workspaces/${mine}/documents/sample/guest-links`, { method: 'POST', headers: me.headers, body: JSON.stringify({}) });
    expect(link.status).toBe(201);
    const token = (link.body['url'] as string).split('/g/')[1]!;
    const guest = await (await t.app.request(`/g/${token}`)).text();
    expect(guest).not.toContain('<div class="shell');
    expect(guest).toContain('<div id="vantage"></div>');
  });
});
