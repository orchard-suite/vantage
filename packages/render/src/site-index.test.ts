import { describe, expect, test } from 'bun:test';
import { matchSite, plainText, type SiteIndex } from './site-index.ts';

const INDEX: SiteIndex = {
  entries: [
    { title: 'Returns', under: 'Shop / Guide', href: 'shop/guide#returns', text: 'Thirty days to bring it back.' },
    { title: 'Context', under: 'Shop / Guide', href: 'shop/guide#context', text: 'Shoppers Returns desk' },
    { title: 'Ledger', under: 'Shop / Books', href: 'shop/books#ledger', text: 'Every sale.' },
  ],
};

describe('a site is searched in the browser', () => {
  test('every word must match, and a title match comes first', () => {
    expect(matchSite(INDEX, 'returns').map((e) => e.href)).toEqual(['shop/guide#returns', 'shop/guide#context']);
    expect(matchSite(INDEX, 'thirty days').map((e) => e.href)).toEqual(['shop/guide#returns']);
    expect(matchSite(INDEX, 'books sale').map((e) => e.href)).toEqual(['shop/books#ledger']);
    expect(matchSite(INDEX, 'nothing here')).toEqual([]);
    expect(matchSite(INDEX, '   ')).toEqual([]);
  });

  test('a page reads as plain words', () => {
    expect(plainText('<h1>Guide</h1><p>Fish &amp; chips</p><script>x()</script>')).toBe('Guide Fish & chips');
  });
});
