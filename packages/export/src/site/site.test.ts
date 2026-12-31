import { expect, test } from 'bun:test';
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
    { workspace: 'shop', slug: 'guide', title: 'Guide', folder: ['Sales', 'Returns'], bundle: { title: 'Guide', views: [{ id: 'read', title: 'Read me', doc: { html: '<h1>Read</h1><p>Thirty days.</p>' } }, { id: 'part', title: 'Part', hidden: true }], words: {} } },
    { workspace: 'shop', slug: 'map', title: 'Map', description: 'Where </script> things are.', folder: [], bundle: { title: 'Map', views: [{ id: 'context', title: 'Context', boxes: [{ name: 'Shoppers' }, { name: 'Till' }] }], words: { context: { picture: { id: 'context', title: 'Context', nodes: [{ id: 'till', name: 'Till', description: 'Reads [the guide](/w/shop/guide#read/prices) and [pay](/w/hr/pay).' }] } } } } },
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

test('a static site has a page for every document under its workspace path, and no document takes a name the site uses', () => {
  // has a home, a home for each workspace with documents, a page for each document, an index, a sitemap, and a not-found page
  {
    const files = buildSite(INPUT);
    const paths = files.map((f) => f.path).filter((p) => !p.startsWith('_v/'));
    expect(paths.sort()).toEqual(['404.html', '_headers', 'index.html', 'llms.txt', 'robots.txt', 'search.json', 'shop/guide.html', 'shop/guide.md', 'shop/index.html', 'shop/map.html', 'shop/map.md', 'sitemap.xml']);
    expect(text(files, 'index.html')).toContain('<a href="shop/">Shop</a><span class="s-meta">2 documents</span>');
    expect(text(files, 'index.html')).not.toContain('Empty');
    expect(text(files, 'shop/index.html')).toContain('<summary>Sales</summary>');
    expect(text(files, 'shop/index.html')).toContain('<a href="guide">Guide</a>');
    expect(text(files, 'sitemap.xml')).toContain('<loc>https://docs.example.com/shop/map</loc>');
    expect(text(files, 'sitemap.xml')).toContain('<loc>https://docs.example.com/</loc>');
    expect(text(files, '_headers')).toBe(SITE_HEADERS);
  }
  // a workspace with the empty path is the front page, and another sits under the path it is given
  {
    const files = buildSite({ ...INPUT, workspaces: [{ slug: 'shop', name: 'Shop', path: '' }, { slug: 'stock-docs', name: 'Stock', path: 'stock' }], documents: [...INPUT.documents, { workspace: 'stock-docs', slug: 'shelf', title: 'Shelf', folder: [], bundle: { title: 'Shelf', views: [{ id: 'v', title: 'V', doc: { html: '<p>Back to <a href="/w/shop/map#context">the map</a>.</p>' } }] } }] });
    const paths = files.map((f) => f.path).filter((p) => !p.startsWith('_v/'));
    expect(paths.sort()).toEqual(['404.html', '_headers', 'guide.html', 'guide.md', 'index.html', 'llms.txt', 'map.html', 'map.md', 'robots.txt', 'search.json', 'sitemap.xml', 'stock/index.html', 'stock/shelf.html']);
    const home = text(files, 'index.html');
    expect(home).toContain('<a href="guide">Guide</a>');
    expect(home).toContain('<a href="stock/">Stock</a>');
    expect(text(files, 'map.html')).toContain('<script src="_v/');
    expect(text(files, 'stock/shelf.html')).toContain('href=\\"../map#context\\"');
    expect(text(files, 'sitemap.xml')).toContain('<loc>https://docs.example.com/stock/shelf</loc>');
    expect(text(files, 'sitemap.xml')).toContain('<loc>https://docs.example.com/map</loc>');
    expect(text(files, 'search.json')).toContain('"href":"stock/shelf#v"');
  }
  // a document on the front page may not take a name the site uses
  {
    expect(() => buildSite({ ...INPUT, workspaces: [{ slug: 'shop', name: 'Shop', path: '' }], documents: [{ ...INPUT.documents[1]!, slug: 'search' }] })).toThrow('give it another slug');
  }
});

