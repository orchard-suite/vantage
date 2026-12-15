/** Start from an item's page (ORC-1025): a person orders an item in a browser, and the order wakes the conversation they named on their machine for its program. */
import { describe, expect, test } from 'bun:test';
import { world } from '../testing.ts';
import { createAgent } from '../auth/agents.ts';
import type { Principal } from '../auth/principal.ts';
import { findItem } from './access.ts';
import { listsFor } from './projects.ts';
import { beat } from './liveness.ts';
import { put } from './write.ts';
import { listenerBeat } from './wake.ts';
import { orderPass } from './order-check.ts';
import { mine } from './mine.ts';
import { runAction } from '../mcp/item-tools.ts';


const SEAT = { machine: 'laptop-1', app: 't3', thread: 'thread-1', session: 'session-1', dir: '/work/shop' };
const SCOPE = 'program:shop';

/** A person in a browser, a conversation of theirs on a laptop, and two items of the Shop program to start. */
const base = world(async (t) => {
  const ada = await t.bearer('ada');
  const p = ada.principal;
  const own = ((await t.json('/api/v1/workspaces', { headers: ada.headers })).body['workspaces'] as { id: string; slug: string; kind: string }[]).find((w) => w.kind === 'personal')!;
  await listsFor(t.ctx, own.id);
  await t.ctx.db.query("insert into scopes (org_id, id, name, kind, origin) values ($1, $2, 'Shop', 'program', 'hub')", [p.orgId, SCOPE]);
  const agent = await createAgent(t.ctx.db, { orgId: p.orgId, userId: p.userId, name: 'vantage', client: 'vantage', host: 'laptop-1' });
  const conversation = (run: string): Principal => ({ ...p, agent: { id: agent.id, label: 'vantage on laptop-1' }, surface: 'mcp', run });
  await beat(t.ctx, conversation('run-a'), undefined, SEAT);
  const one = (await put(t.ctx, p, { kind: `${own.slug}/tasks`, title: 'Cache the prices', owner: 'me', scope: SCOPE }, 'g1')).key;
  const two = (await put(t.ctx, p, { kind: `${own.slug}/tasks`, title: 'Show the prices', owner: 'me', scope: SCOPE }, 'g2')).key;
  return { ada, agent, one, p, two };
});

async function seeded() {
  const t = await base();
  const { ada, agent, one, p, two } = t.made;
  const conversation = (run: string): Principal => ({ ...p, agent: { id: agent.id, label: 'vantage on laptop-1' }, surface: 'mcp', run });
  /** Start pressed on an item's page, as the browser sends it. */
  const start = (key: string, body: Record<string, string> = {}, k = `s-${key}`) => t.json(`/api/v1/items/${key}/start`, { method: 'POST', headers: { ...ada.headers, 'idempotency-key': k }, body: JSON.stringify(body) });
  /** The conversation names itself, as its person told it to. */
  const stand = (run: string) => runAction(t.ctx, conversation(run), { stand: { scope: SCOPE } });
  const goalsOf = async (key: string) => (await findItem(t.ctx, p, key)).item.links.filter((l) => l.rel === 'waits-on').map((l) => l.target);
  const idOf = async (key: string) => (await findItem(t.ctx, p, key)).item.id;
  return { t, ada, p, one, two, start, stand, conversation, goalsOf, idOf };
}

describe('Start from the page', () => {
  test('with no conversation named, Start says what to do and orders nothing', async () => {
    const w = await seeded();
    const r = await w.start(w.one);
    expect(r.status).toBe(400);
    expect(String(r.body['error'])).toContain(`No conversation on your machine stands for ${SCOPE} yet. In the one you want, say it stands for ${SCOPE}.`);
    expect((await w.t.ctx.db.query("select 1 from items i join item_kinds k on k.id = i.kind_id where k.definition ->> 'root' = 'order' or k.definition ->> 'base' = 'order'")).length).toBe(0);
  });

  test('Start pressed on two items reads one order with both goals, in the order pressed', async () => {
    const w = await seeded();
    await w.stand('run-a');
    const a = await w.start(w.one);
    expect(a.status).toBe(200);
    expect(String(a.body['line'])).toContain('a new order');
    const b = await w.start(w.two);
    expect(b.body['key']).toBe(a.body['key']);
    expect(String(b.body['line'])).toContain('your order');
    expect(await w.goalsOf(String(a.body['key']))).toEqual([await w.idOf(w.one), await w.idOf(w.two)]);
    // Pressed again, the item is already a goal: nothing more is ordered.
    expect((await w.start(w.one, {}, 'again')).status).toBe(400);
    const order = (await findItem(w.t.ctx, w.p, String(a.body['key']))).item;
    expect(order.scope).toBe(SCOPE);
    expect(order.labels['from']).toBeUndefined();
  });

  test("a browser order wakes the conversation that stands for the program, and while it has not answered the move is the machine's", async () => {
    const w = await seeded();
    expect((await w.stand('run-a')).line).toContain(`this conversation (t3 on laptop-1) stands for ${SCOPE}`);
    const key = String((await w.start(w.one)).body['key']);
    await orderPass(w.t.ctx, w.p.orgId);
    const order = (await findItem(w.t.ctx, w.p, key)).item;
    expect(order.labels['move']).toBe('machine');
    const woke = await w.t.ctx.db.query<{ run: string }>("select e.data ->> 'run' as run from item_events e where e.item_id = $1 and e.type = 'woke'", [order.id]);
    expect(woke.map((r) => r.run)).toEqual(['run-a']);
    // The laptop's listener hears it, with what is next.
    const wakes = await listenerBeat(w.t.ctx.db, { orgId: w.p.orgId, userId: w.p.userId, machine: 'laptop-1', apps: ['t3'] });
    const wake = wakes.find((x) => x.item === key)!;
    expect(wake.run).toBe('run-a');
    expect(wake.message).toContain(`${w.one} (Cache the prices) is next. Open a worker on it on this machine.`);
    // The Desk says the machine has it.
    const m = await mine(w.t.ctx, w.p);
    expect(m.waits.holders[key]).toMatchObject({ kind: 'machine', name: 'your machine' });
  });

  test('naming another conversation replaces the one before, and only a conversation on the machine may name itself', async () => {
    const w = await seeded();
    await w.stand('run-a');
    await beat(w.t.ctx, w.conversation('run-b'), undefined, { ...SEAT, thread: 'thread-2', session: 'session-2' });
    expect((await w.stand('run-b')).line).toContain('in place of the one before');
    const key = String((await w.start(w.one)).body['key']);
    await orderPass(w.t.ctx, w.p.orgId);
    const woke = await w.t.ctx.db.query<{ run: string }>("select e.data ->> 'run' as run from item_events e join items i on i.id = e.item_id where i.key = $1 and e.type = 'woke'", [key]);
    expect(woke.map((r) => r.run)).toEqual(['run-b']);
    // A run that never beat from a machine sits nowhere to be woken.
    expect(w.stand('run-c')).rejects.toThrow('no seat on your machine');
    // A browser has no run to name.
    expect(runAction(w.t.ctx, w.p, { stand: { scope: SCOPE } })).rejects.toThrow('only a conversation on your machine names itself');
  });

  test("only an item's owner starts it", async () => {
    const w = await seeded();
    await w.stand('run-a');
    const bob = await w.t.bearer('bob');
    const r = await w.t.json(`/api/v1/items/${w.one}/start`, { method: 'POST', headers: { ...bob.headers, 'idempotency-key': 'b' }, body: '{}' });
    expect([403, 404]).toContain(r.status);
  });
});
