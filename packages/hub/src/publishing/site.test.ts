/** A public bundle publishes as a static site, read as the public reads it (VAN-3089). */
import { describe, expect, test } from 'bun:test';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { agent } from '../mcp/testing.ts';
import { testApp } from '../testing.ts';
import { PAGE_HEADER } from '../web/app-paths.ts';
import type { ViewOf } from '../web/views.ts';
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

/** A shop with a guide, a map, and a ledger, and a public bundle that holds the guide's first page and the map. */
async function shop(env: Record<string, string> = {}) {
  const t = await testApp({ env });
  const worker = createWorker(t.ctx);
  const ada = await t.bearer('ada');
  const a = await agent(t, ada.headers);
  expect((await t.json('/api/v1/workspaces', { method: 'POST', headers: ada.headers, body: JSON.stringify({ name: 'Shop' }) })).status).toBe(201);
  for (const [yaml, pages] of [[MAP, {}], [LEDGER, {}], [GUIDE_YAML, { 'pages/guide.md': GUIDE, 'pages/plans.md': PLANS }]] as const) {
    expect((await t.json('/api/v1/workspaces/shop/documents', { method: 'POST', headers: ada.headers, body: JSON.stringify({ yaml, pages }) })).status).toBe(201);
  }
  await worker.drain();
  await a.call('vantage_bundle', { act: 'save', bundle: 'guides', name: 'Shop Guides', description: 'How the shop sells.', audience: ['public'], members: [{ address: 'shop/guide-book/pages/guide.md' }, { address: 'shop/map' }] });
  const base = '/api/v1/workspaces/shop/publications';
  const site = async (dir: string, extra: Record<string, unknown> = {}) => {
    const body = { name: 'Guides site', bundle: 'guides', formats: ['site'], site: { url: 'https://docs.example.com' }, target: 'fs', config: { path: dir }, audience: 'public', ...extra };
    return t.json(base, { method: 'POST', headers: ada.headers, body: JSON.stringify(body) });
  };
  /** Runs a publication and answers its newest run. */
  const run = async (id: string): Promise<{ status: string; error: string | null }> => {
    expect((await t.json(`${base}/${id}/run`, { method: 'POST', headers: ada.headers })).status).toBe(202);
    await worker.drain();
    return ((await t.json(`${base}/${id}/runs`, { headers: ada.headers })).body['runs'] as { status: string; error: string | null }[])[0]!;
  };
  return { t, ada, a, site, run, worker };
}

