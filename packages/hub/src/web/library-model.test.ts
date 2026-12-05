import { describe, expect, test } from 'bun:test';
import { groups, libraryQuery, libraryTitle, narrowed, type LibraryDoc, type LibraryModel, type LibrarySpace } from './library-model.ts';

const space = (slug: string, o: Partial<LibrarySpace> = {}): LibrarySpace => ({ slug, name: slug, path: [], author: true, mine: false, own: false, restricted: false, ...o });
const doc = (slug: string, o: Partial<LibraryDoc> = {}): LibraryDoc => ({ id: slug, slug, name: slug, form: 'diagram', space: 'me', folderId: null, starred: false, updatedAt: '2026-11-01T00:00:00Z', held: '', thumb: false, rendered: true, drift: 0, sources: [], deletable: true, ...o });

const base: Omit<LibraryModel, 'query'> = {
  spaces: [space('me', { name: 'Your space', mine: true, own: true }), space('harbor', { name: 'Harbor', author: false }), space('beacon', { name: 'Beacon' })],
  documents: [doc('zeta', { owner: 'Ada' }), doc('talk', { form: 'deck', starred: true }), doc('map', { space: 'harbor', name: 'Harbor map', owner: 'Sam', folderId: 'f2' }), doc('alpha', { space: 'beacon', folderId: 'f1' })],
  starredSpaces: [],
  folders: [
    { id: 'f1', name: 'Networks', count: 1, tree: ['f1', 'f2'] },
    { id: 'f2', name: 'Networks / Edge', count: 0, tree: ['f2'] },
  ],
  bundles: [],
};
const at = (q: Record<string, string>): LibraryModel => ({ ...base, query: libraryQuery(q) });
const slugs = (m: LibraryModel): string[] => narrowed(m).map((d) => d.slug);

describe('the Library model', () => {
  test('narrows by space, owner, starred, shared with me, and a folder with the folders inside it', () => {
    expect(slugs(at({}))).toEqual(['zeta', 'talk', 'map', 'alpha']);
    expect(slugs(at({ space: 'harbor' }))).toEqual(['map']);
    expect(slugs(at({ owner: 'Ada' }))).toEqual(['zeta']);
    expect(slugs(at({ show: 'starred' }))).toEqual(['talk']);
    expect(slugs(at({ show: 'shared' }))).toEqual(['map', 'alpha']);
    expect(slugs(at({ space: 'beacon', folder: 'f1' }))).toEqual(['alpha']);
    // A folder's tree holds the folders inside it, wherever the document sits.
    expect(slugs(at({ space: 'harbor', folder: 'f1' }))).toEqual(['map']);
  });

  test('groups the kind asked for by space, your own first, then by name', () => {
    const m = at({ sort: 'name' });
    expect(groups(m, narrowed(m)).map((g) => [g.space.name, g.documents.map((d) => d.slug)])).toEqual([
      ['Your space', ['talk', 'zeta']],
      ['Beacon', ['alpha']],
      ['Harbor', ['map']],
    ]);
    const decks = at({ kind: 'deck' });
    expect(groups(decks, narrowed(decks)).map((g) => g.documents.map((d) => d.slug))).toEqual([['talk']]);
  });

  test('titles the page by what it shows', () => {
    expect(libraryTitle(libraryQuery({ show: 'starred' }), undefined)).toBe('Starred');
    expect(libraryTitle(libraryQuery({ show: 'shared' }), undefined)).toBe('Shared with you');
    expect(libraryTitle(libraryQuery({ space: 'harbor' }), space('harbor', { name: 'Harbor' }))).toBe('Harbor documents');
    expect(libraryTitle(libraryQuery({}), undefined)).toBe('Library');
  });
});
