/** Shipped code under a box makes approved work on it stale (VAN-0007): read from evidence ties and box links, never from a model. */
import { describe, expect, test } from 'bun:test';
import { world } from '../testing.ts';
import { createWorker } from '../worker/loop.ts';
import { find } from './read.ts';
import { itemPart } from '../text/items.ts';
import { holds } from './recheck.ts';
import { SHAPED, TEAM } from './footing-kit.ts';
import { link, move, put } from './write.ts';


const SHOP = `title: Shop
nodes:
  - id: backend
    name: Backend
    type: group
    children:
      - name: Shop API
        type: api
  - name: Orders DB
    type: database
views:
  - { id: context, title: Context, question: What runs the shop? }
docs: { kind: system, repository: github.com/acme/shop, audience: engineers on call }
evidence:
  - { to: backend, files: [src/], commit: aaa1111 }
  - { to: orders-db, files: [db/], commit: aaa1111 }
`;

const commit = (sha: string, path: string, work: string[], tag: string, at: string) => ({ sha, title: `change ${sha}`, files: [{ path }], work, release: { tag, at } });

/** AUTH-2 and AUTH-3 approved to change the Shop API, AUTH-4 to change the Orders DB. */
const base = world(async (t) => {
  const me = await t.bearer('author', { admin: true });
  const ws = ((await t.json('/api/v1/workspaces', { headers: me.headers })).body['workspaces'] as { slug: string }[])[0]!.slug;
  for (const yaml of [SHOP, TEAM]) expect((await t.json(`/api/v1/workspaces/${ws}/documents`, { method: 'POST', headers: me.headers, body: JSON.stringify({ yaml }) })).status).toBe(201);
  const p = me.principal;
  await put(t.ctx, p, { kind: 'TW', title: 'The shop answers fast', owner: 'me' }, 'p0');
  const work: [string, string][] = [['Cache the prices', 'shop-api'], ['Retry a charge', 'shop-api'], ['Index the orders', 'orders-db']];
  for (const [i, [title, box]] of work.entries()) {
    const key = (await put(t.ctx, p, { kind: 'TW', title, owner: 'me', parent: 'AUTH-1', labels: { size: 'small' }, body: SHAPED }, `p${i + 1}`)).key;
    await link(t.ctx, p, key, { rel: 'changes', target: `${ws}/shop#${box}` }, `l${i}`);
    await move(t.ctx, p, key, { to: 'shaping' }, `s${i}`);
    await move(t.ctx, p, key, { to: 'ready' }, `r${i}`);
  }
  const source = (await t.json(`/api/v1/workspaces/${ws}/connectors`, { method: 'POST', headers: me.headers, body: JSON.stringify({ name: 'Shop code', slug: 'shop-code', connector: 'push', clientId: 'c-git' }) })).body['id'] as string;
  const push = async (commits: unknown[]) => {
    const r = await t.json(`/api/v1/connector/${source}/batches`, { method: 'POST', headers: await t.connector('c-git'), body: JSON.stringify({ partial: true, entities: [], changes: [{ repository: 'github.com/acme/shop', branch: 'main', head: 'fff9999', commits }] }) });
    expect(r.status).toBe(202);
    await createWorker(t.ctx).drain();
  };
  return { p, source };
});

async function seeded() {
  const t = await base();
  const { p, source } = t.made;
  const push = async (commits: unknown[]) => {
    const r = await t.json(`/api/v1/connector/${source}/batches`, { method: 'POST', headers: await t.connector('c-git'), body: JSON.stringify({ partial: true, entities: [], changes: [{ repository: 'github.com/acme/shop', branch: 'main', head: 'fff9999', commits }] }) });
    expect(r.status).toBe(202);
    await createWorker(t.ctx).drain();
  };
  const stale = async () => (await find(t.ctx, p, { kinds: ['TW'], fact: 'stale' })).rows.map((r) => r.key);
  return { t, p, push, stale };
}

describe('code shipped under a box', () => {
  test("makes approved work on the box stale and names what shipped; the shipping item's own commits never shake it", async () => {
    const { t, p, push, stale } = await seeded();
    const later = new Date(Date.now() + 60_000).toISOString();
    await push([commit('bbb2222', 'src/api/charge.ts', ['AUTH-3'], 'v1.4.0', later)]);
    expect(await stale()).toEqual(['AUTH-2']);
    const footing = (await itemPart(t.ctx, p, 'AUTH-2', 'footing'))!;
    expect(footing).toContain('github.com/acme/shop@v1.4.0 shipped code under');
    expect(footing).toMatch(/shop box shop-api with AUTH-3/);
  });

  test('a release before the approval, a file no tie names, or one with no release moves nothing', async () => {
    const { push, stale } = await seeded();
    await push([
      commit('bbb2222', 'src/api/charge.ts', ['TW-9'], 'v1.3.0', '2020-01-01T00:00:00Z'),
      commit('ccc3333', 'README.md', ['TW-9'], 'v1.4.0', new Date(Date.now() + 60_000).toISOString()),
      { sha: 'ddd4444', title: 'not released', files: [{ path: 'db/schema.sql' }], work: ['TW-9'] },
    ]);
    expect(await stale()).toEqual([]);
  });

  test('a verdict that it still holds judges the release, and the next release shakes it again', async () => {
    const { t, p, push, stale } = await seeded();
    await push([commit('bbb2222', 'db/schema.sql', [], 'v1.4.0', new Date(Date.now() + 60_000).toISOString())]);
    expect(await stale()).toEqual(['AUTH-4']);
    expect((await itemPart(t.ctx, p, 'AUTH-4', 'footing'))!).toContain('box orders-db with commit bbb2222');
    expect((await holds(t.ctx, p, 'AUTH-4', { change: 'github.com/acme/shop@v1.4.0', version: 'github.com/acme/shop@v1.4.0', note: 'The index is unchanged.' }, 'h1')).line).toContain('AUTH-4 still holds: judged github.com/acme/shop@v1.4.0');
    expect(await stale()).toEqual([]);
    await push([commit('ccc3333', 'db/orders.sql', [], 'v1.5.0', new Date(Date.now() + 120_000).toISOString())]);
    expect(await stale()).toEqual(['AUTH-4']);
  });
});
