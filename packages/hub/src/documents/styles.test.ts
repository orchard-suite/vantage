/** A brand style (a shared deck look) is published by its steward, and a deck names an edition that exists. */
import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { TOOL_DOOR } from '@vantage/mcp';
import { world } from '../testing.ts';
import { agent } from '../mcp/testing.ts';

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

/** A designer's Brand space holding the acme style, with its face and logo, not yet published; and an author. */
const brand = world(async (t) => {
  const designer = await t.bearer('designer', { admin: true });
  const team = await t.json('/api/v1/workspaces', { method: 'POST', headers: designer.headers, body: JSON.stringify({ name: 'Brand' }) });
  const slug = String(team.body['slug']);
  const d = await agent(t, designer.headers);
  const logo = '<svg xmlns="http://www.w3.org/2000/svg" width="48" height="48"><rect width="48" height="48" fill="#d1461f"/></svg>';
  const b64 = (bytes: Uint8Array | string): string => Buffer.from(bytes).toString('base64');
  expect(await d.call('vantage_write', { writes: [{ address: `${slug}/acme`, text: STYLE }], assets: { 'fonts/brand.ttf': b64(readFileSync(FACE)), 'assets/logo.svg': b64(logo) } })).toContain(`saved ${slug}/acme`);
  const author = await t.bearer('author');
  return { designer: designer.headers, author: author.headers, ref: `${slug}/acme` };
});

async function setUp() {
  const t = await brand();
  return { t, d: await agent(t, t.made.designer), a: await agent(t, t.made.author), ref: t.made.ref };
}

const write = (address: string, style: string) => ({ writes: [{ address, text: deck(style) }, { address: `${address}/pages/review.md`, text: SLIDES }] });

describe('styles', () => {
  test('a deck cannot name a style with no edition, and only its steward, an author of its space, publishes one', async () => {
    const { d, a, ref } = await setUp();
    expect(await said(a, 'vantage_write', write('~/review', ref))).toContain(`no style ${ref}`);
    expect(await d.call(TOOL_DOOR, { tool: 'vantage_styles', arguments: { address: ref } })).toContain('has no edition yet');
    expect(await said(a, TOOL_DOOR, { tool: 'vantage_styles', arguments: { address: ref, publish: 'mine now' } })).not.toContain('published');
    expect(await d.call(TOOL_DOOR, { tool: 'vantage_styles', arguments: { address: ref, publish: 'First look' } })).toContain(`published ${ref}@1`);
    expect(await a.call('vantage_write', write('~/review', ref))).toContain('saved');
  });

  test('a deck may pin an edition, never one that does not exist, and a publish names the decks that follow and not the pinned', async () => {
    const { d, a, ref } = await setUp();
    await d.call(TOOL_DOOR, { tool: 'vantage_styles', arguments: { address: ref, publish: 'one' } });
    expect(await said(a, 'vantage_write', write('~/pinned', `${ref}@1`))).toContain('saved');
    expect(await said(a, 'vantage_write', write('~/gone', `${ref}@9`))).toContain(`no style ${ref}@9`);
    expect(await a.call('vantage_write', write('~/follows', ref))).toContain('saved');
    const second = await d.call(TOOL_DOOR, { tool: 'vantage_styles', arguments: { address: ref, publish: 'two' } });
    expect(second).toContain(`published ${ref}@2`);
    expect(second).toMatch(/\/follows: fits/);
    expect(second).not.toContain('/pinned');
  });
});
