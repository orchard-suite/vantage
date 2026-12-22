import { describe, expect, test } from 'bun:test';
import { fakeFetch, bare } from '../testing.ts';
import { agent } from '../mcp/testing.ts';
import { htmlSlidesFor } from './html-slides.ts';

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);
const DECK = 'title: Talk\nviews:\n  - id: talk\n    kind: deck\n    title: Talk\n    file: pages/talk.md\n';
const SLIDES = '## The garden {#garden}\n\nlayout: drawn\n\n![The garden](slides/garden.html)\n\nNotes: Say it slowly.\n';
const HTML = '<!doctype html><link rel="stylesheet" href="../style/deck.css"><h1>A platform is a garden</h1><img src="art/seed.svg">';
const enc = (s: string): Uint8Array => new TextEncoder().encode(s);
const FILES = { 'pages/talk.md': enc(SLIDES), 'slides/garden.html': enc(HTML), 'style/deck.css': enc('@font-face{font-family:"Brand Serif";src:url(fonts/serif.woff2)}h1{color:red;font-family:"Brand Serif"}'), 'style/fonts/serif.woff2': new Uint8Array([1]), 'slides/art/seed.svg': enc('<svg/>') };

function renderer() {
  const fake = fakeFetch([]);
  const calls: { html: string; first: boolean; scale: number }[] = [];
  const fetch = Object.assign(async (url: string | URL | Request, init?: RequestInit) => {
    const body = JSON.parse(String(init?.body)) as { html: string; scale: number };
    calls.push({ html: body.html, first: String(url).endsWith('?first=1'), scale: body.scale });
    return new Response(PNG, { headers: { 'content-type': 'image/png' } });
  }, { preconnect: fake.fetch.preconnect });
  return { fetch: fetch as typeof globalThis.fetch, calls };
}

