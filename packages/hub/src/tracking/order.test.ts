/** Orders (VAN-5049): what a person asked for is kept on the hub, a plain check carries it, and it wakes the conversation that wrote it. */
import { SHARED_HOST } from '../sprout/hosts.ts';
import { describe, expect, test } from 'bun:test';
import { world, type TestOptions } from '../testing.ts';
import { createAgent } from '../auth/agents.ts';
import type { Principal } from '../auth/principal.ts';
import { createConversation } from '../sprout/store.ts';
import { chatsOn, placeChats } from '../sprout/testing.ts';
import { findItem } from './access.ts';
import { itemTransaction } from './feed.ts';
import { kindNamed } from './kinds.ts';
import { listsFor } from './projects.ts';
import { commitItem } from '../text/items.ts';
import { beat } from './liveness.ts';
import { link, move, put } from './write.ts';
import { answerQuestion } from './questions.ts';
import { LET_GO, TRY_AGAIN } from './hub-questions.ts';
import { append, HUB, stateById } from './store.ts';
import { listenerBeat } from './wake.ts';
import { NUDGE_MINUTES, nudgeRanOut, orderPass } from './order-check.ts';
import { startItem } from './start.ts';
import { mine } from './mine.ts';
import { claim } from './work.ts';
import { putBudget, standings } from './budget.ts';
import { inventoryOf } from '../catalog/inventory.ts';
import { moversOf } from './movers.ts';
import type { EventData } from './state.ts';

const SEAT = { machine: 'laptop-1', app: 't3', thread: 'thread-1', session: 'session-1', dir: '/work/shop' };
const SPROUT = { AI_API_KEY: 'sk-test', AI_BASE_URL: 'https://models.example.com/v1', AI_MODEL: 'claude-model' };

/** A person with their space's lists, a session of theirs on a laptop, and two tasks to order. */
const desk = world(async (t) => {
  const ada = await t.bearer('ada');
  const p = ada.principal;
  const own = ((await t.json('/api/v1/workspaces', { headers: ada.headers })).body['workspaces'] as { id: string; slug: string; kind: string }[]).find((w) => w.kind === 'personal')!;
  await listsFor(t.ctx, own.id);
  const agent = await createAgent(t.ctx.db, { orgId: p.orgId, userId: p.userId, name: 'vantage', client: 'vantage', host: 'laptop-1' });
  const session: Principal = { ...p, agent: { id: agent.id, label: 'vantage on laptop-1' }, surface: 'mcp', run: 'run-a' };
  await beat(t.ctx, session, undefined, SEAT);
  const one = (await put(t.ctx, p, { kind: `${own.slug}/tasks`, title: 'Cache the prices', owner: 'me' }, 'g1')).key;
  const two = (await put(t.ctx, p, { kind: `${own.slug}/tasks`, title: 'Show the prices', owner: 'me' }, 'g2')).key;
  return { ada, p, own, session, one, two };
});

