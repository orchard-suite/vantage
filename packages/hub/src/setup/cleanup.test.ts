/** A space's unused setup is cleaned up by a proposal its leads accept (VAN-3179 point 8): a board view removed, a shared saved query no longer shared. */
import { describe, expect, test } from 'bun:test';
import { testApp } from '../testing.ts';
import { runAction } from '../mcp/item-tools.ts';
import { put } from '../tracking/write.ts';
import { sharedIn } from '../tracking/saved-query.ts';
import { unusedSetup } from './unused.ts';

const KINDS = [
  'title: Shop work\nkind: { prefix: SHOP, name: Shop work, base: task }\nviews: []\n',
  'title: Shop proposals\nkind: { prefix: PROP, name: Shop proposals, base: proposal }\nviews: []\n',
];

const CLEANUP = `Nobody used these in 90 days.

\`\`\`proposal
reason: The unused-setup insight found a board view and a shared saved query nobody used in 90 days.
evidence: [shop#unused]
changes:
  - { id: c1, do: board, space: shop, board: SHOP, view: flow, remove: true }
  - { id: c2, do: query, space: shop, query: shop-open, unshare: true }
\`\`\`
`;

describe('cleaning up unused setup', () => {
  test("a clean-up proposal names each piece; only a lead accepts it, and the view goes and the query is the owner's own again", async () => {
    const t = await testApp();
    const ada = await t.bearer('ada', { admin: false });
    const bo = await t.bearer('bo', { admin: false });
    expect((await t.json('/api/v1/workspaces', { method: 'POST', headers: ada.headers, body: JSON.stringify({ name: 'Shop' }) })).status).toBe(201);
    expect((await t.json('/api/v1/workspaces/shop/members', { method: 'PUT', headers: ada.headers, body: JSON.stringify({ members: [{ who: 'bo@example.com', role: 'author' }] }) })).status).toBe(200);
    for (const yaml of KINDS) expect((await t.json('/api/v1/workspaces/shop/documents', { method: 'POST', headers: ada.headers, body: JSON.stringify({ yaml }) })).status).toBe(201);
    expect((await t.json('/api/v1/workspaces/shop/boards/SHOP/views/flow', { method: 'PUT', headers: ada.headers, body: JSON.stringify({ name: 'Flow' }) })).status).toBe(200);
    expect((await t.json('/api/v1/queries/shop-open', { method: 'PUT', headers: bo.headers, body: JSON.stringify({ name: 'Open', query: 'kind: SHOP state: open', space: 'shop' }) })).status).toBe(201);
    const shop = async () => (await t.ctx.db.query<{ id: string; slug: string; settings: Record<string, unknown> }>("select id, slug, settings from workspaces where slug = 'shop'"))[0]!;
    const space = await shop();
    const before = await unusedSetup(t.ctx.db, ada.principal.orgId, space, 90, new Date(Date.now() + 200 * 86_400_000));
    expect(before.lines.filter((l) => l.what !== 'stage').map((l) => [l.what, l.name, l.remove])).toEqual([
      ['board view', 'Flow', { boardView: 'flow', place: 'shop/shop-work' }],
      ['saved query', 'Open', { savedQuery: 'shop-open' }],
    ]);

    // The program's agent proposes the clean-up; the proposal names each change as a line.
    const made = await put(t.ctx, bo.principal, { kind: 'PROP', title: 'Clean up the setup of shop nobody used', body: CLEANUP, owner: 'ada@example.com' }, 'cleanup-1');
    const read = await t.json(`/api/v1/text/read?address=${encodeURIComponent(`${made.key}#diff`)}`, { headers: ada.headers });
    expect(String(read.body['text'])).toContain('c2  shop: stops sharing the saved query shop-open (Open); bo@example.com keeps it as their own');

    // Only a lead lands it: the author is refused, and the space's owner, who owns the proposal, accepts.
    const notHers = await runAction(t.ctx, bo.principal, { item: made.key, accept: true }).then(() => undefined, (e: unknown) => e as Error);
    expect(notHers?.message).toBeDefined();
    expect(await sharedIn(t.ctx.db, ada.principal.orgId, space.id, 'shop-open')).toBeDefined();
    await runAction(t.ctx, ada.principal, { item: made.key, accept: true });
    expect((await t.json('/api/v1/workspaces/shop/boards/SHOP', { headers: ada.headers })).body['views']).toEqual([]);
    expect(await sharedIn(t.ctx.db, ada.principal.orgId, space.id, 'shop-open')).toBeUndefined();
    expect((await t.json('/api/v1/queries/shop-open', { headers: bo.headers })).status).toBe(200);
    const after = await unusedSetup(t.ctx.db, ada.principal.orgId, await shop(), 90, new Date(Date.now() + 200 * 86_400_000));
    expect(after.lines.filter((l) => l.what !== 'stage')).toEqual([]);
  });
});
