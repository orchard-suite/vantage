/** Orders (VAN-5049): what a person asked for is kept on the hub, a plain check carries it, and it wakes the conversation that wrote it. */
import { afterEach, describe, expect, test } from 'bun:test';
import { testApp, type TestApp } from '../testing.ts';
import { createAgent } from '../auth/agents.ts';
import type { Principal } from '../auth/principal.ts';
import { forecastsWork } from '../forecast/read.ts';
import { createConversation } from '../sprout/store.ts';
import { findItem } from './access.ts';
import { itemTransaction } from './feed.ts';
import { kindNamed, shippedDef } from './kinds.ts';
import { listsFor } from './projects.ts';
import { commitItem } from '../text/items.ts';
import { beat } from './liveness.ts';
import { link, move, put } from './write.ts';
import { append, HUB, stateById } from './store.ts';
import { listenerBeat } from './wake.ts';
import { NUDGE_MINUTES, nudgeRanOut, orderPass } from './order-check.ts';
import { wakeWords } from './order.ts';
import { orderMeasures } from './order-measures.ts';
import { mine } from './mine.ts';
import { inventoryOf } from '../catalog/inventory.ts';
import { moversOf } from './movers.ts';
import { ordersView } from '../web/orders-model.ts';
import type { EventData } from './state.ts';

const opened: TestApp[] = [];
afterEach(async () => {
  for (const t of opened.splice(0)) await t.ctx.db.close();
});

const SEAT = { machine: 'laptop-1', app: 't3', thread: 'thread-1', session: 'session-1', dir: '/work/shop' };
const SPROUT = { AI_API_KEY: 'sk-test', AI_BASE_URL: 'https://models.example.com/v1', AI_MODEL: 'claude-model' };

/** A person with their space's lists, a session of theirs on a laptop, and two tasks to order. */
async function world(env?: Record<string, string>) {
  const t = await testApp(env ? { env } : {});
  opened.push(t);
  const ada = await t.bearer('ada');
  const p = ada.principal;
  const own = ((await t.json('/api/v1/workspaces', { headers: ada.headers })).body['workspaces'] as { id: string; slug: string; kind: string }[]).find((w) => w.kind === 'personal')!;
  await listsFor(t.ctx, own.id);
  const agent = await createAgent(t.ctx.db, { orgId: p.orgId, userId: p.userId, name: 'vantage', client: 'vantage', host: 'laptop-1' });
  const session: Principal = { ...p, agent: { id: agent.id, label: 'vantage on laptop-1' }, surface: 'mcp', run: 'run-a' };
  await beat(t.ctx, session, undefined, SEAT);
  const one = (await put(t.ctx, p, { kind: `${own.slug}/tasks`, title: 'Cache the prices', owner: 'me' }, 'g1')).key;
  const two = (await put(t.ctx, p, { kind: `${own.slug}/tasks`, title: 'Show the prices', owner: 'me' }, 'g2')).key;
  /** An order of the goals, written by `by`, its labels as given. */
  const order = async (by: Principal, goals: readonly string[], labels: Record<string, string | number> = {}) => {
    const { key } = await put(t.ctx, by, { kind: `${own.slug}/orders`, title: 'Ship the price cache', labels }, `o-${goals.join('-')}`);
    for (const g of goals) await link(t.ctx, by, key, { rel: 'waits-on', target: g }, `l-${key}-${g}`);
    return key;
  };
  const item = async (key: string) => (await findItem(t.ctx, p, key)).item;
  const pass = () => orderPass(t.ctx, p.orgId);
  /** Something a run or the hub does to a goal, as its event. */
  const happen = async (key: string, data: EventData) => {
    const id = (await item(key)).id;
    await itemTransaction(t.ctx.db, async (tx) => {
      await append(tx, { orgId: p.orgId, itemId: id, before: await stateById(tx, id, true), data, actor: HUB, key: undefined, answer: 'test', named: () => [] });
    });
  };
  /** What the hub told the conversation that wrote the order, oldest first. */
  const news = async (key: string) => (await t.ctx.db.query<{ news: string }>("select e.data ->> 'news' as news from item_events e join items i on i.id = e.item_id where i.key = $1 and e.type = 'told' and not (e.data ? 'quiet') order by e.position", [key])).map((r) => r.news);
  /** The order's whole log: every line the check wrote, told or not, oldest first. */
  const log = async (key: string) => (await t.ctx.db.query<{ news: string }>("select e.data ->> 'news' as news from item_events e join items i on i.id = e.item_id where i.key = $1 and e.type = 'told' order by e.position", [key])).map((r) => r.news);
  return { t, ada, p, own, session, one, two, order, item, pass, happen, news, log };
}