describe('a public bundle as a static site', () => {
  test('carries what the bundle holds as the public reads it, and nothing that calls the hub', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'vantage-site-'));
    try {
      const { t, a, site, run } = await shop();
      await a.call('vantage_access', { act: 'mark', address: 'shop/guide-book/pages/guide.md#prices' });

      // The public reads only the site: the hub still answers no one who has not signed in.
      expect([401, 302, 303]).toContain((await t.app.request('/api/v1/bundles/guides/archive')).status);
      expect([401, 302, 303]).toContain((await t.app.request('/api/v1/bundles/guides')).status);

      expect((await site(dir, { audience: 'org' })).status).toBe(400);
      const made = await site(dir);
      expect(made.status).toBe(201);
      expect(await run(made.body['id'] as string)).toMatchObject({ status: 'ok', error: null });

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

      // The shop as the front page: the same site, one level up.
      const front = await site(dir, { site: { url: 'https://docs.example.com', paths: { shop: '' } } });
      expect(await run(front.body['id'] as string)).toMatchObject({ status: 'ok' });
      expect(walk(dir).filter((f) => !f.startsWith('_v')).sort()).toEqual(['404.html', '_headers', 'guide-book.html', 'index.html', 'map.html', 'robots.txt', 'search.json', 'sitemap.xml']);
      expect(read('index.html')).toContain('<a href="map">Map</a>');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test('a version the guard holds stays off the site until a steward passes it', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'vantage-site-'));
    try {
      const { a, site, run } = await shop();
      await a.call('vantage_access', { act: 'patterns', address: 'shop', patterns: ['project falcon'] });
      await a.call('vantage_patch', { edits: [{ address: 'shop/guide-book/pages/guide.md', old: 'Thirty days.', new: 'Thirty days, for Project Falcon.' }] });
      const id = (await site(dir)).body['id'] as string;
      expect(await run(id)).toMatchObject({ status: 'ok' });
      const guide = (): string => readFileSync(join(dir, 'shop/guide-book.html'), 'utf8');
      expect(guide()).toContain('Thirty days.');
      expect(guide()).not.toContain('Falcon');

      const version = /version (\S+), held/.exec(await a.call('vantage_access', { act: 'show', address: 'shop' }))![1]!;
      await a.call('vantage_access', { act: 'pass', address: 'shop/guide-book', version });
      expect(await run(id)).toMatchObject({ status: 'ok' });
      expect(guide()).toContain('Project Falcon');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test("a site the estate's own check fails ships nothing, and its stewards hear what failed and where", async () => {
    const dir = mkdtempSync(join(tmpdir(), 'vantage-site-'));
    try {
      const checks = [{ name: 'no-maps', command: ['sh', '-c', 'test ! -f "$0/shop/map.html" || { echo "shop/map.html: a map may not go out"; exit 1; }'] }];
      const { t, ada, site, run } = await shop({ SITE_CHECKS: JSON.stringify(checks) });
      const id = (await site(dir)).body['id'] as string;
      const failed = await run(id);
      expect(failed.status).toBe('failed');
      expect(failed.error).toContain('no-maps: shop/map.html: a map may not go out');
      expect(walk(dir)).toEqual([]);
      const told = await t.ctx.db.query<{ kind: string; title: string; body: string }>('select kind, title, body from notifications where user_id = $1 order by created_at', [ada.principal.userId]);
      const notice = told.find((n) => n.title.includes('did not ship'));
      expect(notice).toMatchObject({ kind: 'publication-failed', title: 'Shop Guides: its site did not ship' });
      expect(notice!.body).toContain('- no-maps: shop/map.html: a map may not go out');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test('a steward pulls, holds, darkens, and rolls back the site, and a send draws only what changed', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'vantage-site-'));
    try {
      const { t, ada, a, site, run, worker } = await shop();
      const render = t.ctx.render as { run: typeof t.ctx.render.run };
      const draw = render.run.bind(t.ctx.render);
      let draws = 0;
      render.run = ((kind, input) => (kind === 'produce' && draws++, draw(kind, input))) as typeof render.run;
      const id = (await site(dir)).body['id'] as string;
      const has = (f: string): boolean => existsSync(join(dir, f));
      const read = (f: string): string => readFileSync(join(dir, f), 'utf8');
      const act = (args: Record<string, unknown>) => a.call('vantage_bundle', { bundle: 'guides', ...args });

      expect(await run(id)).toMatchObject({ status: 'ok' });
      expect(draws).toBe(2);
      expect(await run(id)).toMatchObject({ status: 'ok' });
      expect(draws).toBe(2);
      // The guide changes; the map does not read it, so the map is not drawn again.
      await a.call('vantage_patch', { edits: [{ address: 'shop/guide-book/pages/guide.md', old: 'Thirty days.', new: 'Thirty days, with a receipt.' }] });
      expect(await run(id)).toMatchObject({ status: 'ok' });
      expect(draws).toBe(3);
      expect(readFileSync(join(dir, 'shop/guide-book.html'), 'utf8')).toContain('with a receipt');

      // Pull: off at once, without drawing anything, and held through the next send.
      expect(await act({ act: 'pull', address: 'shop/map' })).toContain('stays off until a steward releases it');
      await worker.drain();
      expect(has('shop/map.html')).toBe(false);
      expect(has('shop/guide-book.html')).toBe(true);
      expect(read('shop/index.html')).not.toContain('Map');
      expect(draws).toBe(3);
      expect(await run(id)).toMatchObject({ status: 'ok' });
      expect(has('shop/map.html')).toBe(false);

      // A page alone: the document stays, without it.
      await act({ act: 'pull', address: 'shop/guide-book/pages/guide.md' });
      await worker.drain();
      expect(read('shop/guide-book.html')).not.toContain('Thirty days');
      expect(read('search.json')).not.toContain('Thirty days');
      const shown = await act({ act: 'site' });
      expect(shown).toContain('shop/map  since');
      expect(shown).toContain('shop/guide-book/pages/guide.md  since');
      expect(shown).toMatch(/pull {2}1 document, \d+ files/);

      // The bundle's page gives its steward the same acts.
      const page = ((await (await t.app.request('/bundles/guides', { headers: { ...ada.headers, [PAGE_HEADER]: '1' } })).json()) as { view: ViewOf<'bundle'> }).view;
      expect(page.standing).toBe('steward');
      expect(page.holds).toContain('shop/map');
      expect(page.sites).toHaveLength(1);
      expect(page.sites[0]!.dark).toBe(false);
      expect(page.sites[0]!.sends.some((x) => x.back)).toBe(true);

      await act({ act: 'release', address: 'shop/map' });
      await act({ act: 'release', address: 'shop/guide-book/pages/guide.md' });
      await worker.drain();
      expect(has('shop/map.html')).toBe(true);
      expect(read('shop/guide-book.html')).toContain('Thirty days');
      const lit = read('index.html');

      // Dark: one page at every address, and sends wait.
      expect(await act({ act: 'dark' })).toContain('goes dark now');
      await worker.drain();
      expect(walk(dir).sort()).toEqual(['404.html', 'index.html', 'robots.txt']);
      expect(read('index.html')).toContain('Shop Guides is down for now');
      expect(await run(id)).toMatchObject({ status: 'ok' });
      expect(read('index.html')).toContain('down for now');

      // Back lights it again, as it was, with nothing drawn.
      const before = draws;
      expect(await act({ act: 'back' })).toContain('goes back now');
      await worker.drain();
      expect(read('index.html')).toBe(lit);
      expect(has('shop/map.html')).toBe(true);
      expect(draws).toBe(before);

      // Back to a named send, less what is held now.
      const first = /^ {4}(\S+) .* publish {2}/m.exec(((await act({ act: 'site' })).split('\n').filter((l) => l.includes('  publish  ')).pop())!)?.[1];
      expect(first).toBeDefined();
      await act({ act: 'pull', address: 'shop/map' });
      await worker.drain();
      await act({ act: 'back', manifest: first });
      await worker.drain();
      expect(has('shop/map.html')).toBe(false);
      expect(read('shop/index.html')).toContain('Guide Book');

      const audited = await t.ctx.db.query<{ what: string }>("select what from audit where what like 'bundle.site.%' order by at");
      expect(audited.map((x) => x.what)).toEqual(['bundle.site.pull', 'bundle.site.pull', 'bundle.site.release', 'bundle.site.release', 'bundle.site.dark', 'bundle.site.back', 'bundle.site.pull', 'bundle.site.back']);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test('only a steward acts on a site', async () => {
    const { t } = await shop();
    const bob = await t.bearer('bob');
    const b = await agent(t, bob.headers);
    expect((await b.attempt('vantage_bundle', { act: 'pull', bundle: 'guides', address: 'shop/map' })).text).toMatch(/steward|not found/);
  });
});
