/** The frame (VAN-5017): one "you are here", the Spaces panel and its scope tree, the breadcrumb from the scope path, and the lifted crumbs. */
import { beforeAll, describe, expect, test } from 'bun:test';
import { SAMPLE_YAML, testApp, type TestApp } from '../testing.ts';
import { liftedCrumbs } from './frame.ts';
import { scopesAbove } from './shell-data.ts';

/** Every element marked as the current place in the rail and the Spaces panel. */
function heres(html: string): string[] {
  const nav = html.slice(html.indexOf('<nav class="rail"'), html.indexOf('<div class="main">'));
  return [...nav.matchAll(/<(a|button)\b[^>]*aria-current="page"[^>]*>([\s\S]*?)<\/\1>/g)].map((m) => m[0]!.replace(/<svg[\s\S]*?<\/svg>/g, '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim());
}

describe('the frame', () => {
  let t: TestApp;
  let ada: { headers: Record<string, string> };
  const page = async (path: string): Promise<string> => (await t.app.request(path, { headers: ada.headers })).text();
  beforeAll(async () => {
    t = await testApp();
    ada = await t.bearer('ada', { admin: true });
    const send = (method: string, path: string, body: unknown) => t.json(`/api/v1${path}`, { method, headers: { 'idempotency-key': crypto.randomUUID(), ...ada.headers }, body: JSON.stringify(body) });
    await send('POST', '/workspaces', { name: 'Beacon' });
    await send('POST', '/workspaces', { name: 'Comet' });
    await send('PUT', '/scopes', { source: 'hub', scopes: [{ id: 'acme', name: 'Acme', kind: 'organization' }, { id: 'platform', name: 'Platform', kind: 'team', parent: 'acme' }, { id: 'beacon', name: 'Beacon', kind: 'program', parent: 'platform' }, { id: 'unused', name: 'Unused', kind: 'team', parent: 'acme' }], workspaces: { beacon: 'beacon', comet: 'platform' } });
    await send('POST', '/workspaces/beacon/documents', { name: 'Beacon roadmap kind', yaml: 'title: Beacon roadmap\nkind: { prefix: BCN, name: Beacon roadmap, base: work-item }\nviews: []\n' });
    await send('PUT', '/items', { kind: 'BCN', title: 'A reader sees what waits on them' });
    await send('POST', '/workspaces/beacon/documents', { name: 'Beacon map', yaml: SAMPLE_YAML });
    await send('POST', '/workspaces/beacon/registries', { prefix: 'BEA', name: 'Beacon decisions' });
    await send('POST', '/registries/BEA/decisions', { title: 'Only the feed leaves', category: 3, decidedOn: '2026-11-20', context: '', decision: 'Nothing else leaves.', consequences: '' });
  }, 30_000);

  test('a rail place lights its rail button and no row; a page in a space lights its row and no rail button', async () => {
    const cases: [string, string][] = [
      ['/', 'Desk'],
      ['/floor', 'Floor'],
      ['/agents', 'Floor'],
      ['/library', 'Library'],
      ['/search?q=beacon', 'Search'],
      ['/account', ''],
      ['/w/beacon', 'Room'],
      ['/w/beacon?tab=work&kind=BCN', 'BCN Beacon roadmap 1'],
      ['/w/beacon/records', 'Records BEA 1'],
      ['/library?space=beacon', 'Docs 2'],
      ['/w/beacon/beacon-map', 'Beacon map'],
      ['/w/beacon?tab=settings', 'Settings'],
      ['/w/beacon/work/BCN-1', 'BCN Beacon roadmap 1'],
      ['/w/beacon/decisions/BEA-3001', 'Records BEA 1'],
    ];
    for (const [path, label] of cases) {
      const here = heres(await page(path));
      expect([path, here.length]).toEqual([path, 1]);
      if (label) expect([path, here[0]]).toEqual([path, label]);
    }
    expect(await page('/account')).toContain('<a class="rb" href="/account" data-rail="settings" aria-current="page"');
  });

  test('the panel shows spaces under the scopes that hold them, a program with one namesake space as that space, and no empty scope', async () => {
    const html = await page('/w/comet');
    const panel = html.slice(html.indexOf('<aside class="spaces"'), html.indexOf('</aside>', html.indexOf('<aside class="spaces"')));
    expect(panel).toContain('<span class="t">Acme</span>');
    expect(panel).toContain('<span class="t">Platform</span>');
    expect(panel).not.toContain('Unused');
    // Beacon the program holds only Beacon the space: one row, the space's.
    expect(panel.match(/<span class="t">Beacon<\/span>/g)?.length).toBe(1);
    expect(panel).not.toContain('Beacon program');
    expect(panel.indexOf('<span class="t">Platform</span>')).toBeLessThan(panel.indexOf('href="/w/comet"'));
    // The open space shows its lines; another space does not.
    expect(panel).toContain('href="/library?space=comet"');
    expect(panel).not.toContain('href="/library?space=beacon"');
    expect(panel).toContain('<span class="t">Your space</span>');
  });

  test('the breadcrumb is the scope path, a key reads as a key chip, and a phone shows the parent and the name', async () => {
    const html = await page('/w/beacon/decisions/BEA-3001');
    const bar = html.slice(html.indexOf('<header class="topbar">'), html.indexOf('</header>', html.indexOf('<header class="topbar">')));
    const words = bar.slice(0, bar.indexOf('<div class="crumb-ph"')).replace(/<svg[\s\S]*?<\/svg>/g, ' › ').replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();
    expect(words).toBe('Platform › Beacon › BEA records › BEA-3001');
    expect(bar).toContain('<b aria-current="page"><span class="key">BEA-3001</span></b>');
    expect(bar).toContain('<div class="crumb-ph"><a href="/w/beacon?tab=decisions&amp;registry=BEA">');
    expect(bar).toContain('data-palette aria-haspopup="dialog"');
    expect(bar).toContain('Search or run a command');
    // Settings has the same bar without "+ New".
    expect(await page('/w/beacon')).toContain('aria-label="New, C"');
    const account = await page('/account');
    expect(account.slice(account.indexOf('<header class="topbar">'), account.indexOf('</header>', account.indexOf('<header class="topbar">')))).not.toContain('aria-label="New, C"');
  });

  test('a lifted breadcrumb keeps its steps and drops an outside link', () => {
    expect(liftedCrumbs('<a href="/w/shop">Shop &amp; co</a><svg></svg><a class="ap-out" href="https://x.example">Open in Orrery</a><span>Orrery</span><span aria-current="page">SHOP-1</span>')).toEqual([{ label: 'Shop & co', href: '/w/shop' }, { label: 'Orrery' }, { label: 'SHOP-1' }]);
  });

  test('the tree keeps only the scopes on the way to a space', () => {
    const all = [{ id: 'a', name: 'A', kind: 'organization' }, { id: 'b', name: 'B', kind: 'team', parent: 'a' }, { id: 'c', name: 'C', kind: 'program', parent: 'b' }, { id: 'd', name: 'D', kind: 'team', parent: 'a' }];
    expect(scopesAbove(all, ['c']).map((s) => s.id)).toEqual(['a', 'b', 'c']);
    expect(scopesAbove(all, []).map((s) => s.id)).toEqual([]);
  });
});
