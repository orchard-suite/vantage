import { expect, test } from 'bun:test';
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { loadModelFromFile, loadModelFromText, type Model } from '@vantage/model';
import { renderDoc } from './doc.ts';
import { docDiagnostics, docEntry, documentFiles } from './doc-pages.ts';
import { FileAssetSource, resourceDiagnostics } from './assets.ts';
import { MapIconSource } from './icons/source.ts';
import { MapAssetSource, type AssetSource } from './hrefs.ts';
import { buildBundle } from './bundle.ts';
import { standaloneHtml } from './html.ts';

/** What the page checks find wrong; coverage notes are tested on their own. */
const problems = (model: Parameters<typeof docDiagnostics>[0], assets: AssetSource) => docDiagnostics(model, { assets }).filter((d) => d.severity !== 'info');

const YAML = `title: Runbook
nodes:
  - name: Web App
views:
  - id: guide
    kind: doc
    title: Guide
    file: pages/guide.md
`;

/** The smallest PNG: one transparent pixel. */
const PNG = Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII='), (c) => c.charCodeAt(0));
const PAGE = '## Sign in\n\n![The sign-in screen](assets/screen.png)\n\n![Again](./assets/screen.png)\n';

const files = (page: string, extra: Record<string, Uint8Array> = { 'assets/screen.png': PNG }): MapAssetSource => new MapAssetSource({ 'pages/guide.md': new TextEncoder().encode(page), ...extra });
const model = (): Model => loadModelFromText(YAML).model!;
const guide = (m: Model) => {
  const v = m.views.find((x) => x.id === 'guide')!;
  if (v.kind !== 'doc') throw new Error('expected a doc view');
  return v;
};

test('a page reaches no file outside its document, and a file it names that is gone is an error', () => {
  const p = renderDoc('guide', '![a](../secret.png) ![b](/etc/x.png) ![c](%2e%2e/x.png) ![d](assets/../../x.png) ![e](file:x.png)', () => 'data:image/png;base64,AAAA');
  expect(p.files).toEqual([]);
  // A `file:` address is not a link at all, so it stays text.
  expect(p.refused).toEqual(['../secret.png', '/etc/x.png', '%2e%2e/x.png', 'assets/../../x.png']);
  expect(p.html).not.toContain('<img');
  expect(problems(model(), files(PAGE))).toEqual([]);
  const missing = problems(model(), files('![x](assets/gone.png) ![y](pages/guide.md)'));
  expect(missing.map((d) => d.severity)).toEqual(['error']);
  expect(missing[0]!.message).toContain('file assets/gone.png');
  expect(missing[0]!.message).toContain('file pages/guide.md (not a picture');
  const outside = problems(model(), files('![x](../../etc/passwd.png)'));
  expect(outside.map((d) => [d.severity, d.code])).toEqual([['error', 'doc-file-outside']]);
  // A doc view whose page the document does not carry is an error, reported once.
  const m = model();
  expect(problems(m, new MapAssetSource({})).map((d) => [d.severity, d.code])).toEqual([['error', 'doc-file-missing']]);
  const all = resourceDiagnostics(m, { icons: new MapIconSource({}), assets: new MapAssetSource({}) });
  expect(all.filter((d) => d.message.includes('pages/guide.md')).map((d) => d.code)).toEqual(['doc-file-missing']);
});

test('the pictures a page embeds travel with the document: its files, the viewer, the export, and a laptop folder', () => {
  expect(renderDoc('guide', PAGE).files).toEqual(['assets/screen.png']);
  expect(documentFiles(model(), files(PAGE))).toEqual(['assets/screen.png', 'pages/guide.md']);
  const entry = docEntry(guide(model()), { assets: files(PAGE) }) as { doc: { html: string } };
  expect(entry.doc.html).toContain('src="data:image/png;base64,');
  expect((docEntry(guide(model()), { assets: files(PAGE, {}) }) as { doc: { html: string } }).doc.html).not.toContain('<img');
  expect(standaloneHtml(buildBundle(model(), { assets: files(PAGE) }) as Record<string, unknown>)).toContain('data:image/png;base64,');
  const dir = mkdtempSync(join(tmpdir(), 'vantage-doc-files-'));
  mkdirSync(join(dir, 'pages'));
  mkdirSync(join(dir, 'assets'));
  writeFileSync(join(dir, 'runbook.vantage.yaml'), YAML);
  writeFileSync(join(dir, 'pages', 'guide.md'), PAGE);
  writeFileSync(join(dir, 'assets', 'screen.png'), PNG);
  const lm = loadModelFromFile(join(dir, 'runbook.vantage.yaml')).model!;
  const assets = new FileAssetSource();
  expect(problems(lm, assets)).toEqual([]);
  expect((docEntry(guide(lm), { assets }) as { doc: { html: string } }).doc.html).toContain('src="data:image/png;base64,');
  expect(documentFiles(lm, assets)).toContain(join(dir, 'assets', 'screen.png'));
});

test("a text's own files draw by name, spaces and all, and a link around one holds no second link", () => {
  const held = (name: string) => (name === 'board v2.html' ? ({ href: '/f/1', show: 'page' } as const) : name === 'a.png' ? ({ href: '/f/2', show: 'image' } as const) : name === 'log.txt' ? ({ href: '/f/3', show: 'link' } as const) : undefined);
  const html = (md: string) => renderDoc('x', md, undefined, undefined, undefined, held).html;
  for (const md of ['![The plan](board v2.html)', '![The plan](board%20v2.html)', '![The plan](<board v2.html>)']) expect(html(md)).toContain('<iframe src="/f/1" sandbox=""');
  expect(html('[![shot](a.png)](https://example.com)').match(/<a /g)).toHaveLength(1);
  expect(html('![the log](log.txt)')).toContain('<a class="v-shown-link" href="/f/3" target="_blank" rel="noopener">the log</a>');
  expect(html('![<b>gone</b>](no such.png) ![gone](gone.png)')).not.toContain('<a ');
  expect(html('`![The plan](board v2.html)`')).toContain('<code>![The plan](board v2.html)</code>');
});