async function seeded(over: TestOptions = {}) {
  const t = await desk(over);
  const { p, own } = t.made;
  /** An order of the goals, written by `by`, its labels as given. */
  const order = async (by: Principal, goals: readonly string[], labels: Record<string, string | number> = {}) => {
    const { key } = await put(t.ctx, by, { kind: `${own.slug}/orders`, title: 'Ship the price cache', labels, waits: goals }, `o-${goals.join('-')}`);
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
  /** What the hub told the conversation that wrote the order, oldest first; `all` keeps the lines it logged without telling. */
  const news = async (key: string, all = false) => (await t.ctx.db.query<{ news: string }>(`select e.data ->> 'news' as news from item_events e join items i on i.id = e.item_id where i.key = $1 and e.type = 'told' ${all ? '' : "and not (e.data ? 'quiet')"} order by e.position`, [key])).map((r) => r.news);
  return { t, ...t.made, order, item, pass, happen, news };
}

describe('the order kind', () => {
  test("a space gets its Orders list with its first order; the order is its writer's, stamped with where it was written; a space the writer only reads takes none", async () => {
    const w = await seeded();
    expect(await kindNamed(w.t.ctx.db, w.p.orgId, `${w.own.slug}/orders`)).toBeUndefined();
    // A label naming another conversation is never taken: the hub stamps the one that wrote it.
    const key = await w.order(w.session, [w.one], { from: 'sprout:someone-else', move: 'person', tries: 'ADA-1:4' });
    const o = await w.item(key);
    expect([o.labels, o.owner, o.state]).toEqual([{ from: 'run:run-a' }, { kind: 'user', id: w.p.userId }, 'open']);
    const list = (await kindNamed(w.t.ctx.db, w.p.orgId, `${w.own.slug}/orders`))!;
    expect([list.name, list.builtin, list.workspace_id]).toEqual(['Orders', 'order', w.own.id]);
    const chat = await put(w.t.ctx, { ...w.p, conversation: 'conv-1' }, { kind: `${w.own.slug}/orders`, title: 'Tidy the docs' }, 'o-chat');
    expect((await w.item(chat.key)).labels['from']).toBe('sprout:conv-1');
    const made = await commitItem(w.t.ctx, w.p, { create: true, prefix: `${w.own.slug}/orders` }, '---\ntitle: Ship the price cache\nlabels:\n  seat: builder\n---\nCache the prices.\n', undefined);
    expect((await w.item(made.address)).labels).toEqual({ seat: 'builder' });
    const bob = await w.t.bearer('bob');
    await expect(put(w.t.ctx, bob.principal, { kind: `${w.own.slug}/orders`, title: 'Not mine to order' }, 'b1')).rejects.toThrow();
    expect((await w.t.ctx.db.query("select 1 from item_kinds where address like '%/orders'")).length).toBe(1);
    // An order and its goals land in one act: a goal that cannot be read leaves no empty order behind.
    const before = (await w.t.ctx.db.query("select 1 from items i join item_kinds k on k.id = i.kind_id where k.address like '%/orders'")).length;
    await expect(put(w.t.ctx, w.p, { kind: `${w.own.slug}/orders`, title: 'Ship what is not there', waits: [w.one, 'NOPE-404'] }, 'o-missing')).rejects.toThrow();
    expect((await w.t.ctx.db.query("select 1 from items i join item_kinds k on k.id = i.kind_id where k.address like '%/orders'")).length).toBe(before);
    expect((await w.item(key)).links.filter((l) => l.rel === 'waits-on')).toHaveLength(1);
  });
});

describe('the check carries an order', () => {
  test('it starts every item that waits on nothing, starts a held item in the pass its blocker ships, never repeats itself, and finishes when the last item closes', async () => {
    const w = await seeded();
    const task = async (title: string, key: string) => (await put(w.t.ctx, w.p, { kind: `${w.own.slug}/tasks`, title, owner: 'me' }, key)).key;
    const three = await task('Price the shipping', 'g3');
    const four = await task('Weigh the parcels', 'g4');
    const five = await task('Print the labels', 'g5');
    await link(w.t.ctx, w.p, four, { rel: 'waits-on', target: w.one }, 'w4');
    await link(w.t.ctx, w.p, five, { rel: 'waits-on', target: w.two }, 'w5');
    // Two items that would wait on each other, straight or through a third, are refused with both named: neither could ever start.
    await expect(link(w.t.ctx, w.p, w.one, { rel: 'waits-on', target: four }, 'loop')).rejects.toThrow(`${four} already waits on ${w.one}`);
    const all = [w.two, w.one, three, four, five];
    const handed = async () => Promise.all(all.map(async (k) => Boolean((await w.item(k)).delegate)));
    // Five items, two of them waiting: three start, with no switch on the order.
    const key = await w.order(w.session, all);
    await w.pass();
    expect(await handed()).toEqual([true, true, true, false, false]);
    expect((await w.item(key)).labels).toEqual({ from: 'run:run-a', move: 'machine' });
    expect(await w.news(key)).toHaveLength(1);
    // Its own events, a rename, and a note tell the conversation nothing new.
    await put(w.t.ctx, w.p, { item: w.one, title: 'Cache the prices for a day' }, 'r1');
    await w.happen(w.one, { type: 'noted', text: 'Use the old colours.' });
    await w.pass();
    expect(await w.news(key)).toHaveLength(1);
    // The blocker ships, and the item it held starts in the same pass; the other held item still waits.
    await move(w.t.ctx, w.p, w.two, { to: 'done' }, 'd2');
    await w.pass();
    expect(await handed()).toEqual([true, true, true, false, true]);
    expect((await w.news(key)).at(-1)).toContain(`${five} (Print the labels) starts`);
    for (const k of [w.one, three, five]) await move(w.t.ctx, w.p, k, { to: 'done' }, `d-${k}`);
    await w.pass();
    expect(await handed()).toEqual([true, true, true, true, true]);
    await move(w.t.ctx, w.p, four, { to: 'done' }, 'd4');
    await w.pass();
    expect((await w.item(key)).state).toBe('done');
  });

  test('a run on the machine that stops wakes the conversation', async () => {
    const w = await seeded();
    const key = await w.order(w.session, [w.one, w.two]);
    await w.pass();
    await w.happen(w.one, { type: 'released', userId: w.p.userId, how: 'lapsed' });
    await w.pass();
    expect((await w.item(key)).labels['move']).toBe('machine');
    expect((await w.news(key)).at(-1)).toContain(`The run on ${w.one} (Cache the prices) stopped`);
    expect((await mine(w.t.ctx, w.p)).machine.rows.map((r) => r.key)).toEqual([key]);
  });

  test('a person stops an order in words, and the check never starts its goals again', async () => {
    const w = await seeded();
    await link(w.t.ctx, w.p, w.two, { rel: 'waits-on', target: w.one }, 'w2');
    const key = await w.order(w.session, [w.one, w.two]);
    await w.pass();
    await move(w.t.ctx, w.p, key, { to: 'stopped', note: 'The cache can wait a week.' }, 's1');
    await move(w.t.ctx, w.p, w.one, { to: 'done' }, 'd1');
    await w.pass();
    expect((await w.item(key)).state).toBe('stopped');
    expect((await w.item(w.two)).delegate).toBeFalsy();
  });

  test('an order in a team space is a row in the catalog, its mover the same fold as its move (ORC-4026)', async () => {
    const w = await seeded();
    expect((await w.t.json('/api/v1/workspaces', { method: 'POST', headers: w.ada.headers, body: JSON.stringify({ name: 'Shop' }) })).status).toBe(201);
    const { key } = await put(w.t.ctx, w.session, { kind: 'shop/orders', title: 'Ship the shop cache' }, 'o-shop');
    await link(w.t.ctx, w.session, key, { rel: 'waits-on', target: w.one }, 'l-shop');
    await w.pass();
    const rows = await inventoryOf(w.t.ctx.db, w.p.orgId, 'https://hub.example', { members: false, movers: await moversOf(w.t.ctx, w.p.orgId) });
    const row = rows.find((e) => e.blueprint.endsWith('item') && e.title.startsWith(`${key} `));
    expect(row?.fields).toMatchObject({ state: 'open', mover: 'machine', mover_id: 'ada@example.com' });
  });

  test('mend: a goal on a template starts again once, quietly, and its second stop asks the person on that goal', async () => {
    const w = await seeded();
    await createAgent(w.t.ctx.db, { orgId: w.p.orgId, userId: w.p.userId, name: 'builder', client: 'vantage', host: null });
    const key = await w.order(w.session, [w.one], { seat: 'builder' });
    await w.pass();
    expect((await w.item(key)).labels['move']).toBe('run');
    await w.happen(w.one, { type: 'run-ended', run: 'sandbox-1', outcome: 'failed' });
    await w.pass();
    expect((await w.item(key)).labels['tries']).toBe(`${w.one}:1`);
    expect(await w.news(key)).toEqual([]);
    expect(await w.news(key, true)).toHaveLength(2);
    await w.happen(w.one, { type: 'released', userId: w.p.userId, how: 'lapsed' });
    await w.pass();
    const o = await w.item(key);
    expect([o.labels['move'], o.labels['tries'], o.questions.length, (await w.item(w.one)).questions.length, (await w.news(key)).length]).toEqual(['person', `${w.one}:2`, 0, 1, 1]);
    await move(w.t.ctx, w.p, w.one, { to: 'done' }, 'd1');
    await w.pass();
    expect((await w.item(key)).state).toBe('done');
  });

  test('mend: a stop counts against its own item, so one that stops twice holds no other, and its person says to try it again or let it go', async () => {
    const w = await seeded();
    await createAgent(w.t.ctx.db, { orgId: w.p.orgId, userId: w.p.userId, name: 'builder', client: 'vantage', host: null });
    const key = await w.order(w.session, [w.one, w.two], { seat: 'builder' });
    const fail = (k: string, run: string) => w.happen(k, { type: 'run-ended', run, outcome: 'failed' });
    const asked = async () => Promise.all([w.one, w.two].map(async (k) => (await w.item(k)).questions.length));
    /** The items the order's last pass started. */
    const started = async () => (await w.t.ctx.db.query<{ started: string[] | null }>("select e.data -> 'started' as started from item_events e join items i on i.id = e.item_id where i.key = $1 and e.type = 'told' order by e.position desc limit 1", [key]))[0]?.started ?? [];
    await w.pass();
    // Each stops once: two stops, and nobody is asked.
    await fail(w.one, 's1');
    await fail(w.two, 's2');
    await w.pass();
    expect([(await w.item(key)).labels['tries'], await asked()]).toEqual([`${w.one}:1,${w.two}:1`, [0, 0]]);
    // Its machine starting again cuts the other off: that is no try of the item's, so it starts again and nobody is asked.
    await w.happen(w.two, { type: 'released', userId: w.p.userId, how: 'restarted', note: 'the runner on laptop-1 started again while it worked' });
    await w.pass();
    expect([(await w.item(key)).labels['tries'], await asked(), (await started()).includes((await w.item(w.two)).id)]).toEqual([`${w.one}:1,${w.two}:1`, [0, 0], true]);
    // One stops again: it is asked of its person, and a free item that joins still starts.
    await fail(w.one, 's3');
    const three = (await put(w.t.ctx, w.p, { kind: `${w.own.slug}/tasks`, title: 'Price the shipping', owner: 'me' }, 'g3')).key;
    await link(w.t.ctx, w.session, key, { rel: 'waits-on', target: three }, 'l3');
    await w.pass();
    expect([await asked(), Boolean((await w.item(three)).delegate), (await w.item(key)).labels['move']]).toEqual([[1, 0], true, 'person']);
    // Asked, it is not started again, however long it sits.
    await w.t.ctx.db.query(`update item_events set at = at - make_interval(mins => ${NUDGE_MINUTES + 1}) where item_id = $1`, [(await w.item(w.one)).id]);
    await w.happen(three, { type: 'noted', text: 'Reading the rates.' });
    await w.pass();
    expect(await started()).not.toContain((await w.item(w.one)).id);
    // Try it again: its count ends, and it starts.
    await answerQuestion(w.t.ctx, w.p, w.one, { option: TRY_AGAIN }, 'a1');
    await w.pass();
    expect([(await w.item(key)).labels['tries'], await started()]).toEqual([`${w.two}:1`, [(await w.item(w.one)).id]]);
    const stopsTwice = async (a: string, b: string) => {
      for (const run of [a, b]) {
        await fail(w.one, run);
        await w.pass();
      }
    };
    // A press of Start on the item is the same answer: its card closes, its count ends, and it starts.
    await stopsTwice('s4', 's5');
    expect(await asked()).toEqual([1, 0]);
    await startItem(w.t.ctx, w.p, w.one, false, 'press');
    await w.pass();
    expect([await asked(), (await w.item(key)).labels['tries'], await started()]).toEqual([[0, 0], `${w.two}:1`, [(await w.item(w.one)).id]]);
    // Let it go: it leaves the order, which goes on without it.
    await stopsTwice('s6', 's7');
    await answerQuestion(w.t.ctx, w.p, w.one, { option: LET_GO }, 'a2');
    await w.pass();
    const left = (await w.item(key)).links.filter((l) => l.rel === 'waits-on').map((l) => l.target);
    expect([left.includes((await w.item(w.one)).id), left.length, (await w.item(key)).labels['tries']]).toEqual([false, 2, `${w.two}:1`]);
  });

  test('mend: a run that goes quiet is nudged, then its goal starts again, then the person is asked', async () => {
    const w = await seeded();
    // A run on the template claims as its agent, so the claim reads as the run's, never its person's.
    const builder = await createAgent(w.t.ctx.db, { orgId: w.p.orgId, userId: w.p.userId, name: 'builder', client: 'vantage', host: null });
    const key = await w.order(w.session, [w.one], { seat: 'builder' });
    await w.pass();
    const until = new Date(Date.now() + 60_000).toISOString();
    await w.happen(w.one, { type: 'claimed', userId: w.p.userId, agentId: builder.id, until, run: 'sandbox-1' });
    await w.pass();
    await w.happen(w.one, { type: 'released', userId: w.p.userId, how: 'lost' });
    await w.pass();
    const notes = await w.t.ctx.db.query<{ to: string }>("select e.data ->> 'to' as to from item_events e join items i on i.id = e.item_id where i.key = $1 and e.type = 'noted'", [w.one]);
    expect(notes).toEqual([{ to: 'sandbox-1' }]);
    const job = await w.t.ctx.db.query<{ payload: { order: string; goal: string }; wait: number }>("select payload, extract(epoch from run_at - now()) as wait from jobs where kind = 'order-pass' and payload ? 'goal'");
    expect(job.length).toBe(1);
    expect(Number(job[0]!.wait)).toBeGreaterThan((NUDGE_MINUTES - 1) * 60);
    expect([(await w.item(key)).labels['move'], (await w.item(key)).labels['tries'] ?? 0]).toEqual(['run', 0]);
    await nudgeRanOut(w.t.ctx, w.p.orgId, job[0]!.payload.order, job[0]!.payload.goal);
    expect((await w.item(key)).labels['tries']).toBe(`${w.one}:1`);
    await w.happen(w.one, { type: 'run-ended', run: 'sandbox-2', outcome: 'failed' });
    await w.pass();
    const o = await w.item(key);
    expect([o.labels['move'], o.labels['tries'], (await w.item(w.one)).questions.length]).toEqual(['person', `${w.one}:2`, 1]);
  });

  test('mend: a quiet run that comes back before its nudge runs out is never started twice', async () => {
    const w = await seeded();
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
});

describe('an order wakes the conversation that wrote it', () => {
  test("a session's listener on its own machine hears what shipped, what is next, and what waits on its person; another machine hears nothing", async () => {
    const w = await seeded();
    const three = (await put(w.t.ctx, w.p, { kind: `${w.own.slug}/tasks`, title: 'Price the shipping', owner: 'me' }, 'g3')).key;
    const key = await w.order(w.session, [w.one, w.two, three]);
    await w.pass();
    const beat1 = await listenerBeat(w.t.ctx.db, { orgId: w.p.orgId, userId: w.p.userId, machine: 'laptop-1', apps: ['t3'] });
    expect(beat1).toEqual([expect.objectContaining({ item: key, run: 'run-a', seat: SEAT })]);
    await move(w.t.ctx, w.p, w.one, { to: 'done' }, 'd1');
    await w.happen(three, { type: 'asked', id: 'q1', text: 'Which carrier?', to: [{ kind: 'user', id: w.p.userId }], by: null });
    await w.pass();
    expect((await w.item(key)).labels['move']).toBe('person');
    const [wake] = await listenerBeat(w.t.ctx.db, { orgId: w.p.orgId, userId: w.p.userId, machine: 'laptop-1', apps: ['t3'] });
    const lines = wake!.message!.split('\n');
    expect([lines[1], lines[2], lines[3]].map((l) => l!.split(':')[0])).toEqual(['Shipped', 'Next', 'Waits on you']);
    expect(lines[1]).toContain(w.one);
    expect(lines[2]).toContain(w.two);
    expect(lines[3]).toContain('Which carrier?');
    expect(await listenerBeat(w.t.ctx.db, { orgId: w.p.orgId, userId: w.p.userId, machine: 'laptop-2', apps: ['t3'] })).toEqual([]);
  });

  test('with no conversation open, each goal starts on the machine its person named as a host, and a start wakes nothing (ORC-0077 point 14)', async () => {
    const w = await seeded({ env: SPROUT });
    const as = { ...w.ada.headers, origin: new URL(w.t.ctx.config.PUBLIC_URL).origin };
    const text = (await w.t.json('/api/v1/text/read?address=sprout', { headers: as })).body['text'] as string;
    expect((await w.t.json('/api/v1/text/write', { method: 'POST', headers: as, body: JSON.stringify({ writes: [{ address: 'sprout', text: text.replace('own_machines: false', 'own_machines: true') }] }) })).status).toBe(200);
    expect((await w.t.json(`/api/v1/hosts/${SEAT.machine}`, { method: 'PUT', headers: as })).status).toBe(200);
    const runs = () => w.t.ctx.db.query<{ host: string; href: string }>("select c.host, a.body -> 'about' ->> 'href' as href from sprout_conversations c join sprout_events a on a.conversation_id = c.id and a.body ->> 'kind' = 'about' order by c.created_at");
    const key = await w.order(w.session, [w.one, w.two]);
    await w.pass();
    expect(await w.t.ctx.db.query("select 1 from item_events e join items i on i.id = e.item_id where i.key = $1 and e.type = 'woke'", [key])).toHaveLength(0);
    expect(await w.news(key)).toHaveLength(0);
    await move(w.t.ctx, w.p, w.one, { to: 'done' }, 'd1');
    await w.pass();
    const started = await runs();
    expect(started.map((r) => r.host)).toEqual([SEAT.machine, SEAT.machine]);
    expect(started.map((r) => r.href.endsWith(`/work/${w.one}`) || r.href.endsWith(`/work/${w.two}`))).toEqual([true, true]);
  });

  test('a Sprout conversation takes the news as a message from the hub', async () => {
    const w = await seeded({ env: SPROUT });
    const chat = await createConversation(w.t.ctx.db, { orgId: w.p.orgId, userId: w.p.userId }, 'claude-model', SHARED_HOST);
    await w.order({ ...w.p, conversation: chat.id }, [w.one]);
    await w.pass();
    const queued = await w.t.ctx.db.query<{ text: string; scheduled: boolean }>('select text, scheduled from sprout_queue where conversation_id = $1', [chat.id]);
    expect(queued.map((q) => q.scheduled)).toEqual([true]);
    expect(queued[0]!.text).toContain(`\nNext: ${w.one} (Cache the prices) starts.`);
  });

  test("once that conversation rolled into history, or when no conversation wrote the order, the news goes to the person's conversation of the day", async () => {
    const w = await seeded(chatsOn({ env: SPROUT }));
    await placeChats(w.t.ctx);
    const chat = await createConversation(w.t.ctx.db, { orgId: w.p.orgId, userId: w.p.userId }, 'claude-model', SHARED_HOST);
    await w.t.ctx.db.query("update sprout_conversation_rows set day = '2026-01-02' where id = $1", [chat.id]);
    await w.order({ ...w.p, conversation: chat.id }, [w.one]);
    await w.pass();
    const where = await w.t.ctx.db.query<{ id: string; day: string | null }>('select c.id, c.day from sprout_queue q join sprout_conversations c on c.id = q.conversation_id');
    expect(where.length).toBe(1);
    expect(where[0]!.id).not.toBe(chat.id);
    expect(where[0]!.day).not.toBe('2026-01-02');
    // An order started in a browser has no conversation to wake, and no conversation stands for its program: its news is not lost.
    const browser = await w.order(w.p, [w.two]);
    await w.pass();
    const heard = await w.t.ctx.db.query<{ id: string }>("select q.conversation_id as id from sprout_queue q where q.text like '%your order ' || $1 || ' %'", [browser]);
    expect(heard.map((q) => q.id)).toEqual([where[0]!.id]);
  });
});

describe('fuses hold what an order starts (VAN-3200)', () => {
  test('past the estate builder limit a start waits held, says what fills it, and starts once a builder lets go', async () => {
    const w = await seeded();
    await w.t.ctx.db.query("insert into scopes (org_id, id, name, kind, facets, profile, origin) values ($1, 'shop', 'Shop', 'department', '{}', '{}', 'hub')", [w.p.orgId]);
    await w.t.ctx.db.query(`insert into steering (org_id, scope, rules, lineup, set_by) values ($1, 'shop', '{"builders": 1}', '{}', $2)`, [w.p.orgId, w.p.userId]);
    const first = await w.order(w.session, [w.one]);
    await w.pass();
    expect((await w.item(w.one)).delegate).toBeTruthy();
    const second = await w.order(w.session, [w.two]);
    await w.pass();
    expect((await w.item(w.two)).delegate).toBeFalsy();
    expect((await w.item(second)).labels['move']).toBe('held');
    expect((await w.news(second, true)).at(-1)).toContain(`Paused: shop runs 1 builder at once, and ${w.one} (Cache the prices) is at work`);
    await move(w.t.ctx, w.p, w.one, { to: 'done' }, 'd1');
    await w.pass();
    expect((await w.item(first)).state).toBe('done');
    expect((await w.item(w.two)).delegate).toBeTruthy();
    expect((await w.item(second)).labels['move']).toBe('machine');
  });

  test("the house's cap reads what runs spent so far, holds every start, tells the builder at work, and its person hears one line once", async () => {
    const w = await seeded();
    await claim(w.t.ctx, w.session, w.one, undefined, 'c1');
    await w.t.ctx.db.query("insert into run_spend (org_id, run, usage, tokens, usd) values ($1, 'run-a', '[]', 1000, 2.5)", [w.p.orgId]);
    await putBudget(w.t.ctx.db, w.p.orgId, { subject: { house: true }, measure: 'money', amount: 1, currency: 'USD', span: 'month', setBy: w.p.userId });
    expect((await standings(w.t.ctx.db, w.p.orgId, [{ house: true }]))[0]!.spent).toBe(2.5);
    const key = await w.order(w.session, [w.two]);
    await w.pass();
    await w.pass();
    expect((await w.item(w.two)).delegate).toBeFalsy();
    expect((await w.item(key)).labels['move']).toBe('held');
    expect((await w.news(key, true)).at(-1)).toContain("Paused: the house's spend cap is reached, 1 USD this month, and 2.50 USD is used");
    const told = await w.t.ctx.db.query<{ to: string }>("select e.data ->> 'to' as to from item_events e join items i on i.id = e.item_id where i.key = $1 and e.type = 'noted' and e.data ->> 'text' like 'The house''s spend cap is reached%'", [w.one]);
    expect(told.map((r) => r.to)).toEqual(['run-a']);
    const notes = await w.t.ctx.db.query<{ title: string; body: string }>("select title, body from notifications where user_id = $1 and kind = 'refused'", [w.p.userId]);
    expect(notes).toEqual([{ title: "Agents used 2.50 USD of the house's cap of 1 USD this month", body: 'No new builder starts until the month turns or an admin raises the cap.\n\n/admin/money#caps' }]);
    // Raising the cap lets the held order start, with no other act.
    await putBudget(w.t.ctx.db, w.p.orgId, { subject: { house: true }, measure: 'money', amount: 10, currency: 'USD', span: 'month', setBy: w.p.userId });
    await w.pass();
    expect((await w.item(w.two)).delegate).toBeTruthy();
  });
});
