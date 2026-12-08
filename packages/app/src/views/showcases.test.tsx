import { withDom } from '../testing/dom.ts';
import { describe, expect, test } from 'bun:test';
import { drawIn } from '../testing/frame.tsx';
import { ShowcasesView } from './showcases.tsx';

withDom();

const row = { key: 'SHOPR-7', title: 'Prices answer fast', day: 'Nov 3', date: '2026-11-03', release: 'shop v1.2.0', sentence: 'Prices now answer from a cache.', due: false, href: '/api/v1/items/SHOPR-7/files/f1/view', item: '/w/shop/work/SHOPR-7' };

describe('the Showcases list', () => {
  test('draws each showcase with its day, release, and first sentence; the row opens the page and the key opens the item', () => {
    const c = drawIn(<ShowcasesView view={{ kind: 'showcases', space: { slug: 'shop', name: 'Shop' }, total: 2, rows: [row, { ...row, key: 'SHOPR-4', title: 'Orders print labels', due: true }], older: '/w/shop/showcases?from=50' }} />).container;
    const first = c.querySelector('.sc-row')!;
    expect([first.querySelector('.sc-open b')?.textContent, first.querySelector('.sc-line')?.textContent, first.querySelector('time')?.textContent, first.querySelector('.sc-rel')?.textContent]).toEqual(['Prices answer fast', 'Prices now answer from a cache.', 'Nov 3', 'shop v1.2.0']);
    const open = first.querySelector('.sc-open')!;
    expect([open.getAttribute('href'), open.getAttribute('target')]).toEqual(['/api/v1/items/SHOPR-7/files/f1/view', '_blank']);
    expect(first.querySelector('a.key')?.getAttribute('href')).toBe('/w/shop/work/SHOPR-7');
    expect([...c.querySelectorAll('.sc-row .pill')].map((e) => e.textContent)).toEqual(['New edition due']);
    expect([...c.querySelectorAll('.sc-more a')].map((a) => [a.textContent, a.getAttribute('href')])).toEqual([['Older', '/w/shop/showcases?from=50'], ['Showcases in every space', '/showcases']]);
  });

  test('says so when there is none', () => {
    const c = drawIn(<ShowcasesView view={{ kind: 'showcases', total: 0, rows: [] }} />).container;
    expect(c.querySelector('.none-here')?.textContent).toStartWith('No showcase yet.');
    expect(c.querySelector('.psub')?.textContent).toContain('in every space you can open');
  });
});