describe('the order kind', () => {
  test('is working, done, or stopped, keeps whose move it is, and is not work', () => {
    const def = shippedDef('order');
    expect(def.states.map((s) => `${s.id}:${s.class}`)).toEqual(['open:in-progress', 'held:not-started', 'done:done', 'stopped:parked']);
    expect(def.labels.map((l) => l.name)).toEqual(expect.arrayContaining(['move', 'seat', 'together', 'from', 'tries', 'walk_in']));
    expect(def.labels.find((l) => l.name === 'move')?.choices).toEqual(['run', 'machine', 'person']);
    // Only the hub finishes it; its person stops it with a note.
    expect(def.moves.find((m) => m.to === 'done')?.who).toEqual(['proof']);
    expect(def.moves.find((m) => m.to === 'stopped')?.needs).toEqual(['note']);
    expect(forecastsWork({ base: 'order' })).toBe(false);
  });

  test("a space gets its Orders list with its first order, and a new order is its writer's, stamped with where it was written", async () => {
    const w = await world();
    // Tasks and Work come up front; the Orders list waits for an order.
    expect(await kindNamed(w.t.ctx.db, w.p.orgId, `${w.own.slug}/orders`)).toBeUndefined();
    const key = await w.order(w.session, [w.one], { from: 'sprout:someone-else', move: 'person', tries: 4 });
    const o = await w.item(key);
    expect(o.labels).toEqual({ from: 'run:run-a' });
    expect(o.owner).toEqual({ kind: 'user', id: w.p.userId });
    expect(o.state).toBe('open');
    const list = (await kindNamed(w.t.ctx.db, w.p.orgId, `${w.own.slug}/orders`))!;
    expect([list.name, list.builtin, list.workspace_id]).toEqual(['Orders', 'order', w.own.id]);
    // From a Sprout conversation, it names that conversation.
    const chat = await put(w.t.ctx, { ...w.p, conversation: 'conv-1' }, { kind: `${w.own.slug}/orders`, title: 'Tidy the docs' }, 'o-chat');
    expect((await w.item(chat.key)).labels['from']).toBe('sprout:conv-1');
  });
  test('an order of two goals reads them back in the order given, and the check starts them in it', async () => {
    const w = await world();
    // Given in the reverse of the order they were filed.
    const key = await w.order(w.session, [w.two, w.one]);
    const ids = new Map([[(await w.item(w.one)).id, w.one], [(await w.item(w.two)).id, w.two]]);
    expect((await w.item(key)).links.filter((l) => l.rel === 'waits-on').map((l) => ids.get(l.target))).toEqual([w.two, w.one]);
    await w.pass();
    expect((await w.item(w.two)).delegate).toBeTruthy();
    expect((await w.item(w.one)).delegate).toBeFalsy();
  });
  test('a text write to a space with no Orders list makes it, and a space the writer only reads makes none', async () => {
    const w = await world();
    const made = await commitItem(w.t.ctx, w.p, { create: true, prefix: `${w.own.slug}/orders` }, '---\ntitle: Ship the price cache\nlabels:\n  seat: builder\n---\nCache the prices, then show them.\n', undefined);
    expect(made.status).toBe('created');
    expect((await w.item(made.address)).labels).toEqual({ seat: 'builder' });
    const bob = await w.t.bearer('bob');
    await expect(put(w.t.ctx, bob.principal, { kind: `${w.own.slug}/orders`, title: 'Not mine to order' }, 'b1')).rejects.toThrow();
    expect((await w.t.ctx.db.query("select 1 from item_kinds where address like '%/orders'")).length).toBe(1);
  });
});

