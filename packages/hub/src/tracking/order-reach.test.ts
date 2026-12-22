/** An order nothing can start says so, with the fix (VANW-2145); the page of an item it holds leads with it. */
import { describe, expect, test } from 'bun:test';
import { world } from '../testing.ts';
import { createAgent } from '../auth/agents.ts';
import type { Principal } from '../auth/principal.ts';
import { findItem } from './access.ts';
import { listsFor } from './projects.ts';
import { beat } from './liveness.ts';
import { put } from './write.ts';
import { listenerBeat } from './wake.ts';
import { orderReach } from './order-reach.ts';
import { orderLeadOf } from '../web/item-order.ts';

const SEAT = { machine: 'laptop-1', app: 't3', thread: 'thread-1', session: 'session-1', dir: '/work/shop' };

const desk = world(async (t) => {
  const ada = await t.bearer('ada');
  const p = ada.principal;
  const own = ((await t.json('/api/v1/workspaces', { headers: ada.headers })).body['workspaces'] as { id: string; slug: string; kind: string }[]).find((w) => w.kind === 'personal')!;
  await listsFor(t.ctx, own.id);
  const agent = await createAgent(t.ctx.db, { orgId: p.orgId, userId: p.userId, name: 'vantage', client: 'vantage', host: SEAT.machine });
  const session: Principal = { ...p, agent: { id: agent.id, label: 'vantage on laptop-1' }, surface: 'mcp', run: 'run-a' };
  await beat(t.ctx, session, undefined, SEAT);
  const goal = (await put(t.ctx, p, { kind: `${own.slug}/tasks`, title: 'Cache the prices', owner: 'me' }, 'g1')).key;
  return { ada, p, own, session, goal };
});

async function seeded() {
  const t = await desk();
  const { p, own } = t.made;
  const order = async (by: Principal, labels: Record<string, string> = {}, key = 'o1') => (await put(t.ctx, by, { kind: `${own.slug}/orders`, title: 'Ship the price cache', labels, waits: [t.made.goal] }, key)).key;
  const item = async (key: string) => (await findItem(t.ctx, p, key)).item;
  /** Lets people name their own machines as hosts, as an admin does in Sprout's settings. */
  const hostsOn = async () => {
    const as = { ...t.made.ada.headers, origin: new URL(t.ctx.config.PUBLIC_URL).origin };
    const text = (await t.json('/api/v1/text/read?address=sprout', { headers: as })).body['text'] as string;
    expect((await t.json('/api/v1/text/write', { method: 'POST', headers: as, body: JSON.stringify({ writes: [{ address: 'sprout', text: text.replace('own_machines: false', 'own_machines: true') }] }) })).status).toBe(200);
    return as;
  };
  return { t, ...t.made, order, item, hostsOn };
}

describe('an order nothing can start', () => {
  test('one written in a browser for a machine no host or standing conversation reaches says why, and the fix', async () => {
    const w = await seeded();
    const key = await w.order(w.p);
    const stuck = await orderReach(w.t.ctx.db, await w.item(key));
    expect(stuck?.why).toBe('No agent of yours is connected on a machine that can run it. No machine is set up to run work, and no conversation runs its program.');
    // Where the estate lets nobody name a host, the one fix is a standing conversation.
    expect(stuck?.fixes).toEqual(['In the conversation that runs its program on that machine, say it stands for its program. An order then wakes it, and it opens the worker.']);
    // Named for another person, the words name them.
    expect((await orderReach(w.t.ctx.db, await w.item(key), { who: 'Ada', whose: "Ada's" }))?.why).toContain("No agent of Ada's is connected");
  });

  test('a host on the machine, or an order on a template, reaches; where hosts are allowed the fix names `vantage host on` first', async () => {
    const w = await seeded();
    const as = await w.hostsOn();
    const key = await w.order(w.p);
    expect((await orderReach(w.t.ctx.db, await w.item(key)))?.fixes[0]).toContain('run `vantage host on`');
    expect((await w.t.json(`/api/v1/hosts/${SEAT.machine}`, { method: 'PUT', headers: as })).status).toBe(200);
    expect(await orderReach(w.t.ctx.db, await w.item(key))).toBeUndefined();
    const templated = await w.order(w.p, { seat: 'builder' }, 'o2');
    expect(await orderReach(w.t.ctx.db, await w.item(templated))).toBeUndefined();
  });

  test('one written by a session reaches only while a listener on its machine can wake it', async () => {
    const w = await seeded();
    const key = await w.order(w.session);
    expect((await orderReach(w.t.ctx.db, await w.item(key)))?.why).toContain('The conversation that wrote the order cannot be reached: nothing on laptop-1 is listening for the hub');
    await listenerBeat(w.t.ctx.db, { orgId: w.p.orgId, userId: w.p.userId, machine: SEAT.machine, apps: ['t3'] });
    expect(await orderReach(w.t.ctx.db, await w.item(key))).toBeUndefined();
  });
});

describe("the order an item's page leads with", () => {
  test('a goal leads with the order that holds it; the order leads with itself only when stuck; an item no order holds has none', async () => {
    const w = await seeded();
    expect(await orderLeadOf(w.t.ctx, w.p, await findItem(w.t.ctx, w.p, w.goal))).toBeUndefined();
    const key = await w.order(w.p);
    const lead = await orderLeadOf(w.t.ctx, w.p, await findItem(w.t.ctx, w.p, w.goal));
    expect(lead).toMatchObject({ key, title: 'Ship the price cache', self: false, url: `/w/${w.own.slug}/work/${key}` });
    expect(lead?.says).toStartWith('No agent of yours is connected');
    expect((await orderLeadOf(w.t.ctx, w.p, await findItem(w.t.ctx, w.p, key)))?.self).toBe(true);
  });
});
