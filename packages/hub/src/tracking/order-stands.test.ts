/** An order's wake says where each open goal stands: who moves it, or who moves each item it waits on, and it never disagrees with the order's card on whose move it is (ORC-4026, VAN-5049). */
import { describe, expect, test } from 'bun:test';
import { world } from '../testing.ts';
import { createAgent } from '../auth/agents.ts';
import type { Principal } from '../auth/principal.ts';
import { findItem } from './access.ts';
import { listsFor } from './projects.ts';
import { cardOf } from './read.ts';
import { beat, endRun } from './liveness.ts';
import { SHAPED } from './footing-kit.ts';
import { link, move, put } from './write.ts';
import { claim } from './work.ts';
import { listenerBeat } from './wake.ts';
import { orderPass, workOut } from './order-check.ts';
import type { Goal } from './order-goals.ts';
import { wakeWords, type OrderNews } from './order.ts';
import { readDesk } from '../desk/read.ts';


const SEAT = { machine: 'laptop-1', app: 't3', thread: 'thread-1', session: 'session-1', dir: '/work/shop' };
const AGENTIC = 'title: Shop builds\nkind: { prefix: SB, name: Shop builds, base: agentic-work }\nviews: []\n';

/** Ada with a session on her laptop, her task list, and a Shop space whose builds Bob may own. */
const base = world(async (t) => {
  const ada = await t.bearer('ada');
  const bob = await t.bearer('bob');
  const p = ada.principal;
  const own = ((await t.json('/api/v1/workspaces', { headers: ada.headers })).body['workspaces'] as { id: string; slug: string; kind: string }[]).find((w) => w.kind === 'personal')!;
  await listsFor(t.ctx, own.id);
  const made = await t.json('/api/v1/workspaces', { method: 'POST', headers: ada.headers, body: JSON.stringify({ name: 'Shop' }) });
  const shop = (made.body['slug'] ?? (made.body['workspace'] as { slug: string } | undefined)?.slug) as string;
  expect((await t.json(`/api/v1/workspaces/${shop}/documents`, { method: 'POST', headers: ada.headers, body: JSON.stringify({ yaml: AGENTIC }) })).status).toBe(201);
  const agent = await createAgent(t.ctx.db, { orgId: p.orgId, userId: p.userId, name: 'vantage', client: 'vantage', host: 'laptop-1' });
  const session: Principal = { ...p, agent: { id: agent.id, label: 'vantage on laptop-1' }, surface: 'mcp', run: 'run-a' };
  await beat(t.ctx, session, undefined, SEAT);
  return { bob, own: { id: own.id, slug: own.slug }, p, session };
});

async function seeded() {
  const t = await base();
  const { bob, own, p, session } = t.made;
  let n = 0;
  /** A task of Ada's. */
  const task = async (title: string) => (await put(t.ctx, p, { kind: `${own.slug}/tasks`, title, owner: 'me' }, `t${n++}`)).key;
  /** A build with an approved plan, handed to `owner` once approved. */
  const build = async (title: string, owner?: string) => {
    const { key } = await put(t.ctx, p, { kind: 'SB', title, owner: 'me', labels: { size: 'small' }, body: SHAPED }, `b${n++}`);
    await move(t.ctx, p, key, { to: 'shaping' }, `s${n++}`);
    await move(t.ctx, p, key, { to: 'ready' }, `r${n++}`);
    if (owner) await put(t.ctx, p, { item: key, owner }, `o${n++}`);
    return key;
  };
  const waitsOn = (key: string, target: string) => link(t.ctx, p, key, { rel: 'waits-on', target }, `w-${key}-${target}`);
  const order = async (goals: readonly string[]) => {
    const { key } = await put(t.ctx, session, { kind: `${own.slug}/orders`, title: 'Ship the price cache' }, `o-${goals.join('-')}`);
    for (const g of goals) await link(t.ctx, session, key, { rel: 'waits-on', target: g }, `l-${key}-${g}`);
    return key;
  };
  const pass = () => orderPass(t.ctx, p.orgId);
  /** The words the newest pass would wake the order's conversation with, part by part. */
  const wake = async (key: string) => {
    const r = (await t.ctx.db.query<{ parts: OrderNews }>("select e.data -> 'parts' as parts from item_events e join items i on i.id = e.item_id where i.key = $1 and e.type = 'told' order by e.position desc limit 1", [key]))[0]!;
    const [, shipped, next, waits] = wakeWords({ key, title: 'Ship the price cache' }, r.parts).split('\n');
    return { shipped, next, waits };
  };
  /** Who the order's card says moves next. */
  const card = async (key: string) => (await cardOf(t.ctx, p, await findItem(t.ctx, p, key))).moving;
  /** The wake names what waits on its person, and the order's own card never does: each of those is a card of its own (VAN-3188). */
  const agree = async (key: string) => {
    const mover = await card(key);
    expect(mover?.kind === 'person' && mover.who === p.userId).toBe(false);
  };
  return { t, p, bob: bob.principal, task, build, waitsOn, order, pass, wake, card, agree };
}

