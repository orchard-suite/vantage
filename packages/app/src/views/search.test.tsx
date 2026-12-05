import { withDom } from '../testing/dom.ts';
import { describe, expect, test } from 'bun:test';
import type { ViewOf } from '../../../hub/src/web/views.ts';
import { drawIn } from '../testing/frame.tsx';
import { SearchView } from './search.tsx';

withDom();

const view = (o: Partial<ViewOf<'search'>> = {}): ViewOf<'search'> => ({
  kind: 'search',
  q: 'harbor',
  spaces: [
    { slug: 'harbor', name: 'Harbor' },
    { slug: 'me', name: 'Your space' },
  ],
  rows: [
    { kind: 'docs', title: 'Harbor map', href: '/w/harbor/map', where: 'Harbor', space: 'harbor', mark: { icon: 'diagram' } },
    { kind: 'items', key: 'HBR-4', title: 'Light the lamps', href: '/w/harbor/work/HBR-4', where: 'Harbor', space: 'harbor', mark: { ring: 'in-progress' } },
    { kind: 'docs', title: 'Notes', href: '/w/me/notes', where: 'Your space', space: 'me', mark: { icon: 'page' }, headline: 'The harbor keeps its <b>lamps</b> lit' },
  ],
  ...o,
});

describe('the search page', () => {
  test('lists every hit with its kind, and counts each kind', () => {
    const screen = drawIn(<SearchView view={view()} />);
    expect(screen.getByText('3 results')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Harbor map' }).getAttribute('href')).toBe('/w/harbor/map');
    expect(screen.getByRole('link', { name: 'Docs 2' }).getAttribute('href')).toBe('/search?q=harbor&kind=docs');
    expect(screen.getByRole('link', { name: 'Items 1' })).toBeTruthy();
    expect(screen.queryByRole('link', { name: /^Records/ })).toBeNull();
  });

  test('shows the passage that matched, its marks as marks and the rest as words', () => {
    const { container } = drawIn(<SearchView view={view({ rows: [{ kind: 'docs', title: 'D', href: '/w/w/d', mark: { icon: 'diagram' }, headline: '<script>alert(1)</script> <b>vault</b>' }], q: 'vault' })} />);
    expect(container.querySelector('script')).toBeNull();
    expect(container.querySelector('.sr-snip mark')?.textContent).toBe('vault');
    expect(container.querySelector('.sr-snip')?.textContent).toContain('<script>alert(1)</script>');
  });

  test('narrows to one kind and one space by address', () => {
    const screen = drawIn(<SearchView view={view({ only: 'docs', space: 'me' })} />);
    const { container } = screen;
    expect(container.querySelectorAll('li.sr')).toHaveLength(1);
    expect(screen.getByRole('link', { name: 'Notes' })).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Docs 1' }).getAttribute('aria-current')).toBe('page');
  });

  test('says when nothing matches, and offers everything when narrowed', () => {
    const screen = drawIn(<SearchView view={view({ rows: [], spaces: [], only: 'records' })} />);
    expect(screen.getByText(/Nothing you can open matches/)).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Search everything' }).getAttribute('href')).toBe('/search?q=harbor');
  });

  test('asks for words before any search', () => {
    const screen = drawIn(<SearchView view={view({ q: '', rows: [], spaces: [] })} />);
    expect(screen.getByText(/Type what you are looking for/)).toBeTruthy();
  });
});
