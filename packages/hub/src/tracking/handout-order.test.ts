/** A hand-out's items run as an order its builder reads (VAN-3172 point 2): the order holds the list, the hand-out its words, and a reorder steers the builder. */
import { describe, expect, test } from 'bun:test';
import { world } from '../testing.ts';
import { createAgent } from '../auth/agents.ts';
import type { Principal } from '../auth/principal.ts';
import { replaceScopes, setWorkspaceScope } from '../scopes/repo.ts';
import { findItem } from './access.ts';
import { listsFor } from './projects.ts';
import { move, put } from './write.ts';
import { claim } from './work.ts';
import { leftOf } from './left.ts';
import { orderHandout } from './handout-order.ts';
import { orderPass } from './order-check.ts';
import { grantStanding } from './standing-write.ts';
import { makeRoutine } from './routine-write.ts';
import { fireRoutines } from './routine-fire.ts';

const PLAN = `title: Shop roadmap
kind: { prefix: SR, name: Shop roadmap, base: roadmap-item, parts: [SR] }
views: []
`;


/** An outcome with a part, two outcomes beside it, in a space that keeps orders, and two sessions of one agent. */
const base = world(async (t) => {
  const ada = await t.bearer('ada');
  const p = ada.principal;
  const own = ((await t.json('/api/v1/workspaces', { headers: ada.headers })).body['workspaces'] as { id: string; slug: string; kind: string }[]).find((w) => w.kind === 'personal')!;
  await listsFor(t.ctx, own.id);
  expect((await t.json(`/api/v1/workspaces/${own.slug}/documents`, { method: 'POST', headers: ada.headers, body: JSON.stringify({ yaml: PLAN }) })).status).toBe(201);
  await replaceScopes(t.ctx.db, p.orgId, 'hub', [{ id: 'shop', name: 'Shop', kind: 'program', steward: 'ada@example.com', facets: [], topics: {}, profile: {} }]);
  await setWorkspaceScope(t.ctx.db, p.orgId, own.id, 'shop');
  const key = async (title: string, parent?: string) => (await put(t.ctx, p, { kind: 'SR', title, owner: 'me', ...(parent ? { parent } : {}) }, title)).key;
  const outcome = await key('Open the shop');
  const lease = await key('Lease the store', outcome);
  // Two outcomes of their own, so each is a stream its own builder may start.
  const stock = await key('Stock the shelves');
  const price = await key('Price the stock');
  const agent = await createAgent(t.ctx.db, { orgId: p.orgId, userId: p.userId, name: 'claude-code', client: 'claude-code', host: 'laptop-1' });
  return { agent, lease, outcome, own, p, price, stock };
});

async function seeded() {
  const t = await base();
  const { agent, lease, outcome, own, p, price, stock } = t.made;
  const key = async (title: string, parent?: string) => (await put(t.ctx, p, { kind: 'SR', title, owner: 'me', ...(parent ? { parent } : {}) }, title)).key;
  const session = (run: string): Principal => ({ ...p, agent: { id: agent.id, label: 'claude-code on laptop-1' }, surface: 'mcp', run });
  const goals = async (order: string) => {
    const links = (await findItem(t.ctx, p, order)).item.links.filter((l) => l.rel === 'waits-on').map((l) => l.target);
    return Promise.all(links.map(async (id) => (await t.ctx.db.query<{ key: string }>('select key from items where id = $1', [id]))[0]!.key));
  };
  const handout = async (run: string) => (await t.ctx.db.query<{ handout: { words: string; by: string; order?: string } }>('select handout from runs where id = $1', [run]))[0]!.handout;
  return { t, p, own, agent, session, goals, handout, outcome, lease, stock, price };
}

