/** Favorite spaces: a person's own list, and pins an admin sets for everyone that a person may not undo. */
import { describe, expect, test } from 'bun:test';
import { agent } from '../mcp/testing.ts';
import { world, type TestApp } from '../testing.ts';

type H = Record<string, string>;

/** An admin, a person, and three team workspaces everyone in the organization may open. */
const spaces = world(async (t) => {
  const admin = (await t.bearer('admin', { admin: true })).headers;
  const pat = (await t.bearer('pat')).headers;
  for (const name of ['Acme', 'Shop', 'Web']) {
    const made = await t.json('/api/v1/workspaces', { method: 'POST', headers: admin, body: JSON.stringify({ name }) });
    await t.json(`/api/v1/workspaces/${made.body['slug'] as string}/grants`, { method: 'POST', headers: admin, body: JSON.stringify({ role: 'viewer', subjectKind: 'org', subjectId: 'default' }) });
  }
  return { admin, pat };
});

async function seeded(): Promise<{ t: TestApp; admin: H; pat: H }> {
  const t = await spaces();
  return { t, ...t.made };
}

const put = (t: TestApp, path: string, headers: H, body: unknown) => t.json(path, { method: 'PUT', headers, body: JSON.stringify(body) });
const listed = (body: Record<string, unknown>): string[] => (body['favorites'] as { slug: string }[]).map((f) => f.slug);

describe('favorite spaces', () => {
  test('a person keeps their own in order; an admin pins one for everyone, which a person cannot remove, and hides only when the admin allows', async () => {
    const { t, admin, pat } = await seeded();
    expect(listed((await put(t, '/api/v1/me/favorites', pat, { mine: ['web', 'shop'] })).body)).toEqual(['web', 'shop']);
    expect((await put(t, '/api/v1/me/favorites', pat, { mine: ['nowhere'] })).status).toBe(400);
    expect((await put(t, '/api/v1/favorites', pat, { pinned: [{ workspace: 'acme', at: 0 }] })).status).toBe(403);
    const pinned = await put(t, '/api/v1/favorites', admin, { pinned: [{ workspace: 'acme', at: 0 }] });
    expect(pinned.status).toBe(200);
    expect(pinned.body).toMatchObject({ status: 'saved', pinned: [{ workspace: 'acme', at: 0 }], hideable: false });
    expect((await t.json('/api/v1/favorites', { headers: pat })).body).toEqual({ pinned: [{ workspace: 'acme', at: 0 }], hideable: false });

    expect(listed((await t.json('/api/v1/me/favorites', { headers: pat })).body)).toEqual(['acme', 'web', 'shop']);
    // Taking it out of their own list leaves the pin; hiding it is refused.
    expect(listed((await put(t, '/api/v1/me/favorites', pat, { mine: ['acme'] })).body)).toEqual(['acme']);
    expect((await put(t, '/api/v1/me/favorites', pat, { mine: [], hidden: ['acme'] })).status).toBe(403);
    expect((await put(t, '/api/v1/favorites', admin, { pinned: [{ workspace: 'missing', at: 0 }] })).status).toBe(400);
    // With hideable on, a person hides the pin from their own list, and only a pin.
    await put(t, '/api/v1/favorites', admin, { pinned: [{ workspace: 'acme', at: 0 }], hideable: true });
    expect(listed((await put(t, '/api/v1/me/favorites', pat, { mine: ['web'], hidden: ['acme'] })).body)).toEqual(['web']);
    expect((await put(t, '/api/v1/me/favorites', pat, { mine: ['web'], hidden: ['shop'] })).status).toBe(400);
  });

  test('an agent reads and changes favorites as text at `favorites`; the organization part is an admin\'s', async () => {
    const { t, admin, pat } = await seeded();
    const own = await agent(t, pat);
    expect(await own.call('vantage_read', { addresses: ['favorites'] })).toContain('hideable: false');
    expect(await own.call('vantage_write', { writes: [{ address: 'favorites', text: 'mine: [shop, web]\n' }] })).toContain('saved favorites');
    expect(await own.call('vantage_outline', { address: 'favorites' })).toMatch(/0 {2}shop[\s\S]*1 {2}web/);
    const refused = await own.attempt('vantage_patch', { edits: [{ address: 'favorites', op: 'set', path: 'organization.hideable', value: true }] });
    expect(refused.isError).toBe(true);
    expect(refused.text).toContain('only whoever acts in Hub settings');
    const boss = await agent(t, admin);
    expect(await boss.call('vantage_patch', { edits: [{ address: 'favorites', op: 'set', path: 'organization.pinned', value: [{ workspace: 'acme', at: 0 }] }] })).toContain('saved favorites');
    expect(await own.call('vantage_outline', { address: 'favorites' })).toMatch(/0 {2}acme {2}Acme {2}pinned for everyone/);
  });
});
