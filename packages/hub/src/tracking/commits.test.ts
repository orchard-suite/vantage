import { describe, expect, test } from 'bun:test';
import { world } from '../testing.ts';
import { createWorker } from '../worker/loop.ts';
import { findItem } from './access.ts';
import { get } from './read.ts';
import { hold, move, put, release } from './write.ts';
import { reworkUnheld } from './rework-passes.ts';

const WORK = `title: Shop work
kind: { prefix: SW, name: Shop work, base: work-item }
views: []
`;
const PLAN = `title: Platform roadmap
kind: { prefix: PLAN, name: Platform roadmap, base: roadmap-item, parts: [SW] }
views: []
`;

const sha = (c: string): string => c.repeat(40);
const commit = (c: string, at: string, work: string[]) => ({ sha: sha(c), at, title: `change ${c}`, files: [{ path: `src/${c}.ts` }], work });

const base = world(async (t) => {
  const me = await t.bearer('author', { admin: true });
  const ws = ((await t.json('/api/v1/workspaces', { headers: me.headers })).body['workspaces'] as { slug: string }[])[0]!;
  for (const yaml of [WORK, PLAN]) expect((await t.json(`/api/v1/workspaces/${ws.slug}/documents`, { method: 'POST', headers: me.headers, body: JSON.stringify({ yaml }) })).status).toBe(201);
  const created = await t.json(`/api/v1/workspaces/${ws.slug}/connectors`, { method: 'POST', headers: me.headers, body: JSON.stringify({ name: 'Shop code', slug: 'shop-code', connector: 'push', clientId: 'c-git' }) });
  const sourceId = created.body['id'] as string;
  const push = async (commits: unknown[]): Promise<void> => {
    const res = await t.json(`/api/v1/connector/${sourceId}/batches`, { method: 'POST', headers: await t.connector('c-git'), body: JSON.stringify({ partial: true, entities: [], changes: [{ repository: 'gitlab.example.com/acme/platform/shop', branch: 'main', head: (commits.at(-1) as { sha: string }).sha, commits }] }) });
    expect(res.status).toBe(202);
    await createWorker(t.ctx).drain();
  };
  return { me, sourceId };
});

async function seeded() {
  const t = await base();
  const { me, sourceId } = t.made;
  const push = async (commits: unknown[]): Promise<void> => {
    const res = await t.json(`/api/v1/connector/${sourceId}/batches`, { method: 'POST', headers: await t.connector('c-git'), body: JSON.stringify({ partial: true, entities: [], changes: [{ repository: 'gitlab.example.com/acme/platform/shop', branch: 'main', head: (commits.at(-1) as { sha: string }).sha, commits }] }) });
    expect(res.status).toBe(202);
    await createWorker(t.ctx).drain();
  };
  return { t, me, p: me.principal, push, sourceId };
}

