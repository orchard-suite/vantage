/** A public bundle publishes as a static site, read as the public reads it (VAN-3089). */
import { describe, expect, test } from 'bun:test';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { agent } from '../mcp/testing.ts';
import { world } from '../testing.ts';
import { createWorker } from '../worker/loop.ts';
import { manifestsOf } from './site-manifest.ts';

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
const MAP = 'title: Map\nnodes:\n  - name: Till\n    type: service\n    tags: [floor]\nviews:\n  - id: floor\n    title: Floor\n    include: { nodes: [till] }\n';
const LEDGER = 'title: Ledger\nnodes:\n  - name: Books\n    type: database\nviews: []\n';

const walk = (dir: string, at = ''): string[] => readdirSync(join(dir, at), { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(dir, join(at, e.name)) : [join(at, e.name)]));

/** A shop with a guide, a map, and a ledger, and a public bundle that holds the guide's first page and the map. */
const guides = world(async (t) => {
  const ada = await t.bearer('ada');
  const a = await agent(t, ada.headers);
  expect((await t.json('/api/v1/workspaces', { method: 'POST', headers: ada.headers, body: JSON.stringify({ name: 'Shop' }) })).status).toBe(201);
  for (const [yaml, pages] of [[MAP, {}], [LEDGER, {}], [GUIDE_YAML, { 'pages/guide.md': GUIDE, 'pages/plans.md': PLANS }]] as const) {
    expect((await t.json('/api/v1/workspaces/shop/documents', { method: 'POST', headers: ada.headers, body: JSON.stringify({ yaml, pages }) })).status).toBe(201);
  }
  await createWorker(t.ctx).drain();
  await a.call('vantage_bundle', { act: 'save', bundle: 'guides', name: 'Shop Guides', description: 'How the shop sells.', audience: ['public'], members: [{ address: 'shop/guide-book/pages/guide.md' }, { address: 'shop/map' }] });
  return { ada: ada.headers, adaId: ada.principal.userId };
});