describe('the check carries an order', () => {
  test('next: it starts one goal at a time, says so, and finishes the order when the last goal closes', async () => {
    const w = await world();
    const key = await w.order(w.session, [w.one, w.two]);
    await w.pass();
    // The first goal goes to the person's own agents; the second waits its turn.
    expect((await w.item(w.one)).delegate).toBeTruthy();
    expect((await w.item(w.two)).delegate).toBeFalsy();
    expect((await w.item(key)).labels['move']).toBe('machine');
    expect(await w.news(key)).toEqual([`${w.one} (Cache the prices) is next. Open a worker on it on this machine.`]);
    // Its own events touch it again and say nothing new.
    await w.pass();
    expect((await w.news(key)).length).toBe(1);
    await move(w.t.ctx, w.p, w.one, { to: 'done' }, 'd1');
    await w.pass();
    expect((await w.item(w.two)).delegate).toBeTruthy();
    expect((await w.news(key)).at(-1)).toBe(`${w.one} (Cache the prices) is done. ${w.two} (Show the prices) is next. Open a worker on it on this machine.`);
    await move(w.t.ctx, w.p, w.two, { to: 'done' }, 'd2');
    await w.pass();
    const done = await w.item(key);
    expect(done.state).toBe('done');
    expect((await w.news(key)).at(-1)).toBe(`${w.two} (Show the prices) is done. Every goal of the order is done.`);
  });

  test('a run on the machine that stops is woken through the conversation, and the next goal waits for it', async () => {
    const w = await world();
    const key = await w.order(w.session, [w.one, w.two]);
    await w.pass();
    await w.happen(w.one, { type: 'released', userId: w.p.userId, how: 'lapsed' });
    await w.pass();
    expect((await w.item(w.two)).delegate).toBeFalsy();
    expect((await w.item(key)).labels['move']).toBe('machine');
    expect((await w.news(key)).at(-1)).toBe(`The run on ${w.one} (Cache the prices) stopped. Wake the session that held it, or open a new worker on it.`);
    // The person's own work says the order waits on their machine, as the Desk's line ahead does.
    expect((await mine(w.t.ctx, w.p)).machine.rows.map((r) => r.key)).toEqual([key]);
  });

  test('an order in a team space is a row in the catalog, with its state and whose move it is', async () => {
    const w = await world();
    expect((await w.t.json('/api/v1/workspaces', { method: 'POST', headers: w.ada.headers, body: JSON.stringify({ name: 'Shop' }) })).status).toBe(201);
    const { key } = await put(w.t.ctx, w.session, { kind: 'shop/orders', title: 'Ship the shop cache' }, 'o-shop');
    await link(w.t.ctx, w.session, key, { rel: 'waits-on', target: w.one }, 'l-shop');
    await w.pass();
    const rows = await inventoryOf(w.t.ctx.db, w.p.orgId, 'https://hub.example', { members: false, movers: await moversOf(w.t.ctx, w.p.orgId) });
    const row = rows.find((e) => e.blueprint.endsWith('item') && e.title.startsWith(`${key} `));
    expect(row?.fields).toMatchObject({ state: 'open', class: 'in-progress' });
    expect(row?.fields['labels']).toContain('move=machine');
    // Its mover is the same fold as its move (ORC-4026): its person's machine.
    expect(row?.fields).toMatchObject({ mover: 'machine', mover_id: 'ada@example.com' });
  });

  test('one log at three heights: the order keeps it whole, and its person and the space of its goals read its newest line', async () => {
    const w = await world();
    const key = await w.order(w.session, [w.one, w.two]);
    await w.pass();
    const mineView = await ordersView(w.t.ctx, w.p, { person: true });
    expect(mineView.rows.map((o) => [o.key, o.move, o.goals.total])).toEqual([[key, 'machine', 2]]);
    expect(mineView.rows[0]!.line?.text).toBe(`${w.one} (Cache the prices) is next. Open a worker on it on this machine.`);
    expect(mineView.moves).toEqual({ run: 0, machine: 1, person: 0 });
    // The space its goals live in lists it too; a space it touches nothing of lists none.
    const space = await ordersView(w.t.ctx, w.p, { workspace: (await w.item(w.one)).workspaceId });
    expect(space.rows.map((o) => o.key)).toEqual([key]);
    expect((await w.t.json('/api/v1/workspaces', { method: 'POST', headers: w.ada.headers, body: JSON.stringify({ name: 'Bakery' }) })).status).toBe(201);
    const bakery = (await w.t.ctx.db.query<{ id: string }>("select id from workspaces where slug = 'bakery'"))[0]!.id;
    expect((await ordersView(w.t.ctx, w.p, { workspace: bakery })).rows).toEqual([]);
  });

  test('an order whose goals are already under way logs why its move is what it is, and tells no one', async () => {
    const w = await world();
    await put(w.t.ctx, w.p, { item: w.one, delegate: true }, 'd-one');
    const key = await w.order(w.session, [w.one]);
    await w.pass();
    expect((await w.item(key)).labels['move']).toBe('machine');
    expect(await w.log(key)).toEqual([`${w.one} (Cache the prices) is under way.`]);
    expect(await w.news(key)).toEqual([]);
  });

  test('next: together starts every goal that waits on nothing', async () => {
    const w = await world();
    await w.order(w.session, [w.one, w.two], { together: 'together' });
    await w.pass();
    expect((await w.item(w.one)).delegate).toBeTruthy();
    expect((await w.item(w.two)).delegate).toBeTruthy();
  });

  test('a person stops an order in words, its history says why, and the check leaves it be', async () => {
    const w = await world();
    const key = await w.order(w.session, [w.one, w.two]);
    await w.pass();
    await move(w.t.ctx, w.p, key, { to: 'stopped', note: 'The cache can wait a week.' }, 's1');
    await move(w.t.ctx, w.p, w.one, { to: 'done' }, 'd1');
    await w.pass();
    expect((await w.item(key)).state).toBe('stopped');
    expect((await w.item(w.two)).delegate).toBeFalsy();
    const said = await w.t.ctx.db.query<{ note: string }>("select e.data ->> 'note' as note from item_events e join items i on i.id = e.item_id where i.key = $1 and e.type = 'moved'", [key]);
    expect(said.map((r) => r.note)).toEqual(['The cache can wait a week.']);
  });

  test("an open order whose move is nobody's is mended in one pass", async () => {
    const w = await world();
    const key = await w.order(w.session, [w.one]);
    await w.pass();
    await w.happen(key, { type: 'changed', labels: { move: null } });
    expect((await w.item(key)).labels['move']).toBeUndefined();
    await w.pass();
    expect((await w.item(key)).labels['move']).toBe('machine');
    const m = await orderMeasures(w.t.ctx.db);
    expect(m.map((x) => [x.move, x.open, x.tries])).toEqual([['machine', 1, 0]]);
  });

  test('no other event tells the conversation anything', async () => {
    const w = await world();
    const key = await w.order(w.session, [w.one, w.two]);
    await w.pass();
    await put(w.t.ctx, w.p, { item: w.one, title: 'Cache the prices for a day' }, 'r1');
    await w.happen(w.two, { type: 'noted', text: 'Use the old colours.' });
    await w.pass();
    expect((await w.news(key)).length).toBe(1);
  });

  test('an order with no goals yet waits for them', async () => {
    const w = await world();
    const key = await w.order(w.session, []);
    await w.pass();
    expect((await w.item(key)).state).toBe('open');
    expect(await w.news(key)).toEqual([]);
  });

  test('mend: a goal on a template starts again once, and the second stop asks the person', async () => {
    const w = await world();
    await createAgent(w.t.ctx.db, { orgId: w.p.orgId, userId: w.p.userId, name: 'builder', client: 'vantage', host: null });
    const key = await w.order(w.session, [w.one], { seat: 'builder' });
    await w.pass();
    expect((await w.item(key)).labels['move']).toBe('run');
    await w.happen(w.one, { type: 'run-ended', run: 'sandbox-1', outcome: 'failed' });
    await w.pass();
    expect((await w.item(key)).labels['tries']).toBe(1);
    // A start on a template, and a first stop it mends itself, tell the conversation nothing.
    expect(await w.news(key)).toEqual([]);
    // But the order's own log keeps each act and why.
    expect(await w.log(key)).toEqual([`${w.one} (Cache the prices) is next, and it starts on builder.`, `The run on ${w.one} (Cache the prices) stopped, so it starts again on builder.`]);
    await w.happen(w.one, { type: 'released', userId: w.p.userId, how: 'lapsed' });
    await w.pass();
    const o = await w.item(key);
    expect([o.labels['move'], o.labels['tries']]).toEqual(['person', 2]);
    expect(o.questions.map((q) => q.text)).toEqual([`**Try ${w.one} (Cache the prices) again, or let it go?** An agent started work on it 2 times. Each time the agent stopped before the work was done.`]);
    expect(o.questions[0]!.choices!.map((c) => c.label)).toEqual(['Try it again', 'Let it go']);
    expect(await w.news(key)).toEqual([`${w.one} (Cache the prices) stopped 2 times. It waits on you: look at it, then say to try again or let it go.`]);
    // A goal that closes clears the count.
    await move(w.t.ctx, w.p, w.one, { to: 'done' }, 'd1');
    await w.pass();
    expect((await w.item(key)).state).toBe('done');
  });

  test('mend: a run that goes quiet is nudged, then its goal starts again, then the person is asked', async () => {
    const w = await world();
    // A run on the template claims as its agent, so the claim reads as the run's, never its person's.
    const builder = await createAgent(w.t.ctx.db, { orgId: w.p.orgId, userId: w.p.userId, name: 'builder', client: 'vantage', host: null });
    const key = await w.order(w.session, [w.one], { seat: 'builder' });
    await w.pass();
    const until = new Date(Date.now() + 60_000).toISOString();
    await w.happen(w.one, { type: 'claimed', userId: w.p.userId, agentId: builder.id, until, run: 'sandbox-1' });
    await w.pass();
    // Nudge: the quiet run hears a note on its next beat, and the order looks back once the nudge runs out.
    await w.happen(w.one, { type: 'released', userId: w.p.userId, how: 'lost' });
    await w.pass();
    const notes = await w.t.ctx.db.query<{ text: string; to: string }>("select e.data ->> 'text' as text, e.data ->> 'to' as to from item_events e join items i on i.id = e.item_id where i.key = $1 and e.type = 'noted'", [w.one]);
    expect(notes).toEqual([{ text: `The order ${key} (Ship the price cache) waits on this. Carry on, or say what stops you.`, to: 'sandbox-1' }]);
    const job = await w.t.ctx.db.query<{ payload: { order: string; goal: string }; wait: number }>("select payload, extract(epoch from run_at - now()) as wait from jobs where kind = 'order-pass' and payload ? 'goal'");
    expect(job.length).toBe(1);
    expect(Number(job[0]!.wait)).toBeGreaterThan((NUDGE_MINUTES - 1) * 60);
    expect([(await w.item(key)).labels['move'], (await w.item(key)).labels['tries'] ?? 0]).toEqual(['run', 0]);
    // Resume: the run never came back, so its goal starts again on its template.
    await nudgeRanOut(w.t.ctx, w.p.orgId, job[0]!.payload.order, job[0]!.payload.goal);
    expect((await w.item(key)).labels['tries']).toBe(1);
    expect(await w.news(key)).toEqual([]);
    // Ask: it stops again, and the person is asked.
    await w.happen(w.one, { type: 'run-ended', run: 'sandbox-2', outcome: 'failed' });
    await w.pass();
    const o = await w.item(key);
    expect([o.labels['move'], o.labels['tries']]).toEqual(['person', 2]);
    expect(o.questions).toHaveLength(1);
  });

  test('mend: a quiet run that comes back before its nudge runs out is left be', async () => {
    const w = await world();
    // A run on the template claims as its agent, so the claim reads as the run's, never its person's.
    const builder = await createAgent(w.t.ctx.db, { orgId: w.p.orgId, userId: w.p.userId, name: 'builder', client: 'vantage', host: null });
    const key = await w.order(w.session, [w.one], { seat: 'builder' });
    await w.pass();
    const until = new Date(Date.now() + 60_000).toISOString();
    await w.happen(w.one, { type: 'claimed', userId: w.p.userId, agentId: builder.id, until, run: 'sandbox-1' });
    await w.happen(w.one, { type: 'released', userId: w.p.userId, how: 'lost' });
    await w.pass();
    await w.happen(w.one, { type: 'claimed', userId: w.p.userId, agentId: builder.id, until, run: 'sandbox-1', back: true });
    await w.pass();
    await nudgeRanOut(w.t.ctx, w.p.orgId, (await w.item(key)).id, (await w.item(w.one)).id);
    const o = await w.item(key);
    expect([o.labels['move'], o.labels['tries'] ?? 0]).toEqual(['run', 0]);
  });

  test('ask: a goal\'s question makes the order the person\'s move, and its words reach the session', async () => {
    const w = await world();
    const key = await w.order(w.session, [w.one]);
    await w.pass();
    await w.happen(w.one, { type: 'asked', id: 'q1', text: 'Which cache, Redis or memory?', to: [{ kind: 'user', id: w.p.userId }], by: null });
    await w.pass();
    expect((await w.item(key)).labels['move']).toBe('person');
    expect((await w.news(key)).at(-1)).toBe(`${w.one} (Cache the prices) asks you: Which cache, Redis or memory?`);
  });
});

