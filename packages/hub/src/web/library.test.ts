import { beforeAll, describe, expect, test } from 'bun:test';
import { testApp, SAMPLE_YAML, type TestApp } from '../testing.ts';
import { createWorker } from '../worker/loop.ts';
import { replacedBy } from './library-routes.ts';
import { libraryHref, libraryQuery } from './library-model.ts';
import { prose } from './search-page.ts';
import { PAGE_HEADER } from './app-paths.ts';
import type { PageModel } from './app-page.ts';
import type { FrameModel } from './frame-model.ts';
import type { ViewKind, ViewOf } from './views.ts';

let t: TestApp;
let me: { headers: Record<string, string> };
let other: { headers: Record<string, string> };
let mine: string;

const page = async (path: string, headers = me.headers): Promise<string> => (await t.app.request(path, { headers })).text();
/** A page's model, as the app asks for it. */
const model = async <K extends ViewKind>(path: string): Promise<PageModel & { view: ViewOf<K> }> => {
  const r = await t.app.request(path, { headers: { ...me.headers, [PAGE_HEADER]: '1' } });
  expect(r.headers.get(PAGE_HEADER)).toBe('1');
  return (await r.json()) as PageModel & { view: ViewOf<K> };
};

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
  test('lists every document with its space, form, owner, and picture once drawn', async () => {
    const before = await model<'library'>('/library');
    expect(before.view.documents.some((d) => !d.rendered)).toBe(true);
    await createWorker(t.ctx).drain();
    const m = await model<'library'>('/library');
    expect(m.place).toEqual({ kind: 'library' });
    const docs = m.view.documents;
    expect(docs.find((d) => d.space === mine && d.slug === 'sample')).toMatchObject({ form: 'diagram', thumb: true, rendered: true, deletable: true });
    expect(docs.find((d) => d.slug === 'talk')).toMatchObject({ form: 'deck', held: '1 slide' });
    expect(docs.find((d) => d.slug === 'notes')).toMatchObject({ form: 'pages', held: '1 page' });
    expect(docs).toHaveLength(4);
    expect(m.view.spaces.find((s) => s.slug === mine)).toMatchObject({ name: 'Your space', mine: true, own: true, author: true });
    expect(m.view.spaces.find((s) => s.name === 'Harbor')).toMatchObject({ mine: false, own: false });
    const thumb = async (doc: string): Promise<string> => page(`/w/${mine}/${doc}/thumb.svg`);
    expect(await thumb('notes')).toContain('>Notes</text>');
    expect(await thumb('talk')).toContain('viewBox="0 0 1920 1080"');
    expect((await t.app.request(`/w/${mine}/sample/thumb.svg`)).status).toBe(401);
    expect((await t.app.request('/library')).status).toBe(401);
  });

  test('lists the records decided lately, accepted only, newest first', async () => {
    expect((await t.json(`/api/v1/workspaces/${mine}/registries`, { method: 'POST', headers: me.headers, body: JSON.stringify({ prefix: 'LIB', name: 'Library decisions' }) })).status).toBe(201);
    const record = (title: string, decidedOn: string, status: string) =>
      t.json('/api/v1/registries/LIB/decisions', { method: 'POST', headers: me.headers, body: JSON.stringify({ title, category: 2, status, decidedOn, updatedOn: decidedOn, context: 'Two lamps.', decision: 'One lamp.', consequences: 'Less light.' }) });
    expect((await record('Light one lamp', '2026-11-01', 'accepted')).status).toBe(201);
    expect((await record('Light the dock', '2026-11-05', 'accepted')).status).toBe(201);
    expect((await record('Paint the lamps', '2026-11-09', 'proposed')).status).toBe(201);
    const m = await model<'library'>('/library');
    expect(m.view.records.map((r) => [r.title, r.on, r.space, r.registry])).toEqual([
      ['Light the dock', '2026-11-05', mine, 'Library decisions'],
      ['Light one lamp', '2026-11-01', mine, 'Library decisions'],
    ]);
    expect(m.view.records[0]!.href).toBe(`/w/${mine}/decisions/LIB-2002`);
    // A registry in the reader's own space stays theirs.
    const r = await t.app.request('/library', { headers: { ...other.headers, [PAGE_HEADER]: '1' } });
    expect(((await r.json()) as { view: ViewOf<'library'> }).view.records).toEqual([]);
  });

  test('reads its filters from the address, and a star from the reader', async () => {
    const decks = await model<'library'>('/library?kind=deck&sort=name&show=starred');
    expect(decks.view.query).toEqual({ kind: 'deck', show: 'starred', sort: 'name' });
    expect(decks.title).toBe('Starred');
    expect(decks.place).toEqual({ kind: 'starred' });
    expect((await model<'library'>('/library?show=shared')).place).toEqual({ kind: 'shared' });
    const id = ((await t.json(`/api/v1/workspaces/${mine}/documents/sample`, { headers: me.headers })).body as { id: string }).id;
    expect((await t.app.request(`/api/v1/documents/${id}/star`, { method: 'PUT', headers: me.headers })).status).toBe(204);
    expect((await model<'library'>('/library')).view.documents.find((d) => d.id === id)?.starred).toBe(true);
    // One star: the starred document sits in Starred in the Spaces panel too.
    const frame = (await t.json('/api/app/frame', { headers: me.headers })).body as unknown as FrameModel;
    expect(JSON.stringify(frame.shell.starred)).toContain('sample');
  });

  test('narrowed to a space it is that space\'s Docs, with its folders', async () => {
    const made = await t.json(`/api/v1/workspaces/${mine}/folders`, { method: 'POST', headers: me.headers, body: JSON.stringify({ name: 'Networks' }) });
    const folder = made.body['id'] as string;
    const m = await model<'library'>(`/library?space=${mine}`);
    expect(m.place).toEqual({ kind: 'workspace', slug: mine });
    expect(m.node).toBe('docs');
    expect(m.crumbs).toEqual([{ label: 'Docs' }]);
    expect(m.view.folders?.map((f) => [f.id, f.name, f.count])).toEqual([[folder, 'Networks', 0]]);
    expect(m.view.bundles).toEqual([]);
    expect((await model<'library'>(`/library?space=${mine}&folder=${folder}`)).view.query.folder).toBe(folder);
  });

  test('sends the old addresses on: All documents, Starred, Shared, the home search, and a space\'s Documents tab', async () => {
    const go = async (path: string): Promise<string | null> => {
      const r = await t.app.request(path, { headers: me.headers });
      expect([path, r.status]).toEqual([path, 301]);
      return r.headers.get('location');
    };
    expect(await go('/?show=all')).toBe('/library');
    expect(await go('/?show=starred')).toBe('/library?show=starred');
    expect(await go(`/?show=shared&in=${mine}`)).toBe(`/library?show=shared&space=${mine}`);
    expect(await go('/?q=harbor%20lamps')).toBe('/search?q=harbor%20lamps');
    expect(await go(`/w/${mine}?tab=documents`)).toBe(`/library?space=${mine}`);
    expect(await go(`/w/${mine}?folder=f1`)).toBe(`/library?space=${mine}&folder=f1`);
    // Everything else still opens where it did.
    expect((await t.app.request('/', { headers: me.headers })).status).toBe(200);
    expect(await go(`/w/${mine}?tab=settings`)).toBe(`/settings/spaces/${mine}#sp-general`);
    expect(replacedBy('/', { show: 'mentions' })).toBeUndefined();
  });

  test('keeps its filters in its address', () => {
    const q = libraryQuery({ kind: 'deck', space: 'harbor', folder: 'f', sort: 'name', show: 'nope' });
    expect(q).toEqual({ kind: 'deck', space: 'harbor', folder: 'f', sort: 'name' });
    expect(libraryHref(q, { space: undefined })).toBe('/library?kind=deck&sort=name');
    expect(libraryHref(libraryQuery({}))).toBe('/library');
  });
});

