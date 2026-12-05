import { withDom } from '../testing/dom.ts';
import { describe, expect, test } from 'bun:test';
import { fireEvent } from '@testing-library/react';
import type { ViewOf } from '../../../hub/src/web/views.ts';
import { libraryQuery, type LibraryDoc, type LibrarySpace } from '../../../hub/src/web/library-model.ts';
import { drawIn } from '../testing/frame.tsx';
import { ActsContext, type Acts } from '../lib/acts.tsx';
import { LibraryView } from './library.tsx';

withDom();

const space = (slug: string, o: Partial<LibrarySpace> = {}): LibrarySpace => ({ slug, name: slug, path: [], author: true, mine: false, own: false, restricted: false, ...o });
const doc = (slug: string, o: Partial<LibraryDoc> = {}): LibraryDoc => ({ id: slug, slug, name: slug, form: 'diagram', space: 'me', folderId: null, starred: false, updatedAt: new Date().toISOString(), held: '', thumb: false, rendered: true, drift: 0, sources: [], deletable: true, ...o });

const view = (q: Record<string, string> = {}, o: Partial<ViewOf<'library'>> = {}): ViewOf<'library'> => ({
  kind: 'library',
  query: libraryQuery(q),
  spaces: [space('me', { name: 'Your space', mine: true, own: true }), space('harbor', { name: 'Harbor', author: false, path: ['Acme', 'Platform'] })],
  documents: [doc('map', { name: 'Harbor map', thumb: true, held: '3 views', who: 'Ada Lovelace', starred: true }), doc('talk', { name: 'Talk', form: 'deck', held: '1 slide', rendered: false }), doc('dock', { name: 'Dock', space: 'harbor', deletable: false, sources: ['git', 'azure'] })],
  starredSpaces: ['harbor'],
  bundles: [{ slug: 'onboarding', name: 'Onboarding', line: 'Start here', standing: 'reader', public: true }],
  ...o,
});

describe('the Library page', () => {
  test('groups the documents by space, your own first, as cards with their state', () => {
    const screen = drawIn(<LibraryView view={view()} />);
    const { container } = screen;
    expect([...container.querySelectorAll('.lgroup')].map((g) => g.getAttribute('aria-label'))).toEqual(['Your space', 'Harbor']);
    expect(container.querySelector('img')?.getAttribute('src')).toBe('/w/me/map/thumb.svg');
    expect(screen.getByText('Rendering')).toBeTruthy();
    expect(screen.getByText('Live from git +1')).toBeTruthy();
    expect(screen.getByText('Acme')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'All 3' })).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Deck 1' }).getAttribute('href')).toBe('/library?kind=deck');
    // Starred and the bundles sit above an unfiltered Library.
    expect(container.querySelector('.lstar-row a[href="/w/harbor"]')).toBeTruthy();
    expect(screen.getByText('You may read it, public: Start here')).toBeTruthy();
    // The reader's own space takes a new document; a space they only read does not.
    expect(container.querySelectorAll('.lc-new')).toHaveLength(1);
  });

  test('lists rows, and a filtered page drops the strips', () => {
    const { container } = drawIn(<LibraryView view={view({ layout: 'list', kind: 'diagram' })} />);
    expect(container.querySelectorAll('li.lr')).toHaveLength(2);
    expect(container.querySelector('.lstar')).toBeNull();
    expect(container.querySelector('.lc-new')).toBeNull();
  });

  test('says why nothing shows', () => {
    expect(drawIn(<LibraryView view={view({ show: 'starred', space: 'harbor' })} />).getByText('No starred documents here.')).toBeTruthy();
    expect(drawIn(<LibraryView view={view({ owner: 'nobody' })} />).getByText('Nothing matches these filters.')).toBeTruthy();
    expect(drawIn(<LibraryView view={view({}, { documents: [] })} />).getByText('No documents yet.')).toBeTruthy();
  });

  test('narrowed to a space it is that space\'s Docs, with its folders, export, and import', () => {
    const screen = drawIn(<LibraryView view={view({ space: 'me', folder: 'f1' }, { folders: [{ id: 'f1', name: 'Networks', count: 0, tree: ['f1'] }] })} />);
    expect(screen.getByRole('heading', { name: 'Docs' })).toBeTruthy();
    expect(screen.getByRole('link', { name: /Download all/ }).getAttribute('href')).toBe('/api/v1/workspaces/me/export');
    expect(screen.getByRole('link', { name: /Import/ }).getAttribute('href')).toBe('/import/me');
    expect(screen.getByRole('link', { name: /Networks/ }).getAttribute('aria-current')).toBe('page');
    expect(screen.getByText('New folder')).toBeTruthy();
    expect(screen.getByRole('button', { name: /Remove folder/ })).toBeTruthy();
    expect(screen.getByText('Nothing matches these filters.')).toBeTruthy();
  });

  test('a new document opens create in the space', () => {
    const asked: string[] = [];
    const acts: Acts = { act: (a) => asked.push(a), say: () => undefined, refresh: async () => undefined };
    const screen = drawIn(
      <ActsContext.Provider value={acts}>
        <LibraryView view={view()} />
      </ActsContext.Provider>,
    );
    fireEvent.click(screen.getAllByRole('button', { name: /New document/ })[0]!);
    expect(asked).toEqual(['create:diagram:me']);
  });

  test('a card\'s menu moves to a folder and asks once more before a delete', () => {
    const screen = drawIn(<LibraryView view={view({ space: 'me' }, { folders: [{ id: 'f1', name: 'Networks', count: 0, tree: ['f1'] }] })} />);
    fireEvent.click(screen.getByLabelText('More for Harbor map'));
    expect(screen.getByRole('menuitem', { name: 'Networks' })).toBeTruthy();
    fireEvent.click(screen.getByRole('menuitem', { name: /Delete diagram/ }));
    expect(screen.getByText(/You cannot undo this/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Keep it' }));
    expect(screen.queryByText(/You cannot undo this/)).toBeNull();
  });
});
