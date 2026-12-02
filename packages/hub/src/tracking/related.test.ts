import { describe, expect, test } from 'bun:test';
import { agent } from '../mcp/testing.ts';
import { testApp } from '../testing.ts';

const KIND = `title: Shop work
kind:
  prefix: SW
  name: Shop work
  base: work-item
  parts: [SW]
views: []
`;

const item = (title: string, more = ''): string => `---\ntitle: ${title}\n${more}---\n\n${title} body.\n`;

/** SW-1 is the outcome; SW-2 and SW-3 are its parts, SW-4 is a part of SW-2; SW-3 waits on SW-2; SW-5 relates to SW-1. */
async function seeded() {
  const t = await testApp();
  const me = await t.bearer('author');
  const hub = await agent(t, me.headers);
  expect(await hub.call('vantage_write', { writes: [{ address: '~/shop-work', text: KIND }] })).toContain('saved');
  await hub.call('vantage_write', { writes: [{ address: 'SW', text: item('Ship the basket') }] });
  await hub.call('vantage_write', { writes: [{ address: 'SW', text: item('Cache the price list', 'parent: SW-1\n') }] });
  await hub.call('vantage_write', { writes: [{ address: 'SW', text: item('Draw the basket', 'parent: SW-1\n') }] });
  await hub.call('vantage_write', { writes: [{ address: 'SW', text: item('Warm the cache', 'parent: SW-2\n') }] });
  await hub.call('vantage_write', { writes: [{ address: 'SW', text: item('Price the basket') }] });
  await hub.call('vantage_tool', { tool: 'vantage_item', arguments: { actions: [{ item: 'SW-3', link: { rel: 'waits-on', target: 'SW-2' } }, { item: 'SW-5', link: { rel: 'relates', target: 'SW-1' } }, { item: 'SW-2', move: 'doing' }] } });
  const keys = async (q: string): Promise<string[]> => ((await t.json(`/api/v1/items?query=${encodeURIComponent(q)}`, { headers: me.headers })).body['rows'] as { key: string }[]).map((r) => r.key).sort();
  return { t, me, hub, keys };
}

describe("an item's place among the others (VAN-5011)", () => {
  test('under: is the item and every item below it, at any depth', async () => {
    const { keys } = await seeded();
    expect(await keys('under: SW-1')).toEqual(['SW-1', 'SW-2', 'SW-3', 'SW-4']);
    expect(await keys('under: sw-2')).toEqual(['SW-2', 'SW-4']);
    expect(await keys('under: SW-1 -key: SW-1')).toEqual(['SW-2', 'SW-3', 'SW-4']);
  });

  test("an agent's card lists the parents, the parts, and the links both ways, each with its link, and #parts reads them all", async () => {
    const { hub } = await seeded();
    const outcome = await hub.call('vantage_read', { addresses: ['SW-1'] });
    expect(outcome).toMatch(/parts:\n {2}- SW-2 Cache the price list; [^;]+; owner [^;]+; [^;]+; https?:\S+\/work\/SW-2\n {2}- SW-3 Draw the basket;/);
    expect(outcome).toMatch(/links:\n {2}relates to:\n {4}- SW-5 Price the basket https?:\S+\/work\/SW-5/);
    const part = await hub.call('vantage_read', { addresses: ['SW-4'] });
    expect(part).toMatch(/parents:\n {2}- SW-1 Ship the basket https?:\S+\n {2}- SW-2 Cache the price list https?:\S+/);
    const waiting = await hub.call('vantage_read', { addresses: ['SW-2'] });
    expect(waiting).toMatch(/blocks:\n {4}- SW-3 Draw the basket/);
    const all = await hub.call('vantage_read', { addresses: ['SW-1#parts'] });
    expect(all).toContain('SW-1 parts: 2, 0 done');
    const links = await hub.call('vantage_read', { addresses: ['SW-3#links'] });
    expect(links).toContain('Waits on:\n  SW-2 Cache the price list');
  });

  test('a card read back and written unchanged changes nothing', async () => {
    const { hub } = await seeded();
    const text = (await hub.call('vantage_read', { addresses: ['SW-1'] })).replace(/^===.*\n/, '');
    expect(await hub.call('vantage_write', { writes: [{ address: 'SW-1', text }] })).toContain('unchanged: SW-1');
  });

  test("the item's page shows the chain, the parts, the links, and its plan opens over its subtree", async () => {
    const { t, me } = await seeded();
    const slug = ((await t.json('/api/v1/workspaces', { headers: me.headers })).body['workspaces'] as { slug: string }[])[0]!.slug;
    const page = await (await t.app.request(`/w/${slug}/work/SW-4`, { headers: me.headers })).text();
    expect(page).toMatch(/<span>Part of<\/span><a class="key"[^>]*>SW-1<\/a><svg[\s\S]*?<\/svg><a class="key"[^>]*>SW-2<\/a>/);
    const outcome = await (await t.app.request(`/w/${slug}/work/SW-1`, { headers: me.headers })).text();
    expect(outcome).toContain('aria-label="0 of 2 parts done"');
    expect(outcome).toContain('<h3>Relates to</h3>');
    expect(outcome).toContain('/work/SW-1/plan">Open in plan</a>');
    const plan = await (await t.app.request(`/w/${slug}/work/SW-1/plan`, { headers: me.headers })).text();
    expect(plan).toContain('data-query="{&quot;query&quot;:&quot;under: SW-1&quot;');
  });
});