describe('the search page', () => {
  test('finds documents and spaces by name and text, by kind, as the Search place', async () => {
    const found = await model<'search'>('/search?q=harbor');
    expect(found.query).toBe('harbor');
    expect(found.view.rows.map((r) => r.title)).toContain('Harbor map');
    expect(found.view.rows.filter((r) => r.kind === 'spaces')).toHaveLength(1);
    const docs = await model<'search'>('/search?q=harbor&kind=docs');
    expect(docs.view.only).toBe('docs');
    expect(docs.view.rows.map((r) => r.title)).toContain('Harbor map');
    // A text match says where it matched.
    const text = await model<'search'>('/search?q=lamps');
    expect(text.view.rows.map((r) => r.href)).toContain(`/w/${mine}/notes`);
    expect(text.view.rows.some((r) => r.headline?.includes('<b>'))).toBe(true);
    expect((await model<'search'>('/search?q=zzzz-nothing')).view.rows).toEqual([]);
    expect((await model<'search'>('/search')).view.q).toBe('');
  });

  test('a browser opening the page gets the app with the page and the frame inside', async () => {
    const r = await t.app.request('/search?q=harbor', { headers: { ...me.headers, accept: 'text/html' } });
    expect(r.headers.get('content-type')).toContain('text/html');
    const html = await r.text();
    const boot = JSON.parse(/<script type="application\/json" id="vt-boot">([^<]*)<\/script>/.exec(html)![1]!) as { page: PageModel; frame: FrameModel };
    expect(boot.page.view.kind).toBe('search');
    expect(boot.frame.workspaces.map((w) => w.slug)).toContain(mine);
    expect(html).toContain('<div id="root"></div>');
  });

  test('a document match reads as words, not YAML', () => {
    expect(prose('title: Harbor map views: - { id: main, kind: doc, title: <b>Harbor</b> map')).toBe('Harbor map main, doc, <b>Harbor</b> map');
  });
});

describe('a document page', () => {
  test('opens inside the frame with its space\'s Docs line lit, its star, and its link', async () => {
    expect(await page(`/w/${mine}/sample`)).toContain('<div id="root"></div>');
    const m = await model<'doc'>(`/w/${mine}/sample`);
    expect(m.view).toEqual({ kind: 'doc', file: `${mine}/sample` });
    expect([m.place, m.node]).toEqual([{ kind: 'workspace', slug: mine }, 'docs']);
    expect(m.crumbs).toEqual([{ label: 'Docs', href: `/library?space=${mine}` }, { label: 'Sample' }]);
    const [star, copy] = m.actions ?? [];
    expect(star?.icon).toBe('star');
    expect(star?.act).toMatch(/^star:\S+$/);
    expect(copy).toMatchObject({ label: 'Copy the link', copy: expect.stringContaining(`/w/${mine}/sample`) });
    // The star shows whether the reader starred it, and turns when they do.
    const was = star!.pressed;
    expect(star?.label).toBe(was ? 'Remove the star from Sample' : 'Star Sample');
    expect((await t.app.request(`/api/v1/documents/${star!.act!.slice(5)}/star`, { method: was ? 'DELETE' : 'PUT', headers: me.headers })).status).toBeLessThan(300);
    expect((await model<'doc'>(`/w/${mine}/sample`)).actions?.[0]?.pressed).toBe(!was);
    expect((await model<'doc'>(`/w/${mine}/sample?theme=dark`)).view).toEqual({ kind: 'doc', file: `${mine}/sample`, theme: 'dark' });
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
