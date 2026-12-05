/** The frame (VAN-5017): one "you are here", the flat Spaces panel and hiding, the breadcrumb from the scope path, and the lifted crumbs. */
import { beforeAll, describe, expect, test } from 'bun:test';
import { SAMPLE_YAML, settleModels, testApp, type TestApp } from '../testing.ts';
import { liftedCrumbs } from './frame.ts';
import { scopesAbove } from './shell-data.ts';
import { PAGE_HEADER } from './app-paths.ts';
import type { PageModel } from './app-page.ts';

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
    // The counts are what a worker keeps from the feed (VAN-3123).
    await settleModels(t.ctx);
  }, 30_000);

  test('a rail place lights its rail button and no row; a page in a space lights its row and no rail button', async () => {
    // A page the app draws names its place; the app lights the rail from it (app/src/frame/rail.tsx).
    const drawn: [string, PageModel['place'], string?][] = [
      ['/', { kind: 'home' }],
      ['/library', { kind: 'library' }],
      ['/library?space=beacon', { kind: 'workspace', slug: 'beacon' }, 'docs'],
      ['/w/beacon', { kind: 'workspace', slug: 'beacon' }, 'room'],
      ['/w/beacon/work/BCN-1', { kind: 'workspace', slug: 'beacon' }, 'work:BCN'],
      ['/w/beacon/work/BCN-1', { kind: 'workspace', slug: 'beacon' }, 'work:BCN'],
    ];
    for (const [path, place, node] of drawn) {
      const m = (await (await t.app.request(path, { headers: { ...ada.headers, [PAGE_HEADER]: '1' } })).json()) as PageModel;
      expect([path, m.place, m.node]).toEqual([path, place, node]);
    }
    const cases: [string, string][] = [
      ['/floor', 'Floor'],
      ['/agents', 'Floor'],
      ['/settings', ''],
      ['/w/beacon?tab=work&kind=BCN', 'BCN Roadmap 1'],
      ['/w/beacon/records', 'Records BEA 1'],
      ['/w/beacon/beacon-map', 'Docs 1'],
      ['/w/beacon/decisions/BEA-3001', 'Records BEA 1'],
    ];
    for (const [path, label] of cases) {
      const here = heres(await page(path));
      expect([path, here.length]).toEqual([path, 1]);
      if (label) expect([path, here[0]]).toEqual([path, label]);
    }
    expect(await page('/settings')).toContain('<a class="rb" href="/settings" data-rail="settings" aria-current="page"');
  });

  test('the panel is flat: your space first, one heading per scope that owns a space, programs under the scope they work in', async () => {
    const html = await page('/w/comet/records');
    const panel = html.slice(html.indexOf('<aside class="spaces"'), html.indexOf('</aside>', html.indexOf('<aside class="spaces"')));
    // Acme and Unused own no space: no heading. Platform owns Comet and, through its program, Beacon.
    expect(panel).not.toContain('<span class="t">Acme</span>');
    expect(panel).not.toContain('Unused');
    expect(panel).toContain('<div class="spx-scope" title="Platform">');
    expect(panel).not.toContain('<details class="tn" open>');
    expect(panel.indexOf('title="Platform"')).toBeLessThan(panel.indexOf('href="/w/beacon"'));
    expect(panel.indexOf('href="/w/beacon"')).toBeLessThan(panel.indexOf('href="/w/comet"'));
    expect(panel.indexOf('<span class="t">Your space</span>')).toBeLessThan(panel.indexOf('Starred'));
    // The open space shows its lines; another space does not.
    expect(panel).toContain('href="/library?space=comet"');
    expect(panel).not.toContain('href="/library?space=beacon"');
  });

  test('a hidden space waits under Show hidden, and a heading opens its namesake team space', async () => {
    await t.json('/api/v1/me/prefs', { method: 'PUT', headers: ada.headers, body: JSON.stringify({ 'spaces.hidden': { hide: ['beacon'], show: [] } }) });
    await t.json('/api/v1/workspaces', { method: 'POST', headers: { 'idempotency-key': crypto.randomUUID(), ...ada.headers }, body: JSON.stringify({ name: 'Platform' }) });
    await t.json('/api/v1/workspaces/platform/scope', { method: 'PUT', headers: ada.headers, body: JSON.stringify({ scope: 'platform' }) });
    const html = await page('/settings');
    const panel = html.slice(html.indexOf('<aside class="spaces"'), html.indexOf('</aside>', html.indexOf('<aside class="spaces"')));
    expect(panel).toContain('<a class="nv sp-row sp-head" href="/w/platform" title="Platform">');
    const hidden = panel.slice(panel.indexOf('spx-hidden'));
    expect(hidden).toContain('<span class="ct">1</span>');
    expect(hidden).toContain('href="/w/beacon"');
    expect(hidden).toContain('data-space-act="show" data-space-slug="beacon"');
    expect(panel.slice(0, panel.indexOf('spx-hidden'))).not.toContain('href="/w/beacon"');
    await t.json('/api/v1/me/prefs', { method: 'PUT', headers: ada.headers, body: JSON.stringify({ 'spaces.hidden': { hide: [], show: [] } }) });
  });

  test('the breadcrumb is the scope path, a key reads as a key chip, and a phone shows the parent and the name', async () => {
    const html = await page('/w/beacon/decisions/BEA-3001');
    const bar = html.slice(html.indexOf('<header class="topbar">'), html.indexOf('</header>', html.indexOf('<header class="topbar">')));
    const words = bar.slice(0, bar.indexOf('<div class="crumb-ph"')).replace(/<svg[\s\S]*?<\/svg>/g, ' › ').replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();
    expect(words).toBe('Platform › Beacon › BEA records › BEA-3001');
    expect(bar).toContain('<b aria-current="page"><span class="key">BEA-3001</span></b>');
    expect(bar).toContain('<div class="crumb-ph"><a href="/w/beacon/records?registry=BEA">');
    expect(bar).toContain('data-palette aria-haspopup="dialog"');
    expect(bar).toContain('Search or run a command');
    // Settings has the same bar without "+ New".
    expect(await page('/w/beacon/records')).toContain('aria-label="New, C"');
    const account = await page('/settings');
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
