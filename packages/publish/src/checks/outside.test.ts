import { expect, test } from 'bun:test';
import { outsideCheck, servedAt } from './outside.ts';
import { ctx, docPage, file, site } from './fixture.ts';

test('the outside check finds a link to a missing page, a page that names the hub, and a picture from another site', async () => {
  // a page is served at its folder or without its extension
  {
    expect(servedAt('index.html')).toBe('/');
    expect(servedAt('shop/index.html')).toBe('/shop/');
    expect(servedAt('shop/guide.html')).toBe('/shop/guide');
    expect(servedAt('_v/abc/site.js')).toBe('/_v/abc/site.js');
  }
  // a site whose links stay inside, or leave only as a link a reader follows, passes
  {
    expect(await outsideCheck.run(site(), ctx)).toEqual([]);
  }
  // a link to a page the site lacks, inside a document bundle, is found where it is
  {
    const files = [...site(), docPage('shop/plans.html', { views: [{ id: 'read', doc: { html: '<a href="ledger#books">books</a>' } }] })];
    expect(await outsideCheck.run(files, ctx)).toEqual([{ check: 'outside', path: 'shop/plans.html', message: 'links to ledger#books, which the site does not carry' }]);
  }
  // a page that names the hub, or draws a picture from another site, is found
  {
    const files = [...site(), file('shop/away.html', '<a href="https://hub.example.com/w/shop/map">map</a><img src="https://cdn.example.net/x.png">')];
    expect((await outsideCheck.run(files, ctx)).map((f) => f.message)).toEqual([
      'names the hub (https://hub.example.com)',
      'draws https://cdn.example.net/x.png from another site',
    ]);
  }
});

