import { describe, expect, test } from 'bun:test';
import type { SiteIndex } from '@vantage/render';
import { buildSite, SITE_HEADERS, type SiteInput } from './site.ts';

const INPUT: SiteInput = {
  name: 'Acme Docs',
  description: 'How Acme runs.',
  url: 'https://docs.example.com/',
  workspaces: [
    { slug: 'shop', name: 'Shop' },
    { slug: 'empty', name: 'Empty' },
  ],
  documents: [
    { workspace: 'shop', slug: 'guide', title: 'Guide', folder: ['Sales', 'Returns'], bundle: { title: 'Guide', views: [{ id: 'read', title: 'Read me', doc: { html: '<h1>Read</h1><p>Thirty days.</p>' } }, { id: 'part', title: 'Part', hidden: true }] } },
    { workspace: 'shop', slug: 'map', title: 'Map', description: 'Where </script> things are.', folder: [], bundle: { title: 'Map', views: [{ id: 'context', title: 'Context', boxes: [{ name: 'Shoppers' }, { name: 'Till' }] }] } },
    { workspace: 'gone', slug: 'stray', title: 'Stray', folder: [], bundle: { title: 'Stray', views: [] } },
  ],
  viewer: 'console.log("site")',
  engine: 'console.log("engine")',
};

const text = (files: ReturnType<typeof buildSite>, path: string): string => {
  const f = files.find((x) => x.path === path);
  if (!f) throw new Error(`no ${path} in ${files.map((x) => x.path).join(', ')}`);
  return new TextDecoder().decode(f.bytes);
};

describe('a bundle as a static site', () => {
  test('has a home, a home for each workspace with documents, a page for each document, an index, a sitemap, and a not-found page', () => {
    const files = buildSite(INPUT);
    const paths = files.map((f) => f.path).filter((p) => !p.startsWith('_v/'));
    expect(paths.sort()).toEqual(['404.html', '_headers', 'index.html', 'robots.txt', 'search.json', 'shop/guide.html', 'shop/index.html', 'shop/map.html', 'sitemap.xml']);
    expect(text(files, 'index.html')).toContain('<a href="shop/">Shop</a><span class="s-meta">2 documents</span>');
    expect(text(files, 'index.html')).not.toContain('Empty');
    expect(text(files, 'shop/index.html')).toContain('<summary>Sales</summary>');
    expect(text(files, 'shop/index.html')).toContain('<a href="guide">Guide</a>');
    expect(text(files, 'sitemap.xml')).toContain('<loc>https://docs.example.com/shop/map</loc>');
    expect(text(files, 'sitemap.xml')).toContain('<loc>https://docs.example.com/</loc>');
    expect(text(files, '_headers')).toBe(SITE_HEADERS);
  });

  test('a document page carries its bundle read only, and its viewer under a path its own hash names', () => {
    const files = buildSite(INPUT);
    const page = text(files, 'shop/map.html');
    const js = files.find((f) => f.path.endsWith('/site.js'))!.path;
    expect(js).toMatch(/^_v\/[0-9a-f]{16}\/site\.js$/);
    expect(files.some((f) => f.path === js.replace('site.js', 'engine.js'))).toBe(true);
    expect(page).toContain(`<script src="../${js}"></script>`);
    expect(page).not.toContain('</script> things');
    const bundle = JSON.parse(/window\.__VANTAGE__=(.*?);<\/script>/.exec(page)![1]!) as { site: unknown; hub?: unknown };
    expect(bundle.site).toEqual({ name: 'Acme Docs', home: '../', search: '../search.json', workspace: { name: 'Shop', url: './' } });
    expect(bundle.hub).toBeUndefined();
    const other = buildSite({ ...INPUT, viewer: 'console.log("site 2")' });
    expect(other.find((f) => f.path.endsWith('/site.js'))!.path).not.toBe(js);
  });

  test('the search index holds each view a reader picks, with its words', () => {
    const index = JSON.parse(text(buildSite(INPUT), 'search.json')) as SiteIndex;
    expect(index.entries).toEqual([
      { title: 'Read me', under: 'Shop / Guide', href: 'shop/guide#read', text: 'Read Thirty days.' },
      { title: 'Context', under: 'Shop / Map', href: 'shop/map#context', text: 'Shoppers Till' },
    ]);
  });

  test('sends nothing without telemetry, and a page view and the viewer reports with it', () => {
    expect(text(buildSite(INPUT), 'shop/map.html')).not.toContain('sendBeacon');
    const page = text(buildSite({ ...INPUT, telemetry: { service: 'app-insights', connection: 'InstrumentationKey=abc;IngestionEndpoint=https://in.example/' } }), 'shop/map.html');
    expect(page).toContain('sendBeacon');
    expect(page).toContain('"InstrumentationKey=abc;IngestionEndpoint=https://in.example/"');
    expect(page.indexOf('sendBeacon')).toBeLessThan(page.indexOf('site.js'));
  });

  test('a workspace with the empty path is the front page, and another sits under the path it is given', () => {
    const files = buildSite({ ...INPUT, workspaces: [{ slug: 'shop', name: 'Shop', path: '' }, { slug: 'stock-docs', name: 'Stock', path: 'stock' }], documents: [...INPUT.documents, { workspace: 'stock-docs', slug: 'shelf', title: 'Shelf', folder: [], bundle: { title: 'Shelf', views: [{ id: 'v', title: 'V', doc: { html: '<p>Back to <a href="/w/shop/map#context">the map</a>.</p>' } }] } }] });
    const paths = files.map((f) => f.path).filter((p) => !p.startsWith('_v/'));
    expect(paths.sort()).toEqual(['404.html', '_headers', 'guide.html', 'index.html', 'map.html', 'robots.txt', 'search.json', 'sitemap.xml', 'stock/index.html', 'stock/shelf.html']);
    const home = text(files, 'index.html');
    expect(home).toContain('<a href="guide">Guide</a>');
    expect(home).toContain('<a href="stock/">Stock</a>');
    expect(text(files, 'map.html')).toContain('<script src="_v/');
    expect(text(files, 'stock/shelf.html')).toContain('href=\\"../map#context\\"');
    expect(text(files, 'sitemap.xml')).toContain('<loc>https://docs.example.com/stock/shelf</loc>');
    expect(text(files, 'sitemap.xml')).toContain('<loc>https://docs.example.com/map</loc>');
    expect(text(files, 'search.json')).toContain('"href":"stock/shelf#v"');
  });

  test('a link to a hub address the site carries opens its page there; any other reads as text', () => {
    const html = '<p><a href="/w/shop">Shop</a>, <a href="/w/shop/map">map</a>, <a href="/w/shop/ledger">ledger</a>, <a href="/w/hr/pay">pay</a>, <a href="/w/shop/work/SHOP-12">SHOP-12</a>.</p>';
    const files = buildSite({ ...INPUT, documents: [{ ...INPUT.documents[0]!, bundle: { title: 'Guide', views: [{ id: 'read', title: 'Read', doc: { html } }] } }, INPUT.documents[1]!] });
    const page = text(files, 'shop/guide.html');
    expect(page).toContain('<a href=\\"../shop/\\">Shop</a>, <a href=\\"../shop/map\\">map</a>, ledger, pay, SHOP-12.');
  });

  test('a document on the front page may not take a name the site uses', () => {
    expect(() => buildSite({ ...INPUT, workspaces: [{ slug: 'shop', name: 'Shop', path: '' }], documents: [{ ...INPUT.documents[1]!, slug: 'search' }] })).toThrow('give it another slug');
  });
});