async function shop(env: Record<string, string> = {}) {
  const t = await guides({ env });
  const worker = createWorker(t.ctx);
  const ada = t.made.ada;
  const a = await agent(t, ada);
  const base = '/api/v1/workspaces/shop/publications';
  const root = await t.bearer('root', { admin: true });
  const site = async (dir: string, extra: Record<string, unknown> = {}) => {
    const body = { name: 'Guides site', bundle: 'guides', formats: ['site'], site: { url: 'https://docs.example.com' }, target: 'fs', config: { path: dir }, audience: 'public', ...extra };
    const made = await t.json(base, { method: 'POST', headers: ada, body: JSON.stringify(body) });
    // A site goes nowhere before an admin says yes to where.
    if (made.status === 201) expect((await t.json(`/api/v1/admin/publications/${made.body['id'] as string}/approve`, { method: 'POST', headers: root.headers })).status).toBe(200);
    return made;
  };
  /** Runs a publication and answers its newest run. */
  const run = async (id: string): Promise<{ status: string; error: string | null }> => {
    expect((await t.json(`${base}/${id}/run`, { method: 'POST', headers: ada })).status).toBe(202);
    await worker.drain();
    return ((await t.json(`${base}/${id}/runs`, { headers: ada })).body['runs'] as { status: string; error: string | null }[])[0]!;
  };
  return { t, adaId: t.made.adaId, a, site, run, worker };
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
      expect(read('search.json')).not.toContain('forty percent');
      expect(existsSync(join(dir, 'shop/ledger.html'))).toBe(false);

      // The same page as text: what is held back is held back there, and only a member is a link.
      const text = read('shop/guide-book.md');
      expect(text).toContain('Shoppers buy here. The till is [Till](map.md); the books are books.');
      expect(text).toContain('Thirty days');
      expect(text).not.toMatch(/forty percent|second store|ledger|\/api\/|example\.com\/w\//);
      expect(read('shop/map.md')).toContain('- id: till\n    name: Till\n    type: service');
      expect(read('llms.txt')).toBe('# Shop Guides\n\n> How the shop sells.\n\n## Shop\n\n- [Guide Book](https://docs.example.com/shop/guide-book.md) (page): Shoppers buy here. The till is Till; the books are books.\n- [Map](https://docs.example.com/shop/map.md) (view): Shows Till\n');

      // The manifest names each text by its hash, so a change to one page moves no other's.
      const id = made.body['id'] as string;
      const sent = async (): Promise<Record<string, string>> => Object.fromEntries((await manifestsOf(t.ctx.db, id))[0]!.files.map((f) => [f.path, f.hash]));
      const before = await sent();
      await a.call('vantage_patch', { edits: [{ address: 'shop/map', old: 'name: Till\n', new: 'name: Till\n    description: Takes the money\n' }] });
      expect(await run(id)).toMatchObject({ status: 'ok' });
      const after = await sent();
      expect(read('shop/map.md')).toContain('description: Takes the money');
      expect(Object.keys(after).filter((f) => f.endsWith('.md') || f === 'llms.txt').sort()).toEqual(['llms.txt', 'shop/guide-book.md', 'shop/map.md']);
      expect(Object.keys(after).filter((f) => f.endsWith('.md') && after[f] !== before[f])).toEqual(['shop/map.md']);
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
      const checks = [{ name: 'no-maps', command: ['sh', '-c', 'test ! -f "$0/shop/map.md" || { echo "shop/map.md: a map may not go out"; exit 1; }'] }];
      const { t, adaId, site, run } = await shop({ SITE_CHECKS: JSON.stringify(checks) });
      const id = (await site(dir)).body['id'] as string;
      const failed = await run(id);
      expect(failed.status).toBe('failed');
      expect(failed.error).toContain('no-maps: shop/map.md: a map may not go out');
      expect(walk(dir)).toEqual([]);
      const told = await t.ctx.db.query<{ kind: string; title: string; body: string }>('select kind, title, body from notifications where user_id = $1 order by created_at', [adaId]);
      const notice = told.find((n) => n.title.includes('did not ship'));
      expect(notice).toMatchObject({ kind: 'publication-failed', title: 'Shop Guides: its site did not ship' });
      expect(notice!.body).toContain('- no-maps: shop/map.md: a map may not go out');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test('a steward pulls, holds, darkens, and rolls back the site, and a send keeps what is held off it', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'vantage-site-'));
    try {
      const { t, a, site, run, worker } = await shop();
      const id = (await site(dir)).body['id'] as string;
      const has = (f: string): boolean => existsSync(join(dir, f));
      const read = (f: string): string => readFileSync(join(dir, f), 'utf8');
      const act = (args: Record<string, unknown>) => a.call('vantage_bundle', { bundle: 'guides', ...args });

      expect(await run(id)).toMatchObject({ status: 'ok' });

      // Pull: off at once, and held through the next send.
      expect(await act({ act: 'pull', address: 'shop/map' })).toContain('stays off until a steward releases it');
      await worker.drain();
      expect(has('shop/map.html')).toBe(false);
      expect(has('shop/guide-book.html')).toBe(true);
      expect(read('shop/index.html')).not.toContain('Map');
      expect(has('shop/map.md')).toBe(false);
      expect(read('llms.txt')).not.toContain('map.md');
      expect(read('shop/guide-book.md')).toContain('The till is Till;');
      expect(await run(id)).toMatchObject({ status: 'ok' });
      expect(has('shop/map.html')).toBe(false);

      // A page alone: the document stays, without it.
      await act({ act: 'pull', address: 'shop/guide-book/pages/guide.md' });
      await worker.drain();
      expect(read('shop/guide-book.html')).not.toContain('Thirty days');
      expect(read('search.json')).not.toContain('Thirty days');
      expect(read('shop/guide-book.md')).not.toContain('Thirty days');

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

      // Back lights it again, as it was.
      expect(await act({ act: 'back' })).toContain('goes back now');
      await worker.drain();
      expect(read('index.html')).toBe(lit);
      expect(has('shop/map.html')).toBe(true);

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
    const b = await agent(t, (await t.bearer('grace')).headers);
    expect((await b.attempt('vantage_bundle', { act: 'pull', bundle: 'guides', address: 'shop/map' })).text).toMatch(/steward|not found/);
  });
});
