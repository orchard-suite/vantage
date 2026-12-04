import { describe, expect, test } from 'bun:test';
import { pictureById, lentHref, pickerOrder, type Bundle, type BundleView } from './bundle.ts';
import { lend, wanted } from './lend.ts';

const view = (id: string, kind: BundleView['kind'], beside?: string): BundleView => ({ id, title: id, kind, svg: '<svg/>', width: 1, height: 1, boxes: [], edges: [], metrics: { score: 1, crossings: 0, notes: [] }, ...(beside !== undefined ? { beside } : {}) });

describe('a page read beside a picture of another document (VAN-3110)', () => {
  test('the pictures to borrow are the ones pages name with a document', () => {
    const asked = wanted([view('story', 'doc', 'map>requests'), view('more', 'doc', 'map>seam'), view('own', 'doc', 'whole'), view('whole', 'relation')]);
    expect([...asked.keys()]).toEqual(['map']);
    expect([...asked.get('map')!]).toEqual(['requests', 'seam']);
  });

  test('a lent picture keeps the id the page names it with, and stays out of the document\'s own views', () => {
    const lent = lend('map', [view('requests', 'relation'), view('notes', 'doc')], undefined);
    expect(lent.views.map((v) => v.id)).toEqual(['map>requests']);
    const bundle = { title: 'Story', theme: 'light', views: [view('story', 'doc', 'map>requests')], diagnostics: [], lent: [lent] } satisfies Bundle;
    const pic = pictureById(bundle, 'map>requests')!;
    expect(pic.away).toEqual({ document: 'map', view: 'requests' });
    expect(lentHref(pic)).toBe('map#requests');
    expect(pickerOrder(bundle.views).map((v) => v.id)).toEqual(['story']);
    expect(pictureById(bundle, 'gone')).toBeUndefined();
  });
});
