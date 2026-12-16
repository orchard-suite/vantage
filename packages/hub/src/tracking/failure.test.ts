/** Failed delivery is evidence (VAN-3064): a deployment that failed on a stage's evidence sends the item back, marked failed with its link. */
import { describe, expect, test } from 'bun:test';
import { world } from '../testing.ts';
import { createWorker } from '../worker/loop.ts';
import { findItem } from './access.ts';
import { hold, move, put } from './write.ts';

const ROLL = `title: Shop roadmap
kind:
  prefix: SHOP
  name: Shop roadmap
  lifecycle: flow
views:
  - id: flow
    kind: lifecycle
    title: How shop work moves
    states:
      - { id: planned, text: Planned, class: not-started }
      - { id: building, text: Building, class: in-progress }
      - { id: delivery, text: In delivery, class: in-progress }
      - { id: test, text: In test, class: in-progress, evidence: [{ deployment: test }] }
      - { id: shipped, text: Shipped, class: done, evidence: [{ deployment: production }] }
    moves:
      - { from: planned, to: building, label: work starts, who: [proof] }
      - { from: building, to: planned, label: work stops, who: [proof] }
      - { from: building, to: delivery, label: report done, who: [author], needs: [note] }
      - { from: delivery, to: test, label: deployed to test, who: [proof] }
      - { from: test, to: shipped, label: shipped, who: [proof] }
`;
const SHOP = 'github.com/acme/shop';
const sha = (c: string): string => c.repeat(40);
/** A moment just after now, so a deployment lands after the move before it and before the move after it. */
const now = async (): Promise<string> => {
  await Bun.sleep(5);
  const at = new Date().toISOString();
  await Bun.sleep(5);
  return at;
};

const seed = world(async (t) => {
  const me = await t.bearer('author', { admin: true });
  const ws = ((await t.json('/api/v1/workspaces', { headers: me.headers })).body['workspaces'] as { slug: string }[])[0]!;
  expect((await t.json(`/api/v1/workspaces/${ws.slug}/documents`, { method: 'POST', headers: me.headers, body: JSON.stringify({ yaml: ROLL }) })).status).toBe(201);
  const git = await t.json(`/api/v1/workspaces/${ws.slug}/connectors`, { method: 'POST', headers: me.headers, body: JSON.stringify({ name: 'Shop code', slug: 'shop-code', connector: 'push', clientId: 'c-git' }) });
  const catalog = await t.json(`/api/v1/workspaces/${ws.slug}/connectors`, { method: 'POST', headers: me.headers, body: JSON.stringify({ name: 'Catalog', slug: 'catalog', connector: 'push', clientId: 'c-cat' }) });
  return { me, git: git.body['id'] as string, catalog: catalog.body['id'] as string };
});

describe('a failed deployment sends work back (VAN-3064)', () => {
  test('work waiting on the test tier goes back where it came from, marked failed with the run, and an older failure never sends it back again', async () => {
    const t = await seed();
    const { me, git, catalog } = t.made;
    const batch = async (source: string, client: string, body: Record<string, unknown>): Promise<void> => {
      expect((await t.json(`/api/v1/connector/${source}/batches`, { method: 'POST', headers: await t.connector(client), body: JSON.stringify({ partial: true, entities: [], ...body }) })).status).toBe(202);
      await createWorker(t.ctx).drain();
    };
    const item = async () => (await findItem(t.ctx, me.principal, 'AUTH-1')).item;
    await put(t.ctx, me.principal, { kind: 'SHOP', title: 'Checkout takes a gift card' }, 'p1');
    await hold(t.ctx, me.principal, 'AUTH-1', undefined, 'h1');
    await batch(git, 'c-git', { changes: [{ repository: SHOP, branch: 'main', head: sha('a'), commits: [{ sha: sha('a'), at: '2026-11-01T10:00:00Z', title: 'gift cards', files: [{ path: 'src/a.ts' }], work: ['AUTH-1'] }] }] });
    expect((await item()).state).toBe('building');
    await move(t.ctx, me.principal, 'AUTH-1', { to: 'delivery', note: 'built' }, 'm1');

    await batch(catalog, 'c-cat', { deployments: [{ id: 'd1', repository: SHOP, environment: 'test', sha: sha('a'), at: await now(), status: 'failed', url: 'https://ci.example.test/runs/1' }] });
    const back = await item();
    expect(back.state).toBe('building');
    expect(back.failed).toMatchObject({ stage: 'test', what: `the deployment of ${SHOP} to test failed`, link: 'https://ci.example.test/runs/1' });

    // Reported done again, it waits once more: the failure before that is old news, and the mark stays until newer evidence succeeds.
    await move(t.ctx, me.principal, 'AUTH-1', { to: 'delivery', note: 'fixed the deploy' }, 'm2');
    await batch(catalog, 'c-cat', { deployments: [{ id: 'd2', repository: 'github.com/acme/other', environment: 'test', sha: sha('b'), at: await now(), status: 'failed' }] });
    expect((await item()).state).toBe('delivery');
    expect((await item()).failed?.stage).toBe('test');
    await t.ctx.db.close();
  });
});