describe('a commit names its item, and the hub links it as proof', () => {
  test('a commit that names a key the item held before its space renamed its code links to the item (VAN-3144)', async () => {
    const { t, me, p, push } = await seeded();
    const send = (method: string, path: string, body: unknown) => t.json(path, { method, headers: me.headers, body: JSON.stringify(body) });
    expect((await send('POST', '/api/v1/workspaces', { name: 'Shop' })).status).toBe(201);
    expect((await send('POST', '/api/v1/workspaces/shop/documents', { yaml: 'title: Stock\nkind: { name: Stock, base: work-item }\nviews: []\n' })).status).toBe(201);
    expect((await put(t.ctx, p, { kind: 'shop/stock', title: 'Count the stock' }, 's1')).key).toBe('SHOP-1');
    expect((await send('PUT', '/api/v1/workspaces/shop/code', { code: 'STORE' })).status).toBe(200);
    await push([commit('c', '2026-11-03T10:00:00Z', ['SHOP-1'])]);
    const item = (await findItem(t.ctx, p, 'STORE-1')).item;
    expect(item.links.filter((l) => l.rel === 'proof').map((l) => l.target)).toEqual([`commit:gitlab.example.com/acme/platform/shop@${sha('c')}@2026-11-03T10:00:00Z`]);
  });

  test('a Work trailer links the commit once, with its repository, hash, and time, as work that landed: the item rests, started and under way for nobody (VAN-3136, VAN-3164)', async () => {
    const { t, p, push } = await seeded();
    await put(t.ctx, p, { kind: 'PLAN', title: 'Prices answer from a cache' }, 'r1');
    const first = commit('a', '2026-11-01T10:00:00Z', ['AUTH-1']);
    await push([first]);
    let plan = (await findItem(t.ctx, p, 'AUTH-1')).item;
    expect(plan.state).toBe('resting');
    expect(plan.links.filter((l) => l.rel === 'proof').map((l) => l.target)).toEqual([`commit:gitlab.example.com/acme/platform/shop@${sha('a')}@2026-11-01T10:00:00Z`]);
    const [card] = await get(t.ctx, p, ['AUTH-1']);
    if (!card || !('card' in card)) throw new Error('no card');
    expect(card.card.proof).toBe('1 commit landed; newest 2026-11-01');

    // The connector reads the same commit again on its next run, beside a new one: only the new one is linked.
    await push([first, commit('b', '2026-11-02T10:00:00Z', ['AUTH-1'])]);
    plan = (await findItem(t.ctx, p, 'AUTH-1')).item;
    expect(plan.links.filter((l) => l.rel === 'proof')).toHaveLength(2);
    const linked = await t.ctx.db.query<{ actor_kind: string }>("select e.actor_kind from item_events e join items i on i.id = e.item_id where i.key = 'AUTH-1' and e.type = 'linked'");
    expect(linked.map((e) => e.actor_kind)).toEqual(['system', 'system']);

    // Someone on it puts it under way; when they let go it rests, keeping its commits.
    await hold(t.ctx, p, 'AUTH-1', 'me', 'h1');
    expect((await findItem(t.ctx, p, 'AUTH-1')).item.state).toBe('building');
    await release(t.ctx, p, 'AUTH-1', 'me', 'x1');
    plan = (await findItem(t.ctx, p, 'AUTH-1')).item;
    expect(plan.state).toBe('resting');
    expect(plan.began).not.toBeNull();
    expect(plan.links.filter((l) => l.rel === 'proof')).toHaveLength(2);
    await t.ctx.db.close();
  });

  test('a worker of a new release moves work an older rule left not started with a commit landed to rest, and leaves work set aside (VAN-3164)', async () => {
    const { t, p, push } = await seeded();
    await put(t.ctx, p, { kind: 'PLAN', title: 'Prices answer from a cache' }, 'r1');
    await put(t.ctx, p, { kind: 'PLAN', title: 'Retire the old API' }, 'r2');
    await push([commit('a', '2026-11-01T10:00:00Z', ['AUTH-1', 'AUTH-2'])]);
    // AUTH-1 stands where an older release left landed work: planned.
    await t.ctx.db.query("update item_rows set state = 'planned', class = 'not-started' where key = 'AUTH-1'");
    await move(t.ctx, p, 'AUTH-2', { to: 'aside', note: 'Waits on the vendor.' }, 'a2');
    expect((await findItem(t.ctx, p, 'AUTH-1')).item.state).toBe('planned');
    expect(await reworkUnheld(t.ctx)).toBe(1);
    expect((await findItem(t.ctx, p, 'AUTH-1')).item.state).toBe('resting');
    expect((await findItem(t.ctx, p, 'AUTH-2')).item.state).toBe('aside');
    await t.ctx.db.close();
  });

  test('a key no item has is reported on the run, never guessed', async () => {
    const { t, push, sourceId } = await seeded();
    await push([commit('c', '2026-11-03T10:00:00Z', ['PLAN-9'])]);
    const runs = await t.ctx.db.query<{ warnings: string[] }>('select warnings from source_runs where source_id = $1', [sourceId]);
    expect(runs.flatMap((r) => r.warnings)).toContain(`commit gitlab.example.com/acme/platform/shop@${sha('c').slice(0, 8)} names PLAN-9, which no item has`);
    expect(Number((await t.ctx.db.query<{ n: number }>("select count(*)::int as n from item_events where type = 'linked'"))[0]!.n)).toBe(0);
    await t.ctx.db.close();
  });

  test('a parent reads its parts: a part someone works puts it under way, a commit alone does not, and commits never hold back a finished roadmap item', async () => {
    const { t, p, push } = await seeded();
    await put(t.ctx, p, { kind: 'PLAN', title: 'Prices answer from a cache' }, 'r1');
    await put(t.ctx, p, { kind: 'SW', title: 'Cache the price list', parent: 'AUTH-1' }, 'w1');
    await push([commit('d', '2026-11-04T10:00:00Z', ['AUTH-2'])]);
    expect((await findItem(t.ctx, p, 'AUTH-2')).item.state).toBe('open');
    expect((await findItem(t.ctx, p, 'AUTH-1')).item.state).toBe('planned');

    await move(t.ctx, p, 'AUTH-2', { to: 'doing' }, 'm1');
    expect((await findItem(t.ctx, p, 'AUTH-2')).item.holders).toHaveLength(1);
    expect((await findItem(t.ctx, p, 'AUTH-1')).item.state).toBe('building');
    await move(t.ctx, p, 'AUTH-2', { to: 'done' }, 'm2');
    expect((await findItem(t.ctx, p, 'AUTH-1')).item.state).toBe('shipped');
    await t.ctx.db.close();
  });
});
