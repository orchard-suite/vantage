import { describe, expect, test } from 'bun:test';
import { agent } from '../mcp/testing.ts';
import { pageModel, testApp } from '../testing.ts';

const KIND = `title: Shop work
kind:
  prefix: SW
  name: Shop work
  base: work-item
  parts: [SW]
views: []
`;

const item = (title: string, more = ''): string => `---\ntitle: ${title}\n${more}---\n\n${title} body.\n`;

/**
 * AUTH-1 is the outcome, with parts AUTH-2 and AUTH-3; AUTH-4 is a part of AUTH-2.
 * AUTH-4 waits on AUTH-5, AUTH-3 waits on AUTH-2, AUTH-6 waits on AUTH-3, and AUTH-7 only relates to AUTH-2.
 */
async function seeded() {
  const t = await testApp();
  const me = await t.bearer('author');
  const hub = await agent(t, me.headers);
  expect(await hub.call('vantage_write', { writes: [{ address: '~/shop-work', text: KIND }] })).toContain('saved');
  await hub.call('vantage_write', { writes: [{ address: 'SW', text: item('Ship the basket') }] });
  await hub.call('vantage_write', { writes: [{ address: 'SW', text: item('Cache the price list', 'parent: AUTH-1\n') }] });
  await hub.call('vantage_write', { writes: [{ address: 'SW', text: item('Draw the basket', 'parent: AUTH-1\n') }] });
  await hub.call('vantage_write', { writes: [{ address: 'SW', text: item('Warm the cache', 'parent: AUTH-2\n') }] });
  await hub.call('vantage_write', { writes: [{ address: 'SW', text: item('Read the price feed') }] });
  await hub.call('vantage_write', { writes: [{ address: 'SW', text: item('Show the basket total') }] });
  await hub.call('vantage_write', { writes: [{ address: 'SW', text: item('Price the basket') }] });
  await hub.call('vantage_tool', {
    tool: 'vantage_item',
    arguments: {
      actions: [
        { item: 'AUTH-4', link: { rel: 'waits-on', target: 'AUTH-5' } },
        { item: 'AUTH-3', link: { rel: 'waits-on', target: 'AUTH-2' } },
        { item: 'AUTH-6', link: { rel: 'waits-on', target: 'AUTH-3' } },
        { item: 'AUTH-7', link: { rel: 'relates', target: 'AUTH-2' } },
      ],
    },
  });
  const answer = (q: string) => t.json(`/api/v1/items?query=${encodeURIComponent(q)}`, { headers: me.headers });
  const keys = async (q: string): Promise<string[]> => ((await answer(q)).body['rows'] as { key: string }[]).map((r) => r.key).sort();
  return { t, me, hub, keys, answer };
}

describe('the work around some items', () => {
  test('around: is the items, their parents, their parts, and the waits into and out of them', async () => {
    const { keys } = await seeded();
    expect(await keys('around: AUTH-2')).toEqual(['AUTH-1', 'AUTH-2', 'AUTH-3', 'AUTH-4', 'AUTH-5', 'AUTH-6']);
    expect(await keys('around: auth-6')).toEqual(['AUTH-2', 'AUTH-3', 'AUTH-6']);
    expect(await keys('around: AUTH-5,AUTH-7')).toEqual(['AUTH-4', 'AUTH-5', 'AUTH-7']);
  });

  test('around: narrows with the rest of the query', async () => {
    const { keys } = await seeded();
    expect(await keys('around: AUTH-2 -key: AUTH-1')).toEqual(['AUTH-2', 'AUTH-3', 'AUTH-4', 'AUTH-5', 'AUTH-6']);
  });

  test('around: refuses a key it cannot read', async () => {
    const { answer } = await seeded();
    expect((await answer('around: AUTH-99')).status).toBe(404);
  });

  test('a saved query of the work around some items opens on the flow of its waits', async () => {
    const { t, me, hub } = await seeded();
    expect(await hub.call('vantage_write', { writes: [{ address: 'queries/basket', text: '---\nname: Basket work\n---\n\naround: AUTH-2\n' }] })).toContain('saved');
    expect((await pageModel(t, '/queries/basket', me.headers, 'query')).view.mount.look).toBe('flow');
    expect((await pageModel(t, '/queries/basket?look=roadmap', me.headers, 'query')).view.mount.look).toBe('timeline');
  });

  test('a saved roadmap view draws the flow of the items its reader may see', async () => {
    const { hub } = await seeded();
    await hub.call('vantage_write', { writes: [{ address: 'queries/basket', text: '---\nname: Basket work\n---\n\naround: AUTH-2\n' }] });
    const saved = await hub.call('vantage_write', { writes: [{ address: '~/basket-plan', text: 'title: Basket plan\nviews:\n  - id: here\n    kind: roadmap\n    title: Basket work\n    look: flow\n    query: "saved: basket"\n' }] });
    const doc = `${/saved (\S+)\/basket-plan version/.exec(saved)![1]!}/basket-plan`;
    const r = await hub.client.callTool({ name: 'vantage_render', arguments: { address: doc, format: 'svg' } });
    expect(r.isError).not.toBe(true);
    const svg = (r.content as { type: string; resource?: { text?: string } }[]).find((c) => c.type === 'resource')!.resource!.text!;
    expect(svg).toContain('data-look="flow"');
    for (const key of ['AUTH-2', 'AUTH-3', 'AUTH-4', 'AUTH-5', 'AUTH-6']) expect(svg).toContain(`data-id="${key}"`);
    expect(svg).toContain('Next to move');
  });
});
