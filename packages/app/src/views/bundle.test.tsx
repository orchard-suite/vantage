import { withDom } from '../testing/dom.ts';
import { describe, expect, test } from 'bun:test';
import type { ViewOf } from '../../../hub/src/web/views.ts';
import { drawIn } from '../testing/frame.tsx';
import { BundleView } from './bundle.tsx';

withDom();

const view = (o: Partial<ViewOf<'bundle'>> = {}): ViewOf<'bundle'> => ({
  kind: 'bundle',
  slug: 'guides',
  name: 'Guides',
  description: 'How the shop sells.',
  summary: '',
  standing: 'reader',
  following: false,
  stewards: ['user@example.com'],
  audience: ['Everyone in the organization'],
  documents: [{ address: 'shop/guide', name: 'Guide Book', href: '/w/shop/guide' }],
  others: [],
  editions: [{ edition: 2, note: 'Spring', day: 'Nov 3' }],
  asked: [],
  sites: [],
  holds: [],
  ...o,
});

describe('a bundle page', () => {
  test('a reader sees what it holds and may join, follow, or download it', () => {
    const screen = drawIn(<BundleView view={view()} />);
    expect(screen.getByRole('link', { name: /Guide Book/ }).getAttribute('href')).toBe('/w/shop/guide');
    expect(screen.getByRole('button', { name: 'Join' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Follow changes' })).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Edition 2' }).getAttribute('href')).toBe('/api/v1/bundles/guides/archive?edition=2');
  });

  test('one outside it may only ask, and never sees what it holds', () => {
    const screen = drawIn(<BundleView view={view({ standing: 'outside', documents: [], editions: [] })} />);
    expect(screen.getByRole('button', { name: 'Ask to read it' })).toBeTruthy();
    expect(screen.getByText(/Ask its stewards to read it/)).toBeTruthy();
    expect(screen.queryByRole('link', { name: /Download/ })).toBeNull();
  });

  test('a steward sees its site, what is held off, and the sends to go back to', () => {
    const sites = [{ id: 's1', url: 'https://shop.example.com', name: 'Shop', dark: false, sends: [{ id: 'm2', day: 'Nov 4', act: 'send', documents: 3, back: false }, { id: 'm1', day: 'Nov 3', act: 'send', documents: 2, back: true }] }];
    const screen = drawIn(<BundleView view={view({ standing: 'steward', following: true, sites, holds: ['shop/map'] })} />);
    expect(screen.getByText('Public site')).toBeTruthy();
    expect(screen.getByText('Live')).toBeTruthy();
    expect(screen.getAllByRole('button', { name: 'Go back to this' })).toHaveLength(1);
    expect(screen.getByRole('button', { name: 'Release' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Take it down' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Stop following' })).toBeTruthy();
  });
});
