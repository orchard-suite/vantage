import { expect, test } from 'bun:test';
import { loadModelFromText } from '@vantage/model';
import { docDiagnostics } from './doc-pages.ts';
import { MapAssetSource } from './hrefs.ts';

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

test('a glossary warns of a word two terms answer to and a term that says nothing, and asks no box of its sections', () => {
  const diags = docDiagnostics(loaded.model!, { assets: new MapAssetSource({ 'pages/words.md': new TextEncoder().encode(page) }) });
  expect(loaded.diagnostics.filter((d) => d.severity === 'error')).toEqual([]);
  expect(diags.filter((d) => d.code.startsWith('glossary-')).map((d) => d.code)).toEqual(['glossary-duplicate', 'glossary-empty']);
  expect(diags.some((d) => d.code === 'doc-section-unnamed')).toBe(false);
});