describe('HTML slides', () => {
  test('the renderer draws a slide as its page, every file it names carried, followed through its stylesheet, once; a check reads only what was kept', async () => {
    const r = renderer();
    const { ctx } = await bare({ fetch: r.fetch, env: { SLIDE_RENDERER_URL: 'http://renderer.test' } });
    expect(await htmlSlidesFor(ctx, DECK, FILES, 'kept')).toEqual({});
    expect(r.calls).toEqual([]);
    expect(await htmlSlidesFor(ctx, DECK, FILES, 'live')).toEqual({ 'slides/garden.html': PNG });
    const css = /href="data:text\/css;base64,([^"]+)"/.exec(r.calls[0]!.html)?.[1] ?? '';
    expect([r.calls.length, r.calls[0]!.html.includes(`src="data:image/svg+xml;base64,${btoa('<svg/>')}"`), atob(css).includes('url(data:font/woff2;base64,AQ==)')]).toEqual([1, true, true]);
    expect(await htmlSlidesFor(ctx, DECK, FILES, 'live')).toEqual({ 'slides/garden.html': PNG });
    expect(await htmlSlidesFor(ctx, DECK, FILES, 'kept')).toEqual({ 'slides/garden.html': PNG });
    expect(r.calls).toHaveLength(1);
    // A changed stylesheet is a new picture.
    await htmlSlidesFor(ctx, DECK, { ...FILES, 'style/deck.css': enc('h1{color:blue}') }, 'live');
    expect(r.calls).toHaveLength(2);
    // An ask for one slide draws that slide alone, and a caller that gave up asks for none.
    const two = { ...FILES, 'pages/talk.md': enc(`${SLIDES}\n## The seed\n\nlayout: drawn\n\n![The seed](slides/seed.html)\n`), 'slides/seed.html': enc('<h1>A seed</h1>'), 'style/deck.css': enc('h1{color:green}') };
    expect(await htmlSlidesFor(ctx, DECK, two, 'live', { signal: AbortSignal.abort() })).toEqual({});
    // A caller that waits on the slide asks the renderer to draw it first.
    expect(Object.keys(await htmlSlidesFor(ctx, DECK, two, 'live', { only: { view: 'talk', slide: '2' }, waiting: true }))).toEqual(['slides/seed.html']);
    expect(r.calls.slice(2).map((c) => [c.html.includes('A seed'), c.first, c.scale])).toEqual([[true, true, 2]]);
    // A look at the slide alone takes it at its own size, kept apart from the export's picture: drawn once, then read as kept.
    await htmlSlidesFor(ctx, DECK, two, 'live', { only: { view: 'talk', slide: '2' }, waiting: true, scale: 1 });
    await htmlSlidesFor(ctx, DECK, two, 'live', { only: { view: 'talk', slide: '2' }, waiting: true, scale: 1 });
    expect(r.calls.slice(3).map((c) => [c.first, c.scale])).toEqual([[true, 1]]);
  });

  test('a deck saves with an HTML slide, the markup and every file it names kept as plain text where they are text, and an agent patches it at its address', async () => {
    const t = await bare();
    const me = await t.bearer('author');
    const a = await agent(t, me.headers);
    const b64 = (b: Uint8Array): string => Buffer.from(b).toString('base64');
    const said = await a.call('vantage_write', { writes: [{ address: '~/talk', text: DECK }, { address: '~/talk/pages/talk.md', text: SLIDES }], assets: Object.fromEntries(Object.entries(FILES).filter(([p]) => p !== 'pages/talk.md').map(([p, b]) => [p, b64(b)])) });
    expect(said).toContain('saved');
    const kept = (await t.ctx.db.query<{ attachments: { path: string; contentType: string }[] }>("select v.attachments from versions v join documents d on d.head_version_id = v.id where d.slug = 'talk'"))[0]!.attachments;
    expect(Object.fromEntries(kept.map((x) => [x.path, x.contentType]))).toMatchObject({ 'slides/garden.html': 'text/plain; charset=utf-8', 'style/deck.css': 'text/plain; charset=utf-8', 'style/fonts/serif.woff2': 'font/woff2', 'slides/art/seed.svg': 'image/svg+xml' });

    // An agent changes a slide by patching its HTML at its address, as it would a page.
    const ws = /saved (\S+)\/talk /.exec(said)![1]!;
    expect(await a.call('vantage_patch', { edits: [{ address: `${ws}/talk/slides/garden.html`, old: 'A platform is a garden', new: 'A platform grows' }] })).toContain('saved');
    expect(await a.call('vantage_read', { addresses: [`${ws}/talk/slides/garden.html`] })).toContain('<h1>A platform grows</h1>');
  });

  test("the editor's preview names a drawn slide's picture at the document's file route and never carries its bytes, so a deck of large pictures stays out of the drawing thread", async () => {
    const r = renderer();
    const t = await bare({ fetch: r.fetch, env: { SLIDE_RENDERER_URL: 'http://renderer.test' } });
    const me = await t.bearer('author');
    const a = await agent(t, me.headers);
    const b64 = (b: Uint8Array): string => Buffer.from(b).toString('base64');
    const said = await a.call('vantage_write', { writes: [{ address: '~/talk', text: DECK }, { address: '~/talk/pages/talk.md', text: SLIDES }], assets: Object.fromEntries(Object.entries(FILES).filter(([p]) => p !== 'pages/talk.md').map(([p, b]) => [p, b64(b)])) });
    const ws = /saved (\S+)\/talk /.exec(said)![1]!;
    const doc = (await t.ctx.db.query<{ id: string; yaml: string }>("select d.id, v.yaml from documents d join versions v on v.id = d.head_version_id where d.slug = 'talk'"))[0]!;
    expect(await htmlSlidesFor(t.ctx, doc.yaml, FILES, 'live')).toEqual({ 'slides/garden.html': PNG });
    const out = await t.json(`/api/v1/documents/${doc.id}/preview`, { method: 'POST', headers: me.headers, body: JSON.stringify({ yaml: doc.yaml, view: 'talk' }) });
    // The deck's slides are in the stage's entry, beside the picture.
    const text = JSON.stringify(out.body);
    const at = new RegExp(`/w/${ws}/talk/api/bundle/file/[0-9a-f]{64}`).exec(text)?.[0];
    expect([out.status, text.includes('data:image/png'), at !== undefined]).toEqual([200, false, true]);
    const served = await t.app.request(at!, { headers: me.headers });
    expect([served.status, new Uint8Array(await served.arrayBuffer())]).toEqual([200, PNG]);
  });
});
