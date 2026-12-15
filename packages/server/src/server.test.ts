import { expect, test } from 'bun:test';
import { join } from 'node:path';
import { createApp } from './app.ts';
import { exportDocument, render, validate } from './core.ts';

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
