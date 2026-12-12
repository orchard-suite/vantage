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
  records: [{ ref: 'HAR-0001', title: 'Use one queue', space: 'harbor', registry: 'decisions', on: '2026-11-02', href: '/w/harbor/decisions/HAR-0001' }],
  todayStart: new Date(Date.now() - 3_600_000).toISOString(),
  ...o,
});

describe('the Library page', () => {
  test('lists shared work changed today, then records decided lately, with your own pages apart', () => {
    const screen = drawIn(<LibraryView view={view()} />);
    const { container } = screen;
    expect([...container.querySelectorAll('.lgrp-h')].map((h) => h.firstChild?.textContent?.trim())).toEqual(['Today', 'Decided lately', 'Your own']);
    expect(container.querySelector('#lg-today')?.closest('section')?.querySelector('.lr-name')?.textContent).toBe('Dock');
    expect(screen.getByRole('link', { name: /Use one queue/ }).getAttribute('href')).toBe('/w/harbor/decisions/HAR-0001');
    expect(screen.getByText('Rendering')).toBeTruthy();
    expect(screen.getByText('Live from git +1')).toBeTruthy();
    expect(screen.getByText('by Ada')).toBeTruthy();
    // The reader's own pages fold into one line, so the shared ones lead.
    expect(container.querySelector('details.lown summary b')?.textContent).toBe('2');
    expect(screen.getByRole('link', { name: 'Open your space' }).getAttribute('href')).toBe('/library?space=me');
    // The filters down the side carry their counts.
    expect(screen.getByRole('link', { name: 'Everything 4' })).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Decks 1' }).getAttribute('href')).toBe('/library?kind=deck');
    expect(screen.getByRole('link', { name: 'Records 1' }).getAttribute('href')).toBe('/library?kind=record');
    // The spaces are data, so they are a picker, never a column of links.
    expect(screen.getByRole('button', { name: 'Space Every space' })).toBeTruthy();
    expect(screen.getByRole('menuitemradio', { name: 'Harbor 2', hidden: true }).getAttribute('href')).toBe('/library?space=harbor');
    // Starred and the bundles sit above an unfiltered Library.
    expect(container.querySelector('.lstar-row a[href="/w/harbor"]')).toBeTruthy();
    expect(screen.getByText('You may read it, public: Start here')).toBeTruthy();
  });

  test('a kind keeps its own, and a filtered page drops the strips', () => {
    const { container } = drawIn(<LibraryView view={view({ kind: 'diagram' })} />);
    expect([...container.querySelectorAll('.lr-name')].map((n) => n.textContent)).toEqual(['Dock', 'Harbor map']);
    expect(container.querySelector('.lstar')).toBeNull();
    const recs = drawIn(<LibraryView view={view({ kind: 'record' })} />).container;
    expect([...recs.querySelectorAll('.lr-name')].map((n) => n.textContent)).toEqual(['Use one queue']);
  });

  test('says why nothing shows', () => {
    expect(drawIn(<LibraryView view={view({ show: 'starred', space: 'harbor' })} />).getByText('No starred documents here.')).toBeTruthy();
    expect(drawIn(<LibraryView view={view({ kind: 'style' })} />).getByText('Nothing matches these filters.')).toBeTruthy();
    expect(drawIn(<LibraryView view={view({}, { documents: [], records: [] })} />).getByText('No documents yet.')).toBeTruthy();
  });

  test('narrowed to a space it is that space\'s Docs, with its folders, export, and import', () => {
    const screen = drawIn(<LibraryView view={view({ space: 'me', folder: 'f1' }, { folders: [{ id: 'f1', name: 'Networks', leaf: 'Networks', parent: null, count: 0, tree: ['f1'] }] })} />);
    expect(screen.getByRole('heading', { name: 'Docs' })).toBeTruthy();
    expect(screen.getByRole('link', { name: /Download all/ }).getAttribute('href')).toBe('/api/v1/workspaces/me/export');
    expect(screen.getByRole('link', { name: /Import/ }).getAttribute('href')).toBe('/import/me');
    expect(screen.getByRole('link', { name: /Networks/ }).getAttribute('aria-current')).toBe('page');
    expect(screen.getByText('New folder')).toBeTruthy();
    expect(screen.getByRole('button', { name: /Remove folder/ })).toBeTruthy();
    expect(screen.getByText('Nothing matches these filters.')).toBeTruthy();
  });

  test('an open nested folder renames by its own name, moves into another or the top, and makes a folder inside', () => {
    const folders = [
      { id: 'f1', name: 'Networks', leaf: 'Networks', parent: null, count: 0, tree: ['f1', 'f2'] },
      { id: 'f2', name: 'Networks / Edge', leaf: 'Edge', parent: 'f1', count: 0, tree: ['f2'] },
      { id: 'f3', name: 'Archive', leaf: 'Archive', parent: null, count: 0, tree: ['f3'] },
    ];
    const screen = drawIn(<LibraryView view={view({ space: 'me', folder: 'f2' }, { folders })} />);
    expect((screen.getByRole('textbox', { name: 'Rename the folder' }) as HTMLInputElement).value).toBe('Edge');
    const places = [...screen.getByRole('combobox', { name: 'Move the folder into' }).querySelectorAll('option:not([disabled])')].map((o) => o.textContent);
    expect(places).toEqual(['The top', 'Archive']);
    expect(screen.getByRole('textbox', { name: 'New folder in Edge' })).toBeTruthy();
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

  test('a row\'s menu moves to a folder and asks once more before a delete', () => {
    const screen = drawIn(<LibraryView view={view({ space: 'me' }, { folders: [{ id: 'f1', name: 'Networks', leaf: 'Networks', parent: null, count: 0, tree: ['f1'] }] })} />);
    fireEvent.click(screen.getByLabelText('More for Harbor map'));
    expect(screen.getByRole('menuitem', { name: 'Networks' })).toBeTruthy();
    fireEvent.click(screen.getByRole('menuitem', { name: /Delete diagram/ }));
    expect(screen.getByText(/You cannot undo this/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Keep it' }));
    expect(screen.queryByText(/You cannot undo this/)).toBeNull();
  });
});
