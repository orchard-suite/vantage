import { describe, expect, test } from 'bun:test';
import { loadModelFromText } from '@vantage/model';
import { awayHref, splitAway, type AwaySource } from './away.ts';
import { renderDoc } from './doc.ts';
import { docAway } from './doc-pages.ts';

const MAP = loadModelFromText(`title: Map
nodes:
  - { id: catalog, name: Catalog, description: Every service. }
views:
  - id: seam
    title: The Seam
    include: { nodes: [catalog] }
`).model!;
const away: AwaySource = { model: (d) => (d === 'map' ? MAP : undefined), resources: () => ({}) };

describe('references into another document (VAN-3040)', () => {
  test('a reference splits at its document only when one is named', () => {
    expect(splitAway('map>catalog')).toEqual({ document: 'map', ref: 'catalog' });
    expect(splitAway('catalog')).toBeUndefined();
    expect(splitAway('>catalog')).toBeUndefined();
    expect(awayHref('map', 'seam', 'catalog')).toBe('map#seam/catalog');
  });

  test('with no source a reference is a plain link the hub checks later, never a box of this document', () => {
    const page = renderDoc('guide', 'The [[map>catalog|catalog]].');
    expect(page.nodes).toEqual([]);
    expect(page.away).toEqual([{ document: 'map', kind: 'box', id: 'catalog' }]);
    expect(page.html).toContain('<a class="v-away" data-document="map" href="map">catalog</a>');
  });

  test('with a source a box reads its name and opens the picture that draws it; one that is gone reads as broken', () => {
    const page = renderDoc('guide', 'The [[map>catalog]] and [[map>gone]].', undefined, docAway(away, 'light'));
    expect(page.html).toContain('href="map#seam/catalog" title="Every service.">Catalog</a>');
    expect(page.html).toContain('class="v-away-broken"');
  });

  test('a section that names a box of another document names a box', () => {
    const words = Array.from({ length: 30 }, () => 'word').join(' ');
    const page = renderDoc('guide', `## Part\n\n${words} [[map>catalog]].`);
    expect(page.sections.find((s) => s.id === 'part')!.nodes).toEqual(['map>catalog']);
  });
});
