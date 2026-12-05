import { describe, expect, test } from 'bun:test';
import { agent } from '../mcp/testing.ts';
import { testApp, type TestApp } from '../testing.ts';

type H = Record<string, string>;

/** An admin, a person, and three team workspaces everyone in the organization may open. */
async function seeded(): Promise<{ t: TestApp; admin: H; pat: H }> {
  const t = await testApp();
  const admin = (await t.bearer('admin', { admin: true })).headers;
  const pat = (await t.bearer('pat')).headers;
  for (const name of ['Acme', 'Shop', 'Web']) {
    const made = await t.json('/api/v1/workspaces', { method: 'POST', headers: admin, body: JSON.stringify({ name }) });
    await t.json(`/api/v1/workspaces/${made.body['slug'] as string}/grants`, { method: 'POST', headers: admin, body: JSON.stringify({ role: 'viewer', subjectKind: 'org', subjectId: 'default' }) });
  }
  return { t, admin, pat };
}

const put = (t: TestApp, path: string, headers: H, body: unknown) => t.json(path, { method: 'PUT', headers, body: JSON.stringify(body) });
const listed = (body: Record<string, unknown>): string[] => (body['favorites'] as { slug: string }[]).map((f) => f.slug);

/** The slugs the Spaces panel lists under Starred, in order. */
function sidebarFavorites(html: string): string[] {
  const nav = /<nav class="spx-list" aria-label="Starred"[^>]*>([\s\S]*?)<\/nav>/.exec(html)?.[1] ?? '';
  return [...nav.matchAll(/data-fav="([^"]+)"/g)].map((m) => m[1]!);
}

describe('favorite workspaces', () => {
  test('a person keeps their own in order; the sidebar shows them first and leaves them in Spaces', async () => {
    const { t, pat } = await seeded();
    const saved = await put(t, '/api/v1/me/favorites', pat, { mine: ['web', 'shop'] });
    expect(saved.status).toBe(200);
    expect(listed(saved.body)).toEqual(['web', 'shop']);
    const html = await (await t.app.request('/settings', { headers: pat })).text();
    expect(sidebarFavorites(html)).toEqual(['web', 'shop']);
    const spaces = /<nav class="spx-list spx-groups" aria-label="Spaces">([\s\S]*?)<\/nav>/.exec(html)?.[1] ?? '';
    expect(spaces).toContain('href="/w/web"');
    expect(spaces).toContain('data-fav-act="remove" data-fav-slug="web"');
    expect(spaces).toContain('data-fav-act="add" data-fav-slug="acme"');
    expect((await put(t, '/api/v1/me/favorites', pat, { mine: ['nowhere'] })).status).toBe(400);
    await t.ctx.db.close();
  });

  test('an admin pins one for everyone at its position; a person cannot remove or hide it by default', async () => {
    const { t, admin, pat } = await seeded();
    await put(t, '/api/v1/me/favorites', pat, { mine: ['web', 'shop'] });
    expect((await put(t, '/api/v1/favorites', pat, { pinned: [{ workspace: 'acme', at: 0 }] })).status).toBe(403);
    const pinned = await put(t, '/api/v1/favorites', admin, { pinned: [{ workspace: 'acme', at: 0 }] });
    expect(pinned.status).toBe(200);
    expect(pinned.body).toMatchObject({ status: 'saved', pinned: [{ workspace: 'acme', at: 0 }], hideable: false });
    expect((await t.json('/api/v1/favorites', { headers: pat })).body).toEqual({ pinned: [{ workspace: 'acme', at: 0 }], hideable: false });

    expect(listed((await t.json('/api/v1/me/favorites', { headers: pat })).body)).toEqual(['acme', 'web', 'shop']);
    const html = await (await t.app.request('/settings', { headers: pat })).text();
    expect(sidebarFavorites(html)).toEqual(['acme', 'web', 'shop']);
    expect(html).toContain('title="Pinned for everyone"');
    // Taking it out of their own list leaves the pin; hiding it is refused.
    expect(listed((await put(t, '/api/v1/me/favorites', pat, { mine: ['acme'] })).body)).toEqual(['acme']);
    expect((await put(t, '/api/v1/me/favorites', pat, { mine: [], hidden: ['acme'] })).status).toBe(403);
    expect((await put(t, '/api/v1/favorites', admin, { pinned: [{ workspace: 'missing', at: 0 }] })).status).toBe(400);
    await t.ctx.db.close();
  });

  test('with hideable on, a person hides a pin from their Favorites; it stays in Spaces', async () => {
    const { t, admin, pat } = await seeded();
    await put(t, '/api/v1/favorites', admin, { pinned: [{ workspace: 'acme', at: 0 }], hideable: true });
    const hid = await put(t, '/api/v1/me/favorites', pat, { mine: ['web'], hidden: ['acme'] });
    expect(listed(hid.body)).toEqual(['web']);
    const html = await (await t.app.request('/settings', { headers: pat })).text();
    expect(sidebarFavorites(html)).toEqual(['web']);
    expect(html).toContain('data-fav-act="unhide" data-fav-slug="acme"');
    expect((await put(t, '/api/v1/me/favorites', pat, { mine: ['web'], hidden: ['shop'] })).status).toBe(400);
    await t.ctx.db.close();
  });

  test('the admin console shows the pins beside the hub settings and saves through the API', async () => {
    const { t, admin } = await seeded();
    await put(t, '/api/v1/favorites', admin, { pinned: [{ workspace: 'shop', at: 1 }] });
    const page = await (await t.app.request('/admin/settings', { headers: admin })).text();
    expect(page).toContain('Favorites for everyone');
    expect(page).toContain('<option value="shop" selected>');
    expect(page).toContain('value="1"');
    expect(page.indexOf('Favorites for everyone')).toBeLessThan(page.indexOf('How this hub is set'));
    await t.ctx.db.close();
  });

  test('an agent reads and changes favorites as text at `favorites`; the organization part is an admin\'s', async () => {
    const { t, admin, pat } = await seeded();
    const own = await agent(t, pat);
    expect(await own.call('vantage_read', { addresses: ['favorites'] })).toContain('hideable: false');
    expect(await own.call('vantage_write', { writes: [{ address: 'favorites', text: 'mine: [shop, web]\n' }] })).toContain('saved favorites');
    expect(await own.call('vantage_outline', { address: 'favorites' })).toMatch(/0 {2}shop[\s\S]*1 {2}web/);
    const refused = await own.attempt('vantage_patch', { edits: [{ address: 'favorites', op: 'set', path: 'organization.hideable', value: true }] });
    expect(refused.isError).toBe(true);
    expect(refused.text).toContain('only an admin');
    const boss = await agent(t, admin);
    expect(await boss.call('vantage_patch', { edits: [{ address: 'favorites', op: 'set', path: 'organization.pinned', value: [{ workspace: 'acme', at: 0 }] }] })).toContain('saved favorites');
    expect(await own.call('vantage_outline', { address: 'favorites' })).toMatch(/0 {2}acme {2}Acme {2}pinned for everyone/);
    await t.ctx.db.close();
  });
});
