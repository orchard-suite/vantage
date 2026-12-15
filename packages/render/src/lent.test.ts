import { expect, test } from 'bun:test';
import { carried, storiesIn, type Lendable } from './lent.ts';

const view = (id: string, kind: string, beside?: string): Lendable & { group?: string } => ({ id, kind, ...(beside !== undefined ? { beside } : {}) });

test('a copy that stands alone carries the other side it walks, and only that, and one that borrows nothing comes back as it was (VAN-3110)', () => {
  // a page copy holds the picture it walks, and only that one
  {
    const story = { title: 'Story', views: [view('story', 'doc', 'map>requests')] };
    const out = carried(story, 'story', [{ document: 'map', views: [view('requests', 'relation'), view('whole', 'relation')], kit: { nodes: [] } }]) as typeof story & { lent: unknown };
    expect(out.views).toEqual(story.views);
    expect(out.lent).toEqual([{ document: 'map', views: [{ id: 'map>requests', kind: 'relation', away: { document: 'map', view: 'requests', here: true } }], kit: { nodes: [] } }]);
  }
  // a diagram copy holds the pages that walk its pictures, read beside its own view
  {
    const map = { views: [view('requests', 'relation')] };
    const out = carried(map, 'map', [{ document: 'story', views: [{ ...view('story', 'doc', 'map>requests'), group: 'Guides' }, view('notes', 'doc'), view('else', 'doc', 'atlas>edge')] }]);
    expect(out.views).toEqual([view('requests', 'relation'), { id: 'story>story', kind: 'doc', beside: 'requests', asDocument: 'map' } as Lendable]);
    expect(storiesIn('map', 'story', [view('requests', 'relation')])).toEqual([]);
  }
  // a bundle that borrows nothing comes back as it was
  {
    const map = { views: [view('requests', 'relation')] };
    expect(carried(map, 'map', [])).toBe(map);
    expect(carried(map, undefined, [{ document: 'story', views: [view('story', 'doc', 'map>requests')] }])).toBe(map);
  }
});