describe('an order wakes the conversation that wrote it', () => {
  test('a session on a machine: its listener hears the news, even once the order is done', async () => {
    const w = await world();
    const key = await w.order(w.session, [w.one]);
    await w.pass();
    const beat1 = await listenerBeat(w.t.ctx.db, { orgId: w.p.orgId, userId: w.p.userId, machine: 'laptop-1', apps: ['t3'] });
    expect(beat1).toEqual([expect.objectContaining({ item: key, run: 'run-a', seat: SEAT, news: `${w.one} (Cache the prices) is next. Open a worker on it on this machine.` })]);
    await move(w.t.ctx, w.p, w.one, { to: 'done' }, 'd1');
    await w.pass();
    const beat2 = await listenerBeat(w.t.ctx.db, { orgId: w.p.orgId, userId: w.p.userId, machine: 'laptop-1', apps: ['t3'] });
    expect(beat2.map((x) => x.news)).toEqual([`${w.one} (Cache the prices) is done. Every goal of the order is done.`]);
    expect(beat2[0]!.message).toBe(
      [
        `Vantage: your order ${key} (Ship the price cache) moved.`,
        `Shipped: ${w.one} (Cache the prices) is done. Every goal of the order is done.`,
        'Next: nothing starts now.',
        'Waits on you: nothing.',
        `Read ${key} and its goals on the hub, and act on what is yours. Then tell your person in a few lines, in this order, what shipped, what is next, and what waits on them.`,
      ].join('\n'),
    );
    // Another machine hears nothing of it.
    expect(await listenerBeat(w.t.ctx.db, { orgId: w.p.orgId, userId: w.p.userId, machine: 'laptop-2', apps: ['t3'] })).toEqual([]);
  });

  test('the woken turn hears what shipped, what is next, and what waits on its person, each in its own part', async () => {
    const w = await world();
    const three = (await put(w.t.ctx, w.p, { kind: `${w.own.slug}/tasks`, title: 'Price the shipping', owner: 'me' }, 'g3')).key;
    const key = await w.order(w.session, [w.one, w.two, three]);
    await w.pass();
    await move(w.t.ctx, w.p, w.one, { to: 'done' }, 'd1');
    await w.happen(three, { type: 'asked', id: 'q1', text: 'Which carrier?', to: [{ kind: 'user', id: w.p.userId }], by: null });
    await w.pass();
    const [wake] = await listenerBeat(w.t.ctx.db, { orgId: w.p.orgId, userId: w.p.userId, machine: 'laptop-1', apps: ['t3'] });
    const lines = wake!.message!.split('\n');
    expect(lines.slice(1, 4)).toEqual([
      `Shipped: ${w.one} (Cache the prices) is done.`,
      `Next: ${w.two} (Show the prices) is next. Open a worker on it on this machine.`,
      `Waits on you: ${three} (Price the shipping) asks you: Which carrier?`,
    ]);
    // A part with nothing in it is still said, so the turn tells all three.
    expect(wakeWords({ key, title: 'Ship the price cache' }, { shipped: [], next: [], waits: [] }).split('\n').slice(1, 4)).toEqual(['Shipped: nothing new.', 'Next: nothing starts now.', 'Waits on you: nothing.']);
  });

  test('a Sprout conversation takes the news as a message from the hub', async () => {
    const w = await world(SPROUT);
    const chat = await createConversation(w.t.ctx.db, { orgId: w.p.orgId, userId: w.p.userId }, 'claude-model');
    const key = await w.order({ ...w.p, conversation: chat.id }, [w.one]);
    await w.pass();
    // The order's log says what it told the conversation.
    expect(await w.news(key)).toEqual([`${w.one} (Cache the prices) is next. Open a worker on it on this machine.`]);
    const queued = await w.t.ctx.db.query<{ text: string; scheduled: boolean }>('select text, scheduled from sprout_queue where conversation_id = $1', [chat.id]);
    expect(queued.length).toBe(1);
    expect(queued[0]!.scheduled).toBe(true);
    expect(queued[0]!.text).toContain(`\nNext: ${w.one} (Cache the prices) is next.`);
  });

  test("once that conversation rolled into history, the news goes to the person's conversation of the day", async () => {
    const w = await world(SPROUT);
    const chat = await createConversation(w.t.ctx.db, { orgId: w.p.orgId, userId: w.p.userId }, 'claude-model');
    await w.t.ctx.db.query("update sprout_conversation_rows set day = '2026-01-02' where id = $1", [chat.id]);
    await w.order({ ...w.p, conversation: chat.id }, [w.one]);
    await w.pass();
    const where = await w.t.ctx.db.query<{ id: string; day: string | null }>('select c.id, c.day from sprout_queue q join sprout_conversations c on c.id = q.conversation_id');
    expect(where.length).toBe(1);
    expect(where[0]!.id).not.toBe(chat.id);
    expect(where[0]!.day).not.toBe('2026-01-02');
  });
});
