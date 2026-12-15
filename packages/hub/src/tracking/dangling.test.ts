import { describe, expect, test } from 'bun:test';
import { agent } from '../mcp/testing.ts';
import { world } from '../testing.ts';

const PLAN = `title: Platform roadmap
kind: { prefix: PLAN, name: Platform roadmap, base: roadmap-item }
views: []
`;
const SHOP = (boxes: readonly string[]): string => `title: Shop
nodes:
${boxes.map((id) => `  - { id: ${id}, name: ${id}, type: service }`).join('\n')}
views:
  - { id: context, title: Context, include: { tags: [] } }
`;

/** AUTH-1 retires the cache, changes the api, and names the queue's box, in a shop that holds all three. */
const base = world(async (t) => {
  const me = await t.bearer('author');
  const hub = await agent(t, me.headers);
  const ws = ((await t.json('/api/v1/workspaces', { headers: me.headers })).body['workspaces'] as { slug: string }[])[0]!.slug;
  expect(await hub.call('vantage_write', { writes: [{ address: `${ws}/plan`, text: PLAN }, { address: `${ws}/shop`, text: SHOP(['cache', 'api', 'queue']) }] })).toContain('saved');
  await hub.call('vantage_write', { writes: [{ address: 'PLAN', text: '---\ntitle: Retire the cache\n---\n\nBody.\n' }] });
  const links = [['retires', 'cache'], ['changes', 'api'], ['box', 'queue']] as const;
  expect(await hub.call('vantage_tool', { tool: 'vantage_item', arguments: { actions: links.map(([rel, id]) => ({ item: 'AUTH-1', link: { rel, target: `${ws}/shop#${id}` } })) } })).not.toContain('400');
  return { me, ws };
});

async function seeded() {
  const t = await base();
  const { me, ws } = t.made;
  const hub = await agent(t, me.headers);
  // A rewrite names the version it read, so this client reads the shop first.
  await hub.call('vantage_read', { addresses: [`${ws}/shop`] });
  return { t, hub, ws };
}

describe('a link to a box deleted since stays readable and removable', () => {
  test('the save that deletes the boxes names the items still linked to them, but not one that retires its box', async () => {
    const { hub, ws } = await seeded();
    const saved = await hub.call('vantage_write', { writes: [{ address: `${ws}/shop`, text: SHOP(['other']) }] });
    expect(saved).toContain('items still link to boxes or views this save took away');
    expect(saved).toContain('AUTH-1 box queue; AUTH-1 changes api.');
    expect(saved).not.toContain('retires cache');
  });

  test("the item's links mark each deleted box, and unlink takes each away without asking that the box exist", async () => {
    const { hub, ws } = await seeded();
    await hub.call('vantage_write', { writes: [{ address: `${ws}/shop`, text: SHOP(['api']) }] });
    const before = await hub.call('vantage_read', { addresses: ['AUTH-1#links'] });
    expect(before).toContain(`${ws}/shop#cache (box deleted)`);
    expect(before).toContain(`${ws}/shop#queue (box deleted)`);
    expect(before).not.toContain(`${ws}/shop#api (box deleted)`);
    const unlinked = await hub.call('vantage_tool', { tool: 'vantage_item', arguments: { actions: [{ item: 'AUTH-1', unlink: { rel: 'retires', target: `${ws}/shop#cache` } }, { item: 'AUTH-1', unlink: { rel: 'box', target: `${ws}/shop#queue` } }] } });
    expect(unlinked).toContain(`[AUTH-1 (Retire the cache)](http://hub.test/w/${ws}/work/AUTH-1) no longer retires ${ws}/shop#cache`);
    expect(unlinked).toContain(`AUTH-1 no longer box ${ws}/shop#queue`);
    const after = await hub.call('vantage_read', { addresses: ['AUTH-1#links'] });
    expect(after).not.toContain('deleted');
    expect(after).toContain(`${ws}/shop#api`);
  });

  test('unlinking a link the item does not hold changes nothing, whether or not its box exists', async () => {
    const { hub, ws } = await seeded();
    const answer = await hub.call('vantage_tool', { tool: 'vantage_item', arguments: { actions: [{ item: 'AUTH-1', unlink: { rel: 'retires', target: `${ws}/shop#api` } }, { item: 'AUTH-1', unlink: { rel: 'retires', target: `${ws}/shop#nowhere` } }] } });
    expect(answer).toContain(`unchanged: [AUTH-1 (Retire the cache)](http://hub.test/w/${ws}/work/AUTH-1) has no retires link to ${ws}/shop#api`);
    expect(answer).toContain(`unchanged: AUTH-1 has no retires link to ${ws}/shop#nowhere`);
  });
});
