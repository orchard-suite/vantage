import { describe, expect, test } from 'bun:test';
import { fakeFetch, testApp, testContext } from '../testing.ts';
import { agent } from '../mcp/testing.ts';
import { htmlSlidesFor } from './html-slides.ts';

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);
const DECK = 'title: Talk\nviews:\n  - id: talk\n    kind: deck\n    title: Talk\n    file: pages/talk.md\n';
const SLIDES = '## The garden {#garden}\n\nlayout: drawn\n\n![The garden](slides/garden.html)\n\nNotes: Say it slowly.\n';
const HTML = '<!doctype html><link rel="stylesheet" href="../style/deck.css"><h1>A platform is a garden</h1><img src="art/seed.svg">';
const enc = (s: string): Uint8Array => new TextEncoder().encode(s);
const FILES = { 'pages/talk.md': enc(SLIDES), 'slides/garden.html': enc(HTML), 'style/deck.css': enc('@font-face{src:url(fonts/serif.woff2)}h1{color:red}'), 'style/fonts/serif.woff2': new Uint8Array([1]), 'slides/art/seed.svg': enc('<svg/>') };

function renderer() {
  const fake = fakeFetch([]);
  const calls: { path: string; files: string[] }[] = [];
  const fetch = Object.assign(async (url: string | URL | Request, init?: RequestInit) => {
    const body = JSON.parse(String(init?.body)) as { path: string; files: Record<string, string> };
    calls.push({ path: body.path, files: Object.keys(body.files).sort() });
    return new Response(PNG, { headers: { 'content-type': 'image/png' } });
  }, { preconnect: fake.fetch.preconnect });
  return { fetch: fetch as typeof globalThis.fetch, calls };
}

describe('HTML slides', () => {
  test('the renderer draws a slide with every file it names, followed through its stylesheet, once; a check reads only what was kept', async () => {
    const r = renderer();
    const ctx = await testContext({ fetch: r.fetch, env: { SLIDE_RENDERER_URL: 'http://renderer.test' } });
    expect(await htmlSlidesFor(ctx, DECK, FILES, 'kept')).toEqual({});
    expect(r.calls).toEqual([]);
    expect(await htmlSlidesFor(ctx, DECK, FILES, 'live')).toEqual({ 'slides/garden.html': PNG });
    expect(r.calls).toEqual([{ path: 'slides/garden.html', files: ['slides/art/seed.svg', 'style/deck.css', 'style/fonts/serif.woff2'] }]);
    expect(await htmlSlidesFor(ctx, DECK, FILES, 'live')).toEqual({ 'slides/garden.html': PNG });
    expect(await htmlSlidesFor(ctx, DECK, FILES, 'kept')).toEqual({ 'slides/garden.html': PNG });
    expect(r.calls).toHaveLength(1);
    // A changed stylesheet is a new picture.
    await htmlSlidesFor(ctx, DECK, { ...FILES, 'style/deck.css': enc('h1{color:blue}') }, 'live');
    expect(r.calls).toHaveLength(2);
  });

  test('a deck saves with an HTML slide: the markup and every file it names are kept, as plain text where they are text', async () => {
    const t = await testApp();
    const me = await t.bearer('author');
    const a = await agent(t, me.headers);
    const b64 = (b: Uint8Array): string => Buffer.from(b).toString('base64');
    const said = await a.call('vantage_write', { writes: [{ address: '~/talk', text: DECK }, { address: '~/talk/pages/talk.md', text: SLIDES }], assets: Object.fromEntries(Object.entries(FILES).filter(([p]) => p !== 'pages/talk.md').map(([p, b]) => [p, b64(b)])) });
    expect(said).toContain('saved');
    const kept = (await t.ctx.db.query<{ attachments: { path: string; contentType: string }[] }>("select v.attachments from versions v join documents d on d.head_version_id = v.id where d.slug = 'talk'"))[0]!.attachments;
    expect(Object.fromEntries(kept.map((x) => [x.path, x.contentType]))).toMatchObject({ 'slides/garden.html': 'text/plain; charset=utf-8', 'style/deck.css': 'text/plain; charset=utf-8', 'style/fonts/serif.woff2': 'font/woff2', 'slides/art/seed.svg': 'image/svg+xml' });
    await t.ctx.db.close();
  });

  test('an agent changes a slide by patching its HTML at its address, as it would a page', async () => {
    const t = await testApp();
    const me = await t.bearer('author');
    const a = await agent(t, me.headers);
    const ws = /saved (\S+)\/talk /.exec(await a.call('vantage_write', { writes: [{ address: '~/talk', text: DECK }, { address: '~/talk/pages/talk.md', text: SLIDES }, { address: '~/talk/slides/garden.html', text: '<h1>A garden</h1>' }] }))![1]!;
    expect(await a.call('vantage_patch', { edits: [{ address: `${ws}/talk/slides/garden.html`, old: 'A garden', new: 'A platform is a garden' }] })).toContain('saved');
    expect(await a.call('vantage_read', { addresses: [`${ws}/talk/slides/garden.html`] })).toContain('<h1>A platform is a garden</h1>');
    await t.ctx.db.close();
  });
});
