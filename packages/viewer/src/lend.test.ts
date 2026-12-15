import { expect, test } from 'bun:test';
import { baseOf, movedHref, pictureById, lentHref, pickerOrder, type Bundle, type BundleView } from './bundle.ts';
import { lend, wanted } from './lend.ts';
import { storyPair } from './story-switch.ts';

const view = (id: string, kind: BundleView['kind'], beside?: string): BundleView => ({ id, title: id, kind, svg: '<svg/>', width: 1, height: 1, boxes: [], edges: [], metrics: { score: 1, crossings: 0, notes: [] }, ...(beside !== undefined ? { beside } : {}) });

test('a lent picture and the page that walks it find each other, and an old link to a moved page goes where it lives now (VAN-3110)', () => {
  // the pictures to borrow are the ones pages name with a document
  {
    const asked = wanted([view('story', 'doc', 'map>requests'), view('more', 'doc', 'map>seam'), view('own', 'doc', 'whole'), view('whole', 'relation')]);
    expect([...asked.keys()]).toEqual(['map']);
    expect([...asked.get('map')!]).toEqual(['requests', 'seam']);
  }
  // a lent picture keeps the id the page names it with, and stays out of the document\'s own views
  {
    const lent = lend('map', [view('requests', 'relation'), view('notes', 'doc')], undefined);
    expect(lent.views.map((v) => v.id)).toEqual(['map>requests']);
    const bundle = { title: 'Story', theme: 'light', views: [view('story', 'doc', 'map>requests')], diagnostics: [], lent: [lent] } satisfies Bundle;
    const pic = pictureById(bundle, 'map>requests')!;
    expect(pic.away).toEqual({ document: 'map', view: 'requests' });
    expect(lentHref(pic)).toBe('map#requests');
    expect(pickerOrder(bundle.views).map((v) => v.id)).toEqual(['story']);
    expect(pictureById(bundle, 'gone')).toBeUndefined();
  }
  // a picture and the page that walks it are one pair, wherever the page lives
  {
    const lent = lend('map', [view('requests', 'relation')], undefined);
    const story = view('story', 'doc', 'map>requests');
    const pages = { title: 'Story', theme: 'light', views: [story], diagnostics: [], lent: [lent] } satisfies Bundle;
    expect(storyPair(pages, story, baseOf(pages, story))).toEqual({ on: 'story', picture: 'map#requests', stories: [{ title: 'story', href: '#story' }] });
    // The diagram hears of the page from the hub, and of a page it still holds from itself.
    const requests = view('requests', 'relation');
    const map = { title: 'Map', theme: 'light', views: [requests, view('own', 'doc', 'requests'), view('seam', 'relation')], diagnostics: [], hub: { documentId: 'd', version: 'v', canEdit: false, apiBase: '/api/v1', stories: [{ view: 'requests', document: 'how-it-answers', page: 'story', title: 'How it answers' }] } } satisfies Bundle;
    expect(storyPair(map, requests, requests)).toEqual({ on: 'picture', picture: '#requests', stories: [{ title: 'own', href: '#own' }, { title: 'How it answers', href: 'how-it-answers#story' }] });
    expect(storyPair(map, map.views[2], map.views[2])).toBeUndefined();
  }
  // an old link to a page that moved goes to the document that holds it now
  {
    const bundle = { title: 'Map', theme: 'light', views: [view('requests', 'relation')], diagnostics: [], hub: { documentId: 'd', version: 'v', canEdit: false, canDelete: false, workspace: { name: 'Shop', url: '/w/shop' }, apiBase: '/api/v1', moved: { how: '/w/shop/how-an-order-works' } } } satisfies Bundle;
    expect(movedHref(bundle, '#how/arrive')).toBe('/w/shop/how-an-order-works#how/arrive');
    expect(movedHref(bundle, '#requests')).toBeUndefined();
    expect(movedHref(bundle, '')).toBeUndefined();
  }
});

