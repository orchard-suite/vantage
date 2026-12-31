/** A small site to check, for the checks' tests. */
import type { Artifact, Logger, Stamp } from '../target.ts';
import type { CheckContext } from '../check.ts';

const stamp: Stamp = { title: 'Docs', version: 'v1', publishedAt: '2026-01-01T00:00:00Z', liveUrl: 'https://docs.example.com' };
export const quiet: Logger = { debug() {}, info() {}, warn() {}, error() {} };
export const ctx: CheckContext = { site: 'https://docs.example.com', hub: 'https://hub.example.com', log: quiet };

export const file = (filename: string, text: string, contentType = filename.endsWith('.json') ? 'application/json' : filename.endsWith('.js') ? 'text/javascript' : filename.endsWith('.html') ? 'text/html; charset=utf-8' : filename.endsWith('.md') ? 'text/markdown; charset=utf-8' : 'text/plain'): Artifact => ({
  kind: 'site',
  filename,
  contentType,
  bytes: new TextEncoder().encode(text) as Uint8Array<ArrayBuffer>,
  stamp,
});

/** A document's page as the site builder writes it: its bundle in the page, escaped. */
export const docPage = (filename: string, bundle: unknown): Artifact =>
  file(filename, `<!doctype html><html><head><link rel="alternate" type="text/markdown" href="${filename.split('/').pop()!.replace('.html', '.md')}"></head><body><div id="vantage"></div><script>window.__VANTAGE__=${JSON.stringify(bundle).replace(/<\/script/gi, '<\\/script')};</script><script src="../_v/abc/site.js"></script></body></html>`);

/** A clean site: a home, a workspace home, two documents that link each other, their texts, and the viewer. */
export const site = (): Artifact[] => [
  file('index.html', '<a href="shop/">Shop</a><script src="_v/abc/site.js"></script>'),
  file('shop/index.html', '<a href="../">Home</a><a href="guide">Guide</a><a href="map">Map</a>'),
  docPage('shop/guide.html', { views: [{ id: 'read', doc: { html: '<p>See <a class="v-away" href="map#floor">the map</a> and <a href="https://example.org/more">more</a>.</p><img src="data:image/png;base64,AAAA">' } }], diagnostics: [] }),
  docPage('shop/map.html', { views: [{ id: 'floor' }], diagnostics: [{ severity: 'warning', message: 'a box has no name' }] }),
  file('shop/guide.md', '# Read\n\nSee [the map](map.md#floor), [home](../llms.txt), and [more](https://example.org/more).\n\n```md\n[an example](nowhere.md)\n```\n'),
  file('shop/map.md', '# Floor\n\n```yaml picture\nnodes:\n  - id: till\n    url: guide.md\n    description: Read [the guide](guide.md).\n```\n'),
  file('llms.txt', '# Docs\n\n## Shop\n\n- [Guide](https://docs.example.com/shop/guide.md) (page)\n- [Map](https://docs.example.com/shop/map.md) (view)\n'),
  file('_v/abc/site.js', 'console.log("viewer")'),
  file('search.json', '{"entries":[]}'),
  file('_headers', '/*\n  X-Content-Type-Options: nosniff\n'),
];
