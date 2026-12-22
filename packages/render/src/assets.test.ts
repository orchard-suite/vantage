import { expect, test } from 'bun:test';
import { loadModelFromText } from '@vantage/model';
import { modelResources, pictureIcon, resourceDiagnostics } from './assets.ts';
import { MapAssetSource, dataUrl } from './hrefs.ts';
import { FileIconSource, LayeredIconSource, MapIconSource } from './icons/source.ts';
import { renderPng } from './png.ts';

const LOGO = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><rect width="10" height="10" fill="#c33"/></svg>';
const PNG = renderPng(`<svg xmlns="http://www.w3.org/2000/svg" width="4" height="4"><rect width="4" height="4" fill="#3c3"/></svg>`, { scale: 1 }).bytes;
const enc = new TextEncoder();

const yaml = `
title: Assets
profiles: [azure]
icons:
  acme/logo: logo.svg
  acme/mark: mark.png
nodes:
  - { name: Acme, icon: acme/logo }
  - { name: Mark, icon: acme/mark }
  - { name: Vault, type: keyvault }
  - { name: Screen, type: image, image: shots/screen.png, imageWidth: 40, imageHeight: 30 }
  - { name: Ghost, icon: acme/ghost }
  - { name: Lost, type: image, image: lost.png }
relations:
  - { from: Acme, to: Vault }
views:
  - { id: main, kind: relation, title: Main, include: { nodes: [Acme, Mark, Vault, Screen, Ghost, Lost] } }
`;

test('a custom icon is one picture inside a symbol, so its markup never reaches the page', () => {
  const hostile = pictureIcon(`data:image/svg+xml;base64,${Buffer.from('<svg onload="alert(1)"><script>alert(1)</script></svg>').toString('base64')}`);
  expect(hostile).not.toContain('script');
  expect(hostile).not.toContain('onload');
});

test('the icons and files resolve over the shipped packs, layer by layer, and what is missing is a warning', () => {
  const { model, diagnostics } = loadModelFromText(yaml, 'doc.vantage.yaml');
  const assets = new MapAssetSource({ 'logo.svg': enc.encode(LOGO), 'mark.png': PNG, 'shots/screen.png': PNG });
  const res = modelResources(model!, new FileIconSource(), assets);
  expect(diagnostics.filter((d) => d.severity === 'error')).toEqual([]);
  expect(res.icons.get('acme/logo')).toContain('data:image/svg+xml;base64,');
  expect(res.icons.get('acme/mark')).toContain('data:image/png;base64,');
  expect(res.icons.has('azure/key-vaults')).toBe(true);
  expect(resourceDiagnostics(model!, res).map((d) => `${d.code}: ${d.message}`)).toEqual(['unknown-icon: icon acme/ghost is not in any icon pack (ghost)', 'missing-asset: file lost.png is missing']);
  const icons = new LayeredIconSource([new MapIconSource({ 'a/x': 'first' }), new MapIconSource({ 'a/x': 'second', 'b/y': 'only' })]);
  expect(icons.get('a/x')).toBe('first');
  expect(icons.get('b/y')).toBe('only');
  expect(icons.list()).toEqual(['a/x', 'b/y']);
  expect(icons.has('c/z')).toBe(false);
});

test('a data address is the same base64 whether the runtime writes it or it is built in pieces', () => {
  const bytes = new Uint8Array(70_000).map((_, i) => (i * 37) % 256);
  const plain = Object.defineProperty(bytes.slice(), 'toBase64', { value: undefined });
  const want = `data:image/png;base64,${Buffer.from(bytes).toString('base64')}`;
  expect([dataUrl('image/png', bytes), dataUrl('image/png', plain)]).toEqual([want, want]);
});
