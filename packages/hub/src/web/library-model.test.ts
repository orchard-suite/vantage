import { describe, expect, test } from 'bun:test';
import { keptRecords, libraryQuery, libraryTitle, narrowed, sections, type LibraryDoc, type LibraryModel, type LibrarySpace } from './library-model.ts';

const space = (slug: string, o: Partial<LibrarySpace> = {}): LibrarySpace => ({ slug, name: slug, path: [], author: true, mine: false, own: false, restricted: false, ...o });
const doc = (slug: string, o: Partial<LibraryDoc> = {}): LibraryDoc => ({ id: slug, slug, name: slug, form: 'diagram', space: 'me', folderId: null, starred: false, updatedAt: '2026-11-01T00:00:00Z', held: '', thumb: false, rendered: true, drift: 0, sources: [], deletable: true, mine: false, ...o });

const base: Omit<LibraryModel, 'query' | 'bar' | 'views'> = {
  spaces: [space('me', { name: 'Your space', mine: true, own: true }), space('harbor', { name: 'Harbor', author: false }), space('beacon', { name: 'Beacon' })],
  documents: [doc('zeta', { updatedAt: '2026-11-03T09:00:00Z' }), doc('talk', { form: 'deck', starred: true }), doc('map', { space: 'harbor', name: 'Harbor map', folderId: 'f2', updatedAt: '2026-11-03T08:00:00Z' }), doc('alpha', { space: 'beacon', folderId: 'f1' })],
  starredSpaces: [],
  folders: [
    { id: 'f1', name: 'Networks', leaf: 'Networks', parent: null, count: 1, tree: ['f1', 'f2'], template: null },
    { id: 'f2', name: 'Networks / Edge', leaf: 'Edge', parent: 'f1', count: 0, tree: ['f2'], template: null },
  ],
  bundles: [],
  records: [
    { ref: 'HAR-0001', title: 'Use one queue', space: 'harbor', registry: 'decisions', on: '2026-11-02', href: '/w/harbor/decisions/HAR-0001' },
    { ref: 'BCN-0002', title: 'Keep the lamps on', space: 'beacon', registry: 'decisions', on: '2026-10-30', href: '/w/beacon/decisions/BCN-0002' },
  ],
  todayStart: '2026-11-03T00:00:00Z',
};
const at = (q: Record<string, string>): LibraryModel => ({ ...base, query: libraryQuery(q), bar: { action: '/library', keep: {}, query: '', tokens: [], hint: '', menus: [] }, views: { built: [], saved: [] } });
const slugs = (m: LibraryModel): string[] => narrowed(m).map((d) => d.slug);

describe('the Library model', () => {
  test('narrows by space, starred, shared with me, and a folder with the folders inside it', () => {
    expect(slugs(at({}))).toEqual(['zeta', 'talk', 'map', 'alpha']);
    expect(slugs(at({ space: 'harbor' }))).toEqual(['map']);
    expect(slugs(at({ show: 'starred' }))).toEqual(['talk']);
    expect(slugs(at({ show: 'shared' }))).toEqual(['map', 'alpha']);
    expect(slugs(at({ space: 'beacon', folder: 'f1' }))).toEqual(['alpha']);
    // A folder's tree holds the folders inside it, wherever the document sits.
    expect(slugs(at({ space: 'harbor', folder: 'f1' }))).toEqual(['map']);
  });

  test('reads the bar with the item query words, and says when a clause is not a document field', () => {
    expect(slugs(at({ query: 'is: starred' }))).toEqual(['talk']);
    expect(slugs(at({ query: 'space: harbor' }))).toEqual(['map']);
    expect(at({ query: 'kind: decks' }).query.kind).toBe('deck');
    expect(slugs(at({ query: 'updated: today' }))).toEqual(['zeta', 'map']);
    expect(slugs(at({ query: 'harbor' }))).toEqual(['map']);
    const m = { ...base, documents: [doc('own', { mine: true }), doc('theirs', { space: 'beacon' })] };
    expect(narrowed({ ...at({ query: 'owner: me' }), ...m }).map((d) => d.slug)).toEqual(['own']);
    expect(libraryQuery({ query: 'state: open' }).error).toContain('not something a document has');
  });

  test('groups shared work changed today, then records decided lately, then the rest, with your own pages apart', () => {
    const m = at({});
    const g = sections(m, narrowed(m));
    expect(g.today.map((d) => d.slug)).toEqual(['map']);
    expect(g.records.map((r) => r.ref)).toEqual(['HAR-0001', 'BCN-0002']);
    expect(g.earlier.map((d) => d.slug)).toEqual(['alpha']);
    expect(g.own.map((d) => d.slug)).toEqual(['zeta', 'talk']);
    // Narrowed to one space, its pages are the list; nothing sits apart.
    const harbor = at({ space: 'harbor' });
    expect(sections(harbor, narrowed(harbor))).toEqual({ today: [harbor.documents[2]!], records: [harbor.records[0]!], earlier: [], own: [] });
    // By name there is no Today.
    const byName = at({ sort: 'name' });
    expect(sections(byName, narrowed(byName)).earlier.map((d) => d.slug)).toEqual(['alpha', 'map']);
  });

  test('a kind keeps its own: a form of document drops the records, Records drops the documents', () => {
    const decks = at({ kind: 'deck' });
    const d = sections(decks, narrowed(decks));
    expect([d.today, d.earlier, d.own.map((x) => x.slug), d.records]).toEqual([[], [], ['talk'], []]);
    const recs = at({ kind: 'record' });
    const r = sections(recs, narrowed(recs));
    expect([r.today, r.earlier, r.own, r.records.length]).toEqual([[], [], [], 2]);
    expect(keptRecords(at({ show: 'starred' }))).toEqual([]);
  });

  test('titles the page by what it shows', () => {
    expect(libraryTitle(libraryQuery({ show: 'starred' }), undefined)).toBe('Starred');
    expect(libraryTitle(libraryQuery({ show: 'shared' }), undefined)).toBe('Shared with you');
    expect(libraryTitle(libraryQuery({ space: 'harbor' }), space('harbor', { name: 'Harbor' }))).toBe('Harbor documents');
    expect(libraryTitle(libraryQuery({}), undefined)).toBe('Library');
  });
});