describe("an order's wake says where each open goal stands", () => {
  test('a goal that waits on items names each one you move under Waits on you, and who moves the rest under Next', async () => {
    const w = await seeded();
    const price = await w.task('Pick the price source');
    const theirs = await w.build('Open the price feed', 'bob@example.com');
    const cache = await w.build('Cache the prices');
    const show = await w.build('Show the prices');
    await w.waitsOn(cache, price);
    await w.waitsOn(show, theirs);
    const key = await w.order([cache, show]);
    await w.pass();
    const wake = await w.wake(key);
    expect(wake.waits).toMatch(new RegExp(`^Waits on you: ${cache} \\(Cache the prices\\) waits on \\[${price} \\(Pick the price source\\)\\]\\([^)]*/work/${price}\\), which is yours to move\\.$`));
    expect(wake.next).toMatch(new RegExp(`^Next: ${show} \\(Show the prices\\) waits on \\[${theirs} \\(Open the price feed\\)\\]\\([^)]*/work/${theirs}\\), which \\S*bob\\S* moves next\\.$`, 'i'));
    await w.agree(key);
    // It is news to the session that wrote the order: a step of its person's that no wake said yet.
    const [heard] = await listenerBeat(w.t.ctx.db, { orgId: w.p.orgId, userId: w.p.userId, machine: 'laptop-1', apps: ['t3'] });
    expect(heard?.message).toContain(`which is yours to move`);
    // The Inbox asks for the step alone: the order has no move of its own to offer beside it.
    const { desk } = await readDesk(w.t.ctx, w.p, (slug) => slug);
    expect(desk.rows.map((r) => r.key)).toEqual([price]);
  });

  test('a goal that waits only on work others move says who moves it, as the order its person holds', async () => {
    const w = await seeded();
    const theirs = await w.build('Open the price feed', 'bob@example.com');
    const show = await w.build('Show the prices');
    await w.waitsOn(show, theirs);
    const key = await w.order([show]);
    await w.pass();
    const wake = await w.wake(key);
    expect(wake.waits).toMatch(new RegExp(`^Waits on you: ${show} \\(Show the prices\\) waits on \\[${theirs} .*, which \\S*bob\\S* moves next\\.$`, 'i'));
    expect(wake.next).toBe(`Next: No new item starts until ${show} (Show the prices) ships.`);
    await w.agree(key);
  });

  test('an order whose last goal is built and waits on you reads it under Waits on you, and Next says no new goal starts until it ships', async () => {
    const w = await seeded();
    const first = await w.task('Pick the price source');
    const last = await w.build('Cache the prices');
    const key = await w.order([first, last]);
    await w.pass();
    // The first goal is under way on the machine; nothing waits on its person.
    expect((await w.wake(key)).waits).toBe('Waits on you: nothing.');
    expect((await w.wake(key)).next).toBe(`Next: ${first} (Pick the price source) starts. Open a worker on it on this machine. ${last} (Cache the prices) starts. Open a worker on it on this machine.`);
    await w.agree(key);
    await move(w.t.ctx, w.p, first, { to: 'done' }, 'd1');
    // Its person built the last goal themselves and holds it.
    await move(w.t.ctx, w.p, last, { to: 'building' }, 'b-last');
    await w.pass();
    const wake = await w.wake(key);
    expect(wake.shipped).toBe(`Shipped: ${first} (Pick the price source) is done.`);
    expect(wake.next).toBe(`Next: No new item starts until ${last} (Cache the prices) ships.`);
    expect(wake.waits).toBe(`Waits on you: ${last} (Cache the prices) waits on you.`);
    await w.agree(key);
  });

  test('two goals that wait on nothing both start, whatever their place in the order', async () => {
    const w = await seeded();
    const one = await w.task('Pick the price source');
    const two = await w.task('Show the prices');
    const key = await w.order([one, two]);
    await w.pass();
    const wake = await w.wake(key);
    expect(wake.next).toBe(`Next: ${one} (Pick the price source) starts. Open a worker on it on this machine. ${two} (Show the prices) starts. Open a worker on it on this machine.`);
    expect(wake.waits).toBe('Waits on you: nothing.');
    await w.agree(key);
  });
  test('a goal that waits, held and let go by the session on it each turn, never wakes that session: it takes nothing back, and the move stays', async () => {
    const w = await seeded();
    const { session } = w.t.made;
    const theirs = await w.build('Open the price feed', 'bob@example.com');
    const show = await w.build('Show the prices');
    await w.waitsOn(show, theirs);
    const key = await w.order([show]);
    await w.pass();
    const woke = async () => (await w.t.ctx.db.query("select 1 from item_events e join items i on i.id = e.item_id where i.key = $1 and e.type = 'woke'", [key])).length;
    const moveOf = async () => (await findItem(w.t.ctx, w.p, key)).item.labels['move'];
    const [wokeBefore, moveBefore] = [await woke(), await moveOf()];
    // The session that waits on the goal holds it, then its turn ends, then a wake resumes it: three times over.
    await claim(w.t.ctx, session, show, undefined, 'c-show');
    for (let i = 0; i < 3; i++) {
      await w.pass();
      expect(await moveOf()).toBe(moveBefore);
      await endRun(w.t.ctx, session);
      await w.pass();
      expect((await beat(w.t.ctx, session, undefined, SEAT)).back).toEqual([]);
      await w.pass();
    }
    expect(await woke()).toBe(wokeBefore);
    expect(await moveOf()).toBe(moveBefore);
  });

  test('a goal its waiting session resumes is never started beside it, and starts once that session is gone', () => {
    const goal: Goal = { id: 'g1', key: 'SB-1', title: 'Cache the prices', class: 'in-progress', held: false, busy: false, asked: false, waits: false, run: 'run-a', ordered: false, lapsed: true, settling: false, tries: 0, resumes: true, parts: [], doneStates: ['done'], paused: false, fused: null, scope: null, stands: [] };
    const order = { id: 'o1', labels: {} };
    expect(workOut(order, [goal], [], new Set(), 'laptop-1').start).toEqual([]);
    expect(workOut(order, [{ ...goal, resumes: false }], [], new Set(), 'laptop-1').start.map((g) => g.key)).toEqual(['SB-1']);
  });

  test('a goal only its proof moves, whose run let go, never gets a worker, and the order is the hub\'s, not its person\'s', () => {
    const proof = 'the hub, to released once its proof arrives: no person or agent moves it on';
    const stand = { self: true, link: 'SB-1', key: 'SB-1', title: 'Cache the prices', url: '/work/SB-1', mine: false, working: false, hub: true, said: { self: `waits on ${proof}`, item: `which waits on ${proof}` } };
    const goal: Goal = { id: 'g1', key: 'SB-1', title: 'Cache the prices', class: 'in-progress', held: false, busy: false, asked: false, waits: false, run: 'run-a', ordered: false, lapsed: true, settling: false, tries: 0, resumes: false, parts: [], doneStates: ['done'], paused: false, fused: null, scope: null, stands: [stand] };
    const out = workOut({ id: 'o1', labels: {} }, [goal], [], new Set(), 'laptop-1');
    expect(out.start).toEqual([]);
    expect(out.move).toBe('proof');
    expect(out.parts.waits).toEqual([]);
    expect(out.parts.next).toEqual([`SB-1 (Cache the prices) waits on ${proof}.`]);
  });
});
