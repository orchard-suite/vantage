import { expect, test } from 'bun:test';
import { loadModelFromText } from '@vantage/model';
import { awayHref, splitAway, type AwaySource } from './away.ts';
import { renderDoc } from './doc.ts';
import { docDiagnostics } from './doc-pages.ts';

const MAP = loadModelFromText(`title: Map
nodes:
  - { id: catalog, name: Catalog, description: Every service. }
views:
  - id: seam
    title: The Seam
    include: { nodes: [catalog] }
`).model!;
const away: AwaySource = { model: (d) => (d === 'map' ? MAP : undefined), resources: () => ({}) };

test('a reference into another document is never a box of this one, and a page beside its picture is checked against that document (VAN-3040, VAN-3110)', () => {
  // a reference splits at its document only when one is named
  {
    expect(splitAway('map>catalog')).toEqual({ document: 'map', ref: 'catalog' });
    expect(splitAway('catalog')).toBeUndefined();
    expect(splitAway('>catalog')).toBeUndefined();
    expect(awayHref('map', 'seam', 'catalog')).toBe('map#seam/catalog');
  }
  // with no source a reference is a plain link the hub checks later, never a box of this document
  {
    const page = renderDoc('guide', 'The [[map>catalog|catalog]].');
    expect(page.nodes).toEqual([]);
    expect(page.away).toEqual([{ document: 'map', kind: 'box', id: 'catalog' }]);
    expect(page.html).toContain('<a class="v-away" data-document="map" data-box="catalog" href="map">catalog</a>');
  }
  // a section that names a box of another document names a box
  {
    const words = Array.from({ length: 30 }, () => 'word').join(' ');
    const page = renderDoc('guide', `## Part\n\n${words} [[map>catalog]].`);
    expect(page.sections.find((s) => s.id === 'part')!.nodes).toEqual(['map>catalog']);
  }
  // a page read beside a picture of another document is checked against that document (VAN-3110)
  {
    const story = (beside: string) => loadModelFromText(`title: Story\nviews:\n  - { id: story, kind: doc, title: Story, beside: "${beside}", text: "The [[map>catalog]]." }\n`);
    const found = (beside: string): string => docDiagnostics(story(beside).model!, { away }).filter((d) => d.severity === 'error').map((d) => d.message).join(' ');
    expect(story('map>seam').diagnostics.filter((d) => d.severity === 'error')).toEqual([]);
    expect(found('map>seam')).toBe('');
    expect(found('map>gone')).toContain('view map>gone');
    expect(found('atlas>seam')).toContain('document atlas');
    expect(story('map>').diagnostics.map((d) => d.message).join(' ')).toContain('names no view');
  }
});

