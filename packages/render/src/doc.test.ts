import { expect, test } from 'bun:test';
import { loadModelFromText } from '@vantage/model';
import { renderDoc } from './doc.ts';
import { docDiagnostics } from './doc-pages.ts';
import { MapAssetSource, type AssetSource } from './hrefs.ts';
import { bundleOf } from './bundle.ts';

/** What the page checks find wrong; coverage notes are tested on their own. */
const problems = (model: Parameters<typeof docDiagnostics>[0], assets: AssetSource) => docDiagnostics(model, { assets }).filter((d) => d.severity !== 'info' && d.code !== 'doc-elsewhere');

const YAML = `title: Shop
nodes:
  - name: Web App
  - name: Orders API
relations:
  - { from: web-app, to: orders-api, label: calls, tags: [requests] }
views:
  - id: requests
    title: Requests
    include: { tags: [requests] }
  - id: guide
    kind: doc
    title: Guide
    file: pages/guide.md
    beside: requests
  - id: notes
    kind: doc
    title: Notes
    text: "## Start {#start}\\n\\nSee [[web-app]]."
`;

const files = (guide: string): MapAssetSource => new MapAssetSource({ 'pages/guide.md': new TextEncoder().encode(guide) });

test('a page or a description runs no raw HTML and no script link', () => {
  const p = renderDoc('guide', '<script>alert(1)</script>\n\n[x](javascript:alert(1)) <img src=x onerror=alert(1)>\n\n![p](pages/secret.png)\n');
  expect(p.html).not.toContain('<script');
  expect(p.html).not.toContain('<img');
  expect(p.html).not.toContain('href="javascript');
  expect(p.html).toContain('&lt;script&gt;');
  const model = loadModelFromText(`description: "**Two hosts.** See [[web-app]]. <script>x</script>"\n${YAML}`).model!;
  const b = bundleOf(model, [], { embedFonts: false }) as { descriptionHtml?: string };
  expect(b.descriptionHtml).toContain('<strong>Two hosts.</strong>');
  expect(b.descriptionHtml).not.toContain('<script>');
});

test('a page that points at nothing, has two sources, or sits in a diagram is told so', () => {
  const model = loadModelFromText(YAML).model!;
  expect(problems(model, files('The [[web-app]] in [the view](view:requests) and [start](view:notes#start).'))).toEqual([]);
  const bad = problems(model, files('[[gone]] ![x](view:nope) [y](view:notes#missing) [z](view:requests/ghost) ![d](view:notes)'));
  expect(bad.map((d) => d.severity)).toEqual(['error']);
  for (const word of ['box gone', 'view nope as a figure', 'heading missing of notes', 'box ghost in view requests', 'view notes as a figure']) expect(bad[0]!.message).toContain(word);
  const d = loadModelFromText(YAML.replace('file: pages/guide.md', 'text: hi\n    file: pages/guide.md').replace('beside: requests', 'beside: notes')).diagnostics.map((x) => x.code);
  expect(d).toContain('doc-source');
  expect(d).toContain('unknown-view');
  // One page is one document (VAN-3110): a page in a diagram, or a second page, is told to move.
  const codes = (yaml: string, md: string): string[] => docDiagnostics(loadModelFromText(yaml).model!, { assets: files(md) }).filter((x) => x.severity === 'warning').map((x) => x.code);
  const alone = 'title: Guide\nviews:\n  - { id: guide, kind: doc, title: Guide, file: pages/guide.md }\n';
  expect(codes(YAML, 'The [[web-app]] answers.')).toContain('doc-elsewhere');
  expect(codes(alone, 'Our strategy, in words.')).not.toContain('doc-elsewhere');
  expect(codes(`${alone}  - { id: more, kind: doc, title: More, text: More. }\n`, 'Our strategy, in words.')).toContain('doc-many');
  expect(codes(alone, 'Our strategy, in words.')).not.toContain('doc-many');
});
