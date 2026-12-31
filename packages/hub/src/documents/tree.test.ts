import { describe, expect, test } from 'bun:test';
import { world } from '../testing.ts';
import { agent } from '../mcp/testing.ts';
import type { SpaceRow } from './tree.ts';
import type { TreeNode } from './tree-model.ts';

const PAGE = (title: string) => `title: ${title}\nviews:\n  - id: page\n    kind: doc\n    title: ${title}\n    text: Words.\n`;

/** Ada's own space with four pages at its top. */
const shop = world(async (t) => {
  const me = (await t.bearer('ada')).headers;
  const other = (await t.bearer('grace')).headers;
  const a = await agent(t, me);
  const home = ((await t.json('/api/v1/workspaces', { headers: me })).body['workspaces'] as { slug: string }[])[0]!.slug;
  for (const slug of ['a', 'b', 'c', 'd']) await a.call('vantage_write', { writes: [{ address: `${home}/${slug}`, text: PAGE(slug.toUpperCase()) }] });
  return { me, other, home };
});

async function setup() {
  const t = await shop();
  const { me, home } = t.made;
  const nodes = async (): Promise<TreeNode<SpaceRow>[]> => (await t.json(`/api/v1/workspaces/${home}/tree`, { headers: me })).body['nodes'] as TreeNode<SpaceRow>[];
  /** The tree as `A Plans(B C) D`. */
  const line = (ns: readonly TreeNode<SpaceRow>[]): string => ns.map((n) => (n.children ? `${n.name}(${line(n.children)})` : n.name)).join(' ');
  const shows = async (): Promise<string> => line(await nodes());
  const key = async (name: string): Promise<string> => {
    const all = (ns: readonly TreeNode<SpaceRow>[]): TreeNode<SpaceRow>[] => ns.flatMap((n) => [n, ...all(n.children ?? [])]);
    const named = all(await nodes()).filter((n) => n.name === name);
    return (named.find((n) => n.key.startsWith('document:')) ?? named[0])!.key;
  };
  const move = async (thing: string, into: string | null, before: string | null = null, headers = me) => t.json(`/api/v1/workspaces/${home}/tree/move`, { method: 'POST', headers, body: JSON.stringify({ thing: await key(thing), into: into && (await key(into)), before: before && (await key(before)) }) });
  const folder = async (name: string, parent?: string): Promise<void> => void (await t.json(`/api/v1/workspaces/${home}/folders`, { method: 'POST', headers: me, body: JSON.stringify({ name, ...(parent ? { parent: (await key(parent)).slice('folder:'.length) } : {}) }) }));
  return { t, a: await agent(t, me), home, shows, move, folder, nodes };
}

describe("a space's tree keeps the order people give it (VAN-3046)", () => {
  test('a move files at any depth and in place, keeps the address, and refuses a folder into itself or a reader who only looks', async () => {
    const { t, home, shows, move, folder } = await setup();
    await move('D', null, 'A');
    expect(await shows()).toBe('D A B C');
    await folder('Plans');
    await folder('Year', 'Plans');
    await folder('Week', 'Year');
    await move('Plans', null, 'B');
    await move('C', 'Week');
    await move('A', 'Week', 'C');
    expect(await shows()).toBe('D Plans(Year(Week(A C))) B');
    expect((await t.json(`/api/v1/workspaces/${home}/documents/a`, { headers: t.made.me })).status).toBe(200);
    expect((await move('Plans', 'Week')).status).toBe(400);
    expect((await move('B', null, null, t.made.other)).status).toBe(403);
    // A folder taken away leaves what it held at the end of the top.
    const plans = (await t.json(`/api/v1/workspaces/${home}/folders`, { headers: t.made.me })).body['folders'] as { id: string; name: string }[];
    await t.app.request(`/api/v1/workspaces/${home}/folders/${plans.find((f) => f.name === 'Plans')!.id}`, { method: 'DELETE', headers: t.made.me });
    expect(await shows()).toBe('D B A C');
  });

  test('a page dropped on a page nests under it, in the place the page had, and a second one joins the same folder', async () => {
    const { shows, move } = await setup();
    const into = async (thing: string, page: string) => move(thing, page);
    await into('D', 'B');
    expect(await shows()).toBe('A B(B D) C');
    await into('C', 'B');
    expect(await shows()).toBe('A B(B D C)');
  });

  test('an agent orders things in a plan and reads that order back, and undo gives back every place', async () => {
    const { a, home, shows, move } = await setup();
    await move('D', null, 'A');
    const done = await a.call('vantage_move', { plan: [{ thing: `${home}/a`, folder: 'Plans' }, { thing: `${home}/c`, folder: 'Plans', before: 'a' }] });
    await a.call('vantage_move', { plan: [{ thing: home, from: 'Plans', before: 'd' }] });
    expect(await shows()).toBe('Plans(C A) D B');
    const last = await a.call('vantage_move', { plan: [{ thing: `${home}/b`, before: 'd' }, { thing: `${home}/d`, before: 'Plans' }] });
    expect(await shows()).toBe('D Plans(C A) B');
    // An agent's outline lists them in the same order.
    expect([...(await a.call('vantage_outline', { address: home })).matchAll(new RegExp(`^  ${home}/([abcd]) `, 'gm'))].map((m) => m[1]).join(' ')).toBe('d c a b');
    await a.call('vantage_move', { undo: /reorganization (\S+) moved/.exec(last)![1]! });
    expect(await shows()).toBe('Plans(C A) D B');
    await a.call('vantage_move', { undo: /reorganization (\S+) moved/.exec(done)![1]! });
    expect(await shows()).toBe('D A B C');
    expect((await a.attempt('vantage_move', { plan: [{ thing: `${home}/a`, before: 'nowhere' }] })).isError).toBe(true);
  });
});
