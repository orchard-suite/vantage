import { describe, expect, test } from 'bun:test';
import { agent } from '../mcp/testing.ts';
import { itemPage, pageModel, testApp } from '../testing.ts';

const KIND = `title: Shop work
kind:
  prefix: SW
  name: Shop work
  base: work-item
  parts: [SW]
views: []
`;

const item = (title: string, more = ''): string => `---\ntitle: ${title}\n${more}---\n\n${title} body.\n`;

/** AUTH-1 is the outcome; AUTH-2 and AUTH-3 are its parts, AUTH-4 is a part of AUTH-2; AUTH-3 waits on AUTH-2; AUTH-5 relates to AUTH-1. */
async function seeded() {
  const t = await testApp();
  const me = await t.bearer('author');
  const hub = await agent(t, me.headers);
  expect(await hub.call('vantage_write', { writes: [{ address: '~/shop-work', text: KIND }] })).toContain('saved');
  await hub.call('vantage_write', { writes: [{ address: 'SW', text: item('Ship the basket') }] });
  await hub.call('vantage_write', { writes: [{ address: 'SW', text: item('Cache the price list', 'parent: AUTH-1\n') }] });
  await hub.call('vantage_write', { writes: [{ address: 'SW', text: item('Draw the basket', 'parent: AUTH-1\n') }] });
  await hub.call('vantage_write', { writes: [{ address: 'SW', text: item('Warm the cache', 'parent: AUTH-2\n') }] });
  await hub.call('vantage_write', { writes: [{ address: 'SW', text: item('Price the basket') }] });
  await hub.call('vantage_tool', { tool: 'vantage_item', arguments: { actions: [{ item: 'AUTH-3', link: { rel: 'waits-on', target: 'AUTH-2' } }, { item: 'AUTH-5', link: { rel: 'relates', target: 'AUTH-1' } }, { item: 'AUTH-2', move: 'doing' }] } });
  const keys = async (q: string): Promise<string[]> => ((await t.json(`/api/v1/items?query=${encodeURIComponent(q)}`, { headers: me.headers })).body['rows'] as { key: string }[]).map((r) => r.key).sort();
  return { t, me, hub, keys };
}

describe("an item's place among the others (VAN-5011)", () => {
  test('under: is the item and every item below it, at any depth', async () => {
    const { keys } = await seeded();
    expect(await keys('under: AUTH-1')).toEqual(['AUTH-1', 'AUTH-2', 'AUTH-3', 'AUTH-4']);
    expect(await keys('under: auth-2')).toEqual(['AUTH-2', 'AUTH-4']);
    expect(await keys('under: AUTH-1 -key: AUTH-1')).toEqual(['AUTH-2', 'AUTH-3', 'AUTH-4']);
  });

  test("an agent's card lists the parents, the parts, and the links both ways, each with its link, and #parts reads them all", async () => {
    const { hub } = await seeded();
    const outcome = await hub.call('vantage_read', { addresses: ['AUTH-1'] });
    expect(outcome).toMatch(/parts:\n {2}- AUTH-2 Cache the price list; [^;]+; owner [^;]+; [^;]+; https?:\S+\/work\/AUTH-2\n {2}- AUTH-3 Draw the basket;/);
    expect(outcome).toMatch(/links:\n {2}relates to:\n {4}- AUTH-5 Price the basket https?:\S+\/work\/AUTH-5/);
    const part = await hub.call('vantage_read', { addresses: ['AUTH-4'] });
    expect(part).toMatch(/parents:\n {2}- AUTH-1 Ship the basket https?:\S+\n {2}- AUTH-2 Cache the price list https?:\S+/);
    const waiting = await hub.call('vantage_read', { addresses: ['AUTH-2'] });
    expect(waiting).toMatch(/frees:\n {4}- AUTH-3 Draw the basket/);
    const all = await hub.call('vantage_read', { addresses: ['AUTH-1#parts'] });
    expect(all).toContain('AUTH-1 parts: 2, 0 done');
    const links = await hub.call('vantage_read', { addresses: ['AUTH-3#links'] });
    expect(links).toContain('Waits on:\n  AUTH-2 Cache the price list');
  });

  test('a card read back and written unchanged changes nothing', async () => {
    const { hub } = await seeded();
    const text = (await hub.call('vantage_read', { addresses: ['AUTH-1'] })).replace(/^===.*\n/, '');
    expect(await hub.call('vantage_write', { writes: [{ address: 'AUTH-1', text }] })).toContain('unchanged: AUTH-1');
  });

  test("the item's page shows the chain, the parts, the links, and its plan opens over its subtree", async () => {
    const { t, me } = await seeded();
    const slug = ((await t.json('/api/v1/workspaces', { headers: me.headers })).body['workspaces'] as { slug: string }[])[0]!.slug;
    const part = (await itemPage(t, `/w/${slug}/work/AUTH-4`, me.headers)).partOf;
    expect([...(part?.above ?? []).map((x) => x.key), part?.parent.key]).toEqual(['AUTH-1', 'AUTH-2']);
    const outcome = await itemPage(t, `/w/${slug}/work/AUTH-1`, me.headers);
    expect([outcome.parts?.done, outcome.parts?.total]).toEqual([0, 2]);
    expect(outcome.links?.groups.map((g) => g.label)).toContain('Relates to');
    // The work it waits on and frees names each item's state (VAN-5044).
    const frees = (await itemPage(t, `/w/${slug}/work/AUTH-2`, me.headers)).links?.groups.find((g) => g.label === 'Frees');
    expect(frees?.targets.map((x) => [x.text, x.state?.text])).toEqual([['AUTH-3', 'Open']]);
    expect(outcome.plan).toBe(`/w/${slug}/work/AUTH-1/plan`);
    const plan = await pageModel(t, `/w/${slug}/work/AUTH-1/plan`, me.headers, 'plan');
    expect(plan.view.mount.query['query']).toBe('under: AUTH-1');
    expect([plan.view.self, plan.view.up, plan.crumbs?.at(-1)?.label]).toEqual([`/w/${slug}/work/AUTH-1`, undefined, 'Plan']);
  });
});
