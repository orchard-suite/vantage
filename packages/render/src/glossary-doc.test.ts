import { describe, expect, test } from 'bun:test';
import { loadModelFromText } from '@vantage/model';
import { renderDoc } from './doc.ts';
import { docDiagnostics } from './doc-pages.ts';
import { MapAssetSource } from './hrefs.ts';

describe('term links (VAN-3099)', () => {
  test('a page names terms three ways, and each is listed by its key', () => {
    const page = renderDoc('guide', 'We price by [[term:Cost Plus]], [[term:cost-plus|our way]], and [the rate](term:Burden%20Rate).');
    expect(page.terms).toEqual(['term:cost-plus', 'term:burden-rate']);
    expect(page.html).toContain('<a class="v-term" data-term="term:cost-plus">Cost Plus</a>');
    expect(page.html).toContain('>our way</a>');
    expect(page.nodes).toEqual([]);
  });

  test('drawn for a reader, a term links to its definition with the definition on hover; one with no link stays words', () => {
    const links = { get: (k: string) => (k === 'term:cost-plus' ? { url: 'https://hub/w/shop/words#cost-plus', title: 'Cost and a fixed markup.' } : undefined) };
    const page = renderDoc('guide', '[[term:Cost Plus]] and [[term:Nothing]]', undefined, undefined, links);
    expect(page.html).toContain('href="https://hub/w/shop/words#cost-plus" title="Cost and a fixed markup."');
    expect(page.html).toContain('<a class="v-term" data-term="term:nothing">Nothing</a>');
  });
});

describe('a glossary page', () => {
  const yaml = `title: Words
views:
  - id: words
    kind: doc
    title: Words
    glossary: true
    file: pages/words.md
`;
  const page = `## Cost Plus

A price built from cost and a markup, long enough that a page of prose would be asked to name a box somewhere in its words here.

## Cost Plus

## Burden Rate

Status: not yet defined
`;
  const loaded = loadModelFromText(yaml + 'nodes:\n  - name: Estimator\n');

  test('warns of a word two terms answer to and a term that says nothing, and asks no box of its sections', () => {
    const diags = docDiagnostics(loaded.model!, { assets: new MapAssetSource({ 'pages/words.md': new TextEncoder().encode(page) }) });
    expect(loaded.diagnostics.filter((d) => d.severity === 'error')).toEqual([]);
    expect(diags.filter((d) => d.code.startsWith('glossary-')).map((d) => d.code)).toEqual(['glossary-duplicate', 'glossary-empty']);
    expect(diags.some((d) => d.code === 'doc-section-unnamed')).toBe(false);
  });
});
