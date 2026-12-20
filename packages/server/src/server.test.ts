import { expect, test } from 'bun:test';
import { join } from 'node:path';
import { RULES } from '@vantage/layout';
import { loadModelFromText } from '@vantage/model';
import { MapAssetSource, pngSize, renderPng } from '@vantage/render';
import { createApp } from './app.ts';
import { exportDocument, render, renderModel, validate } from './core.ts';

const shop = join(import.meta.dir, '..', '..', '..', 'examples', 'shop', 'shop.vantage.yaml');

test('a broken document is refused with the line that broke it, and is never drawn', async () => {
  const v = validate({ text: 'nodes:\n  - name: A\nviews:\n  - id: v\n    title: V\n    relations:\n      - { from: a, to: missing }\n' });
  expect([v.ok, v.diagnostics[0]!.code, v.diagnostics[0]!.line]).toEqual([false, 'unknown-node', 7]);
  const bad = await exportDocument({ file: shop, format: 'pdf', views: ['nope'] });
  expect([bad.result, bad.diagnostics.at(-1)!.code]).toEqual([undefined, 'unknown-view']);
  const res = await createApp({ file: shop }).request('/api/render', { method: 'POST', body: JSON.stringify({ text: 'nodes: [' }), headers: { 'content-type': 'application/json' } });
  expect(res.status).toBe(422);
});

test('a hidden view stays out of default renders and exports, and is still reachable by name', async () => {
  const text = 'nodes:\n  - name: A\n  - name: B\nviews:\n  - id: base\n    title: Base\n    hidden: true\n    relations:\n      - { from: a, to: b }\n  - id: ctx\n    title: Context\n    extends: [base]\n';
  expect(validate({ text }).views.map((x) => [x.id, x.hidden ?? false])).toEqual([['base', true], ['ctx', false]]);
  expect(render({ text }).result!.viewId).toBe('ctx');
  expect(render({ text, view: 'base' }).result!.viewId).toBe('base');
  expect((await exportDocument({ text, format: 'drawio' })).result!.viewIds).toEqual(['ctx']);
  expect((await exportDocument({ text, format: 'drawio', views: ['base'] })).result!.viewIds).toEqual(['base']);
});

test('on a disk the documents beside a file are its workspace: a copy carries the picture and its Story (VAN-3110)', () => {
  const page = join(shop, '..', 'how-an-order-works.vantage.yaml');
  expect(validate({ file: page }).diagnostics.filter((d) => d.severity !== 'info')).toEqual([]);
  const story = render({ file: page, format: 'html' }).result!.html!;
  expect(story).toContain('"id":"shop>requests"');
  expect(story).toContain('"away":{"document":"shop","view":"requests","here":true}');
  expect(render({ file: shop, format: 'html' }).result!.html!).toContain('"id":"how-an-order-works>how-an-order-works"');
  // A folder may hold only some of a workspace: a document it lacks is the hub's to check.
  expect(validate({ text: 'title: Lone\nviews:\n  - { id: lone, kind: doc, title: Lone, text: "The [[atlas>edge]]." }\n' }).ok).toBe(true);
});

test('a sheet of drawn slides is made of small pictures: one that nests every full picture runs a hub out of memory on a long deck', () => {
  const full = renderPng('<svg xmlns="http://www.w3.org/2000/svg" width="1920" height="1080"><rect width="1920" height="1080" fill="#2d6a4f"/></svg>', { scale: 1 }).bytes;
  const slides = ['garden', 'shed'].map((id) => `## The ${id} {#${id}}\n\nlayout: drawn\n\n![The ${id}](assets/${id}.png)\n`).join('\n');
  const model = loadModelFromText('title: Shop\nviews:\n  - id: review\n    kind: deck\n    title: Review\n    file: pages/review.md\n').model!;
  const assets = new MapAssetSource({ 'pages/review.md': new TextEncoder().encode(slides), 'assets/garden.png': full, 'assets/shed.png': full });
  const sheet = renderModel(model, { assets }, { view: 'review', format: 'png', scale: 1 }).result!;
  const held = [...sheet.svg.matchAll(/data:image\/png;base64,([^"]+)"/g)].map((m) => pngSize(Buffer.from(m[1]!, 'base64'))!.width);
  expect(held).toEqual([RULES.slide.sheetW, RULES.slide.sheetW]);
  expect(pngSize(sheet.png!)!.width).toBeGreaterThan(RULES.slide.sheetW * 2);
});
