import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { TOOL_DOOR } from '@vantage/mcp';
import { testApp } from '../testing.ts';
import { agent } from '../mcp/testing.ts';
import { createWorker } from '../worker/loop.ts';

const FACE = join(import.meta.dir, '..', '..', '..', 'render', 'assets', 'fonts', 'Inter-Regular.ttf');

const STYLE = `title: Brand
style:
  colors: { canvas: "#ffffff", ink: "#14213d", muted: "#4a5568", accent: "#d1461f" }
  font: { family: Brand Sans, regular: fonts/brand.ttf, licence: web-and-embed }
  logo: { file: assets/logo.svg, place: top-right, height: 40 }
  frame: { footer: "Brand: {deck}", line: Internal only. }
`;

const deck = (style: string): string => `title: Review\nviews:\n  - id: review\n    kind: deck\n    title: Review\n    file: pages/review.md\n${style ? `    style: ${style}\n` : ''}`;
const SLIDES = '## Cover\n\nHello.\n\n## Point {#point}\n\n- One thing.\n';

/** What a call answered, error or not. */
async function said(x: Awaited<ReturnType<typeof agent>>, name: string, args: Record<string, unknown>): Promise<string> {
  return (await x.attempt(name, args)).text;
}

async function setUp() {
  const t = await testApp();
  const designer = await t.bearer('designer', { admin: true });
  const team = await t.json('/api/v1/workspaces', { method: 'POST', headers: designer.headers, body: JSON.stringify({ name: 'Brand' }) });
  const brand = String(team.body['slug']);
  const d = await agent(t, designer.headers);
  const logo = '<svg xmlns="http://www.w3.org/2000/svg" width="48" height="48"><rect width="48" height="48" fill="#d1461f"/></svg>';
  const b64 = (bytes: Uint8Array | string): string => Buffer.from(bytes).toString('base64');
  const saved = await d.call('vantage_write', { writes: [{ address: `${brand}/acme`, text: STYLE }], assets: { 'fonts/brand.ttf': b64(readFileSync(FACE)), 'assets/logo.svg': b64(logo) } });
  expect(saved).toContain(`saved ${brand}/acme`);
  const author = await t.bearer('author');
  const a = await agent(t, author.headers);
  return { t, d: Object.assign(d, { headers: designer.headers }), a, author, ref: `${brand}/acme` };
}

describe('styles', () => {
  test('a deck cannot name a style with no edition; once its steward publishes, the deck saves and draws in it', async () => {
    const { t, d, a, author, ref } = await setUp();
    const refused = await said(a, 'vantage_write', { writes: [{ address: '~/review', text: deck(ref) }, { address: '~/review/pages/review.md', text: SLIDES }] });
    expect(refused).toContain(`no style ${ref}`);
    expect(await d.call(TOOL_DOOR, { tool: 'vantage_styles', arguments: { address: ref } })).toContain('has no edition yet');
    const published = await d.call(TOOL_DOOR, { tool: 'vantage_styles', arguments: { address: ref, publish: 'First look' } });
    expect(published).toContain(`published ${ref}@1`);
    const saved = await a.call('vantage_write', { writes: [{ address: '~/review', text: deck(ref) }, { address: '~/review/pages/review.md', text: SLIDES }] });
    const ws = /saved (\S+)\/review version/.exec(saved)![1]!;
    expect(await a.call('vantage_render', { address: `${ws}/review`, view: 'review#point' })).toContain('view review: 1920x1080');
    await createWorker(t.ctx).drain();
    const shell = (await (await t.app.request(`/w/${ws}/review/api/bundle`, { headers: author.headers })).json()) as { views: { id: string; digest: string }[] };
    const res = await t.app.request(`/w/${ws}/review/api/bundle/view?view=review&d=${shell.views[0]!.digest}`, { headers: author.headers });
    const svg = await res.text();
    expect(svg).toContain('Brand Sans');
    expect(svg).toContain('Internal only.');
    expect(svg).toContain('data:image/svg+xml');
    expect(await d.call(TOOL_DOOR, { tool: 'vantage_styles', arguments: { address: ref } })).toContain(`${ref}@1`);
    await t.ctx.db.close();
  });

  test('only a steward, an author of the style\'s workspace, publishes it', async () => {
    const { t, a, ref } = await setUp();
    expect(await said(a, TOOL_DOOR, { tool: 'vantage_styles', arguments: { address: ref, publish: 'mine now' } })).not.toContain('published');
    await t.ctx.db.close();
  });

  test('a deck may pin an edition, and a publish names the decks that follow and what no longer fits', async () => {
    const { t, d, a, ref } = await setUp();
    await d.call(TOOL_DOOR, { tool: 'vantage_styles', arguments: { address: ref, publish: 'one' } });
    expect(await said(a, 'vantage_write', { writes: [{ address: '~/pinned', text: deck(`${ref}@1`) }, { address: '~/pinned/pages/review.md', text: SLIDES }] })).toContain('saved');
    expect(await said(a, 'vantage_write', { writes: [{ address: '~/gone', text: deck(`${ref}@9`) }, { address: '~/gone/pages/review.md', text: SLIDES }] })).toContain(`no style ${ref}@9`);
    expect(await a.call('vantage_write', { writes: [{ address: '~/follows', text: deck(ref) }, { address: '~/follows/pages/review.md', text: SLIDES }] })).toContain('saved');
    const second = await d.call(TOOL_DOOR, { tool: 'vantage_styles', arguments: { address: ref, publish: 'two' } });
    expect(second).toContain(`published ${ref}@2`);
    expect(second).toMatch(/\/follows: fits/);
    expect(second).not.toContain('/pinned');
    await t.ctx.db.close();
  });

  test('a deck that names no style takes its scope\'s default, the nearest one up the tree; none keeps the house look', async () => {
    const { t, d, ref } = await setUp();
    await d.call(TOOL_DOOR, { tool: 'vantage_styles', arguments: { address: ref, publish: 'one' } });
    const team = await t.json('/api/v1/workspaces', { method: 'POST', headers: (await t.bearer('designer', { admin: true })).headers, body: JSON.stringify({ name: 'Shop' }) });
    const shop = String(team.body['slug']);
    const tree = `source: hub\nprofile: [description, style]\nscopes:\n  - id: acme\n    name: Acme\n    kind: organization\n    profile:\n      style: ${ref}\n  - id: shop\n    name: Shop\n    kind: team\n    parent: acme\nworkspaces:\n  ${shop}: shop\n`;
    expect(await d.call('vantage_write', { writes: [{ address: 'scopes', text: tree }] })).toContain('scopes:');
    await d.call('vantage_write', { writes: [{ address: `${shop}/review`, text: deck('') }, { address: `${shop}/review/pages/review.md`, text: SLIDES }] });
    await d.call('vantage_write', { writes: [{ address: `${shop}/plain`, text: deck('none') }, { address: `${shop}/plain/pages/review.md`, text: SLIDES }] });
    await createWorker(t.ctx).drain();
    const entry = async (doc: string): Promise<string> => {
      const shell = (await (await t.app.request(`/w/${shop}/${doc}/api/bundle`, { headers: d.headers })).json()) as { views: { id: string; digest: string }[] };
      return (await t.app.request(`/w/${shop}/${doc}/api/bundle/view?view=review&d=${shell.views[0]!.digest}`, { headers: d.headers })).text();
    };
    expect(await entry('review')).toContain('Brand Sans');
    expect(await entry('plain')).not.toContain('Brand Sans');
    await t.ctx.db.close();
  });
});