test('a static site page carries its bundle read only, sends nothing without telemetry, and links only hub addresses it carries', () => {
  // a document page carries its bundle read only, and its viewer under a path its own hash names
  {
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
  }
  // sends nothing without telemetry, and a page view and the viewer reports with it
  {
    expect(text(buildSite(INPUT), 'shop/map.html')).not.toContain('sendBeacon');
    const page = text(buildSite({ ...INPUT, telemetry: { service: 'app-insights', connection: 'InstrumentationKey=abc;IngestionEndpoint=https://in.example/' } }), 'shop/map.html');
    expect(page).toContain('sendBeacon');
    expect(page).toContain('"InstrumentationKey=abc;IngestionEndpoint=https://in.example/"');
    expect(page.indexOf('sendBeacon')).toBeLessThan(page.indexOf('site.js'));
  }
  // a link to a hub address the site carries opens its page there; any other reads as text
  {
    const html = '<p><a href="/w/shop">Shop</a>, <a href="/w/shop/map">map</a>, <a href="/w/shop/ledger">ledger</a>, <a href="/w/hr/pay">pay</a>, <a href="/w/shop/work/SHOP-12">SHOP-12</a>.</p>';
    const files = buildSite({ ...INPUT, documents: [{ ...INPUT.documents[0]!, bundle: { title: 'Guide', views: [{ id: 'read', title: 'Read', doc: { html } }] } }, INPUT.documents[1]!] });
    const page = text(files, 'shop/guide.html');
    expect(page).toContain('<a href=\\"../shop/\\">Shop</a>, <a href=\\"../shop/map\\">map</a>, ledger, pay, SHOP-12.');
  }
});


test('the text of a page says what the page shows, and its links open texts the site carries or read as words', () => {
  const html = [
    '<h1>Read</h1>',
    '<p>See <a href="/w/shop/map#context/till">the till</a>, <a href="/w/shop">the shop</a>, <a href="/w/shop/ledger">the ledger</a>, <a href="#read/prices">prices</a>, and <a href="https://example.org/a_(b)">more</a>. Use <code>a|b</code> &amp; 2 * 3.</p>',
    '<h2 data-anchor="prices">What it costs</h2>',
    '<ul><li><p>One</p><ol><li>Deep</li></ol></li></ul>',
    '<table><thead><tr><th>Step</th><th style="text-align:right">Cost</th></tr></thead><tbody><tr><td><code>a|b</code></td><td>4</td></tr></tbody></table>',
    '<pre><code class="language-sh">echo "&lt;hi&gt;"\n</code></pre>',
  ].join('');
  const deck = { slides: [{ id: 'week', title: 'The week', paragraphs: [], bullets: [{ level: 0, text: 'Up' }, { level: 1, text: 'By ten' }], columns: [], stats: [], chart: { kind: 'bar', labels: ['Mon'], series: [{ name: 'Orders', values: [4] }] }, figure: { kind: 'view', ref: 'map>context' }, notes: 'Ask [the till](/w/shop/map).' }] };
  const files = buildSite({
    ...INPUT,
    documents: [
      { ...INPUT.documents[0]!, bundle: { title: 'Guide', views: [{ id: 'read', title: 'Read', question: 'What does it cost?', doc: { html } }], words: {} } },
      INPUT.documents[1]!,
      { workspace: 'shop', slug: 'review', title: 'Review', folder: [], bundle: { title: 'Review', views: [{ id: 'deck', title: 'Review', kind: 'deck' }], words: { deck } as never } },
      // Drawn before sites carried text: it keeps its page alone.
      { workspace: 'shop', slug: 'old', title: 'Old', folder: [], bundle: { title: 'Old', views: [{ id: 'v', title: 'V', doc: { html: '<p>Old.</p>' } }] } },
    ],
  });
  expect(text(files, 'shop/guide.md')).toBe(
    [
      '# Read',
      'What does it cost?',
      'See [the till](map.md), [the shop](../llms.txt), the ledger, [prices](#prices), and [more](https://example.org/a_%28b%29). Use `a|b` & 2 \\* 3.',
      '## What it costs {#prices}',
      '- One\n\n  1. Deep',
      '| Step | Cost |\n| --- | ---: |\n| `a\\|b` | 4 |',
      '```sh\necho "<hi>"\n```\n',
    ].join('\n\n'),
  );
  const map = text(files, 'shop/map.md');
  expect(map).toContain('# Context\n\n```yaml picture\nnodes:\n  - id: till\n');
  expect(map).toContain('Reads [the guide](guide.md#prices) and pay.');
  expect(text(files, 'shop/review.md')).toBe('# Review\n\n## The week {#week}\n\n- Up\n   - By ten\n\n|  | Orders |\n| --- | --- |\n| Mon | 4 |\n\nPicture: [a view](map.md)\n\nNotes: Ask [the till](map.md).\n');
  expect(text(files, 'llms.txt')).toBe(
    [
      '# Acme Docs',
      '> How Acme runs.',
      '## Shop',
      ['- [Map](https://docs.example.com/shop/map.md) (view): Where </script> things are.', '- [Review](https://docs.example.com/shop/review.md) (deck): 1 slide: The week', '- [Guide](https://docs.example.com/shop/guide.md) (page): What does it cost?'].join('\n'),
    ].join('\n\n') + '\n',
  );
  expect(text(files, 'shop/guide.html')).toContain('<link rel="alternate" type="text/markdown" href="guide.md">');
  expect(text(files, 'shop/map.html')).not.toContain('"words"');
  expect(text(files, 'shop/old.html')).not.toContain('text/markdown');
  expect(files.some((f) => f.path === 'shop/old.md')).toBe(false);
});
