/** A stage names a pipeline's passed tests or a feature switch as its proof (VAN-3171), each read from the record its source keeps. */
import { describe, expect, test } from 'bun:test';
import { world } from '../testing.ts';
import { createWorker } from '../worker/loop.ts';
import { findItem } from './access.ts';
import { namedEvidence } from './deployments.ts';
import { move, put } from './write.ts';

const QA = `title: Shop roadmap
kind:
  prefix: QA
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
      - { id: tested, text: Tested, class: in-progress, evidence: [{ test: 'shop-*' }] }
      - { id: live, text: Live, class: done, evidence: [{ switch: production }] }
    moves:
      - { from: planned, to: building, label: work starts, who: [proof] }
      - { from: building, to: planned, label: work stops, who: [proof] }
      - { from: planned, to: delivery, label: report done, who: [author], needs: [note] }
      - { from: building, to: delivery, label: report done, who: [author], needs: [note] }
      - { from: delivery, to: tested, label: tested, who: [proof] }
      - { from: tested, to: live, label: switched on, who: [proof] }
`;
const SHOP = 'github.com/acme/shop';
const sha = (c: string): string => c.repeat(40);

const seed = world(async (t) => {
  const me = await t.bearer('author', { admin: true });
  const ws = ((await t.json('/api/v1/workspaces', { headers: me.headers })).body['workspaces'] as { slug: string }[])[0]!;
  expect((await t.json(`/api/v1/workspaces/${ws.slug}/documents`, { method: 'POST', headers: me.headers, body: JSON.stringify({ yaml: QA }) })).status).toBe(201);
  const git = await t.json(`/api/v1/workspaces/${ws.slug}/connectors`, { method: 'POST', headers: me.headers, body: JSON.stringify({ name: 'Shop code', slug: 'shop-code', connector: 'push', clientId: 'c-git' }) });
  const store = await t.json(`/api/v1/workspaces/${ws.slug}/connectors`, { method: 'POST', headers: me.headers, body: JSON.stringify({ name: 'Switches', slug: 'switches', connector: 'push', clientId: 'c-sw' }) });
  return { me, git: git.body['id'] as string, store: store.body['id'] as string };
});

async function seeded() {
  const t = await seed();
  const { me, git, store } = t.made;
  const batch = async (source: string, client: string, body: Record<string, unknown>): Promise<string[]> => {
    const res = await t.json(`/api/v1/connector/${source}/batches`, { method: 'POST', headers: await t.connector(client), body: JSON.stringify({ partial: true, entities: [], ...body }) });
    expect(res.status).toBe(202);
    await createWorker(t.ctx).drain();
    return (await t.ctx.db.query<{ warnings: string[] }>('select warnings from source_runs where source_id = $1 order by finished_at desc limit 1', [source]))[0]?.warnings ?? [];
  };
  const push = (tested: { pipeline: string; at: string; revision: string }[] = []): Promise<string[]> =>
    batch(git, 'c-git', { changes: [{ repository: SHOP, branch: 'main', head: sha('a'), commits: [{ sha: sha('a'), at: '2026-11-01T10:00:00Z', title: 'change a', files: [{ path: 'src/a.ts' }], work: ['AUTH-1'], ...(tested.length ? { tested } : {}) }] }] });
  const switched = (on: boolean, label: string, items = ['AUTH-1']): Promise<string[]> =>
    batch(store, 'c-sw', { switches: [{ id: `shop.azconfig.io/checkout@${label}`, name: 'checkout', label, on, items, at: '2026-11-03T10:00:00Z' }] });
  const item = async () => (await findItem(t.ctx, me.principal, 'AUTH-1')).item;
  return { t, me, push, switched, item };
}

describe('passed tests and a feature switch are proof a stage names (VAN-3171)', () => {
  test('the pipelines a path names are served to code readers, the passed tests of one move the item on, and a switch turned on for the tier ships it', async () => {
    const { t, me, push, switched, item } = await seeded();
    await put(t.ctx, me.principal, { kind: 'QA', title: 'Checkout takes a gift card' }, 'r1');
    expect((await namedEvidence(t.ctx.db, (await item()).orgId)).tests).toEqual(['shop-*']);
    await push();
    await move(t.ctx, me.principal, 'AUTH-1', { to: 'delivery', note: 'built' }, 'r2');
    expect((await item()).state).toBe('delivery');

    // Tests of a pipeline the path does not name carry nothing.
    await push([{ pipeline: 'nightly', at: '2026-11-02T09:00:00Z', revision: sha('a') }]);
    expect((await item()).state).toBe('delivery');
    // A pipeline the glob names whose tests all passed on a version carrying the commit moves it on, as linked proof.
    await push([{ pipeline: 'shop-ci', at: '2026-11-02T10:00:00Z', revision: sha('a') }]);
    const tested = await item();
    expect(tested.state).toBe('tested');
    expect(tested.links.map((l) => l.target)).toContain(`tested:${SHOP}@shop-ci@2026-11-02T10:00:00Z@${sha('a')}`);

    // A switch off says nothing; one under a label no tier holds is the run's warning, as is a key no item has.
    await switched(false, 'Prod');
    expect((await item()).state).toBe('tested');
    expect(await switched(true, 'Canary', ['AUTH-1', 'AUTH-99'])).toEqual(["the binding's tiers maps no tier for Canary, so no delivery path reads switches under that label", 'switch names AUTH-99, which no item is']);
    expect((await item()).state).toBe('tested');
    // Turned on under a label that is a tier, it ships the item, and the change is an event on it.
    await switched(true, 'Production');
    const live = await item();
    expect([live.state, live.class]).toEqual(['live', 'done']);
    const events = await t.ctx.db.query<{ data: { name: string; tier: string; on: boolean } }>("select data from item_events where item_id = $1 and type = 'switched' order by position", [live.id]);
    expect(events.map((e) => [e.data.name, e.data.tier, e.data.on])).toEqual([['checkout', 'production', true]]);
    // The same state again is no new event.
    await switched(true, 'Production');
    expect((await t.ctx.db.query("select 1 from item_events where item_id = $1 and type = 'switched'", [live.id])).length).toBe(1);
  });
});
