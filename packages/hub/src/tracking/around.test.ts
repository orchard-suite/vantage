import { expect, test } from 'bun:test';
import { agent } from '../mcp/testing.ts';
import { world } from '../testing.ts';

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
const shop = world(async (t) => {
  const me = await t.bearer('author');
  const hub = await agent(t, me.headers);
  expect(await hub.call('vantage_write', { writes: [{ address: '~/shop-work', text: KIND }] })).toContain('saved');
  await hub.call('vantage_write', { writes: [{ address: 'SW', text: item('Ship the basket') }] });
  await hub.call('vantage_write', { writes: [{ address: 'SW', text: item('Cache the price list', 'parent: AUTH-1\n') }] });
  await hub.call('vantage_write', { writes: [{ address: 'SW', text: item('Draw the basket', 'parent: AUTH-1\n') }] });
  await hub.call('vantage_write', { writes: [{ address: 'SW', text: item('Warm the cache', 'parent: AUTH-2\nlabels: { type: task }\n') }] });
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
  return { me };
});

test('around: is the items, their parents, their parts, and the waits into and out of them, narrowed by the rest of the query; a key it cannot read is refused', async () => {
  const t = await shop();
  const answer = (q: string) => t.json(`/api/v1/items?query=${encodeURIComponent(q)}`, { headers: t.made.me.headers });
  const keys = async (q: string): Promise<string[]> => ((await answer(q)).body['rows'] as { key: string }[]).map((r) => r.key).sort();
  expect(await keys('around: AUTH-2')).toEqual(['AUTH-1', 'AUTH-2', 'AUTH-3', 'AUTH-4', 'AUTH-5', 'AUTH-6']);
  expect(await keys('around: auth-6')).toEqual(['AUTH-2', 'AUTH-3', 'AUTH-6']);
  expect(await keys('around: AUTH-5,AUTH-7')).toEqual(['AUTH-4', 'AUTH-5', 'AUTH-7']);
  expect(await keys('around: AUTH-2 -key: AUTH-1')).toEqual(['AUTH-2', 'AUTH-3', 'AUTH-4', 'AUTH-5', 'AUTH-6']);
  expect((await answer('around: AUTH-99')).status).toBe(404);
});