describe("an order's items run as an order", () => {
  test('handing items to a session writes an order whose goals are those items, in the order given, and the order keeps its words and who gave it', async () => {
    const w = await seeded();
    const said = await claim(w.t.ctx, w.session('run-aaaa1111'), w.lease, undefined, 'c1', { name: 'Open the shop', words: 'go: price and stock the shop', items: [w.price, w.stock] });
    const h = await w.handout('run-aaaa1111');
    expect(h.words).toBe('go: price and stock the shop');
    expect(h.by).toBe(w.p.userId);
    expect(h.order).toBeDefined();
    expect(said.line).toContain(`its items run as the order ${h.order}`);
    expect(await w.goals(h.order!)).toEqual([w.price, w.stock]);
    const order = (await findItem(w.t.ctx, w.p, h.order!)).item;
    expect(order.title).toBe('Open the shop');
    expect(order.labels['from']).toBe('run:run-aaaa1111');
    expect(order.scope).toBe('shop');
    expect(order.class).toBe('in-progress');
  });

  test('a session is never woken with the news of its own hand-out: the hub logs what shipped and starts no turn', async () => {
    const w = await seeded();
    await claim(w.t.ctx, w.session('run-aaaa1111'), w.lease, undefined, 'c1', { words: 'go', items: [w.price, w.stock] });
    const order = (await w.handout('run-aaaa1111')).order!;
    await orderPass(w.t.ctx, w.p.orgId);
    await move(w.t.ctx, w.p, w.price, { to: 'dropped', note: 'Not needed.' }, 'd1');
    await orderPass(w.t.ctx, w.p.orgId);
    const events = await w.t.ctx.db.query<{ type: string }>("select e.type from item_events e join items i on i.id = e.item_id where i.key = $1 and e.type in ('told', 'woke') and not (e.data ? 'quiet')", [order]);
    expect(events.map((e) => e.type)).toContain('told');
    expect(events.map((e) => e.type)).not.toContain('woke');
  });

  test('a second session handed an item an order of the same person holds works that order, and no item is the goal of two', async () => {
    const w = await seeded();
    await claim(w.t.ctx, w.session('run-aaaa1111'), w.lease, undefined, 'c1', { words: 'go', items: [w.price, w.stock] });
    const first = (await w.handout('run-aaaa1111')).order!;
    // A stream starts one item at a time, so the second session's hand-out is read as it would ride its claim.
    expect(await orderHandout(w.t.ctx, w.session('run-bbbb2222'), { words: 'take over', items: [w.stock, w.outcome] }, 'second')).toBe(first);
    const orders = await w.t.ctx.db.query<{ key: string }>("select i.key from items i join item_kinds k on k.id = i.kind_id where k.root = 'order'");
    expect(orders.map((o) => o.key)).toEqual([first]);
  });

  test('reordering the goals on the Schedule changes what the builder takes next', async () => {
    const w = await seeded();
    await claim(w.t.ctx, w.session('run-aaaa1111'), w.lease, undefined, 'c1', { words: 'go', items: [w.stock, w.price] });
    // The builder takes its goals in the program's one order, not the order they were handed.
    const before = (await leftOf(w.t.ctx, w.p, 'run-aaaa1111')).next.map((x) => x.key);
    expect([...before].sort()).toEqual([w.stock, w.price].sort());
    // A drag along the lane writes the card's place in the program's order.
    await put(w.t.ctx, w.p, { item: before[1]!, place: { before: before[0]! } }, 'reorder');
    expect((await leftOf(w.t.ctx, w.p, 'run-aaaa1111')).next.map((x) => x.key)).toEqual([before[1]!, before[0]!]);
  });

  test("a delegation job's run gets its order as it fires", async () => {
    const w = await seeded();
    const s = await grantStanding(w.t.ctx, w.p, { agent: w.agent.id, scope: 'shop', policy: ['file', 'link', 'status'], ends: `${new Date().getUTCFullYear() + 1}-06-30` });
    await makeRoutine(w.t.ctx, w.p, { delegation: s.number, name: 'Take what is handed', on: 'delegated' });
    await put(w.t.ctx, w.p, { item: w.stock, delegate: w.agent.id }, 'd1');
    const fired = (await fireRoutines(w.t.ctx, w.p.orgId)).fired;
    expect(fired.map((f) => f.items)).toEqual([[w.stock]]);
    const order = await w.t.ctx.db.query<{ key: string; from: string; title: string }>(`select i.key, i.labels ->> 'from' as from, i.title from items i where i.labels ->> 'from' = $1`, [`run:${fired[0]!.run}`]);
    expect(order.map((o) => o.title)).toEqual(['Take what is handed']);
    expect(await w.goals(order[0]!.key)).toEqual([w.stock]);
  });
});
