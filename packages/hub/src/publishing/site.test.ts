/** A public bundle publishes as a static site, read as the public reads it (VAN-3089). */
import { describe, expect, test } from 'bun:test';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { agent } from '../mcp/testing.ts';
import { testApp } from '../testing.ts';
import { createWorker } from '../worker/loop.ts';

const GUIDE_YAML = `title: Guide Book
views:
  - id: guide
    kind: doc
    title: Guide
    file: pages/guide.md
  - id: plans
    kind: doc
    title: Plans
    file: pages/plans.md
`;
const GUIDE = '# Guide\n\nShoppers buy here. The till is [[map>till]]; the books are [[ledger>books]].\n\n## Prices {#prices}\n\nThe margin is forty percent.\n\n## Returns {#returns}\n\nThirty days.\n';
const PLANS = '# Plans\n\nWe open a second store.\n';
const MAP = 'title: Map\nnodes:\n  - name: Till\n    type: service\n    tags: [floor]\nviews:\n  - id: floor\n    title: Floor\n    include: { tags: [floor] }\n';
const LEDGER = 'title: Ledger\nnodes:\n  - name: Books\n    type: database\nviews: []\n';

const walk = (dir: string, at = ''): string[] => readdirSync(join(dir, at), { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(dir, join(at, e.name)) : [join(at, e.name)]));

describe('a public bundle as a static site', () => {
  test('carries what the bundle holds as the public reads it, and nothing that calls the hub', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'vantage-site-'));
    try {
      const t = await testApp();
      const worker = createWorker(t.ctx);
      const ada = await t.bearer('ada');
      const a = await agent(t, ada.headers);
      expect((await t.json('/api/v1/workspaces', { method: 'POST', headers: ada.headers, body: JSON.stringify({ name: 'Shop' }) })).status).toBe(201);
      for (const [yaml, pages] of [[MAP, {}], [LEDGER, {}], [GUIDE_YAML, { 'pages/guide.md': GUIDE, 'pages/plans.md': PLANS }]] as const) {
        expect((await t.json('/api/v1/workspaces/shop/documents', { method: 'POST', headers: ada.headers, body: JSON.stringify({ yaml, pages }) })).status).toBe(201);
      }
      await worker.drain();
      await a.call('vantage_bundle', { act: 'save', bundle: 'guides', name: 'Shop Guides', description: 'How the shop sells.', audience: ['public'], members: [{ address: 'shop/guide-book/pages/guide.md' }, { address: 'shop/map' }] });
      await a.call('vantage_access', { act: 'mark', address: 'shop/guide-book/pages/guide.md#prices' });

      // The public reads only the site: the hub still answers no one who has not signed in.
      expect([401, 302, 303]).toContain((await t.app.request('/api/v1/bundles/guides/archive')).status);
      expect([401, 302, 303]).toContain((await t.app.request('/api/v1/bundles/guides')).status);

      const base = '/api/v1/workspaces/shop/publications';
      const body = { name: 'Guides site', bundle: 'guides', formats: ['site'], site: { url: 'https://docs.example.com' }, target: 'fs', config: { path: dir }, audience: 'public' };
      expect((await t.json(base, { method: 'POST', headers: ada.headers, body: JSON.stringify({ ...body, audience: 'org' }) })).status).toBe(400);
      const made = await t.json(base, { method: 'POST', headers: ada.headers, body: JSON.stringify(body) });
      expect(made.status).toBe(201);
      expect((await t.json(`${base}/${made.body['id'] as string}/run`, { method: 'POST', headers: ada.headers })).status).toBe(202);
      await worker.drain();
      const runs = (await t.json(`${base}/${made.body['id'] as string}/runs`, { headers: ada.headers })).body['runs'] as { status: string; error: string | null }[];
      expect(runs[0]).toMatchObject({ status: 'ok', error: null });

      const files = walk(dir).filter((f) => !f.startsWith('_v'));
      expect(files.sort()).toEqual(['404.html', '_headers', 'index.html', 'robots.txt', 'search.json', 'shop/guide-book.html', 'shop/index.html', 'shop/map.html', 'sitemap.xml']);
      expect(walk(dir).filter((f) => f.startsWith('_v')).map((f) => f.split('/').pop()).sort()).toEqual(['engine.js', 'site.js']);
      const read = (f: string): string => readFileSync(join(dir, f), 'utf8');
      const guide = read('shop/guide-book.html');
      expect(guide).toContain('Thirty days');
      expect(guide).toContain('withheld');
      expect(guide).not.toContain('forty percent');
      expect(guide).not.toContain('second store');
      expect(guide).toMatch(/class=\\"v-away\\"[^>]*href=\\"map/);
      expect(guide).not.toMatch(/href=\\"ledger/);
      expect(guide).not.toContain('/api/');
      expect(guide).not.toContain('"hub":');
      expect(guide).not.toContain('sendBeacon');
      expect(read('index.html')).toContain('Shop Guides');
      expect(read('shop/index.html')).toContain('<a href="map">Map</a>');
      expect(read('sitemap.xml')).toContain('https://docs.example.com/shop/guide-book');
      expect(read('search.json')).toContain('Thirty days');
      expect(read('search.json')).not.toContain('forty percent');
      expect(existsSync(join(dir, 'shop/ledger.html'))).toBe(false);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
