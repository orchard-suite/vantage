/** An order over roadmap goals that rest (VAN-3164) and streams that fill (VAN-3165): it goes on, or says why not. */
import { describe, expect, test } from 'bun:test';
import { world } from '../testing.ts';
import { createAgent } from '../auth/agents.ts';
import type { Principal } from '../auth/principal.ts';
import { findItem } from './access.ts';
import { itemTransaction } from './feed.ts';
import { listsFor } from './projects.ts';
import { beat } from './liveness.ts';
import { hold, link, put, release } from './write.ts';
import { append, HUB, stateById } from './store.ts';
import { lookAgain, NUDGE_MINUTES, orderPass } from './order-check.ts';
import type { EventData } from './state.ts';
import type { OrderNews } from './order.ts';


const PLAN = `title: Platform roadmap
kind: { prefix: PLAN, name: Platform roadmap, base: roadmap-item, parts: [PLAN] }
views: []
`;
const SEAT = { machine: 'laptop-1', app: 't3', thread: 'thread-1', session: 'session-1', dir: '/work/shop' };

const base = world(async (t) => {
  const ada = await t.bearer('ada');
  const p = ada.principal;
  const own = ((await t.json('/api/v1/workspaces', { headers: ada.headers })).body['workspaces'] as { id: string; slug: string; kind: string }[]).find((w) => w.kind === 'personal')!;
  await listsFor(t.ctx, own.id);
  expect((await t.json(`/api/v1/workspaces/${own.slug}/documents`, { method: 'POST', headers: ada.headers, body: JSON.stringify({ yaml: PLAN }) })).status).toBe(201);
  const agent = await createAgent(t.ctx.db, { orgId: p.orgId, userId: p.userId, name: 'vantage', client: 'vantage', host: 'laptop-1' });
  const session: Principal = { ...p, agent: { id: agent.id, label: 'vantage on laptop-1' }, surface: 'mcp', run: 'run-a' };
  await beat(t.ctx, session, undefined, SEAT);
  return { own, p, session };
});

async function seeded() {
  const t = await base();
  const { own, p, session } = t.made;
  let n = 0;
  /** A roadmap item, under an outcome when one is named. */
  const plan = async (title: string, parent?: string): Promise<string> => (await put(t.ctx, p, { kind: 'PLAN', title, owner: 'me', place: 'last', ...(parent ? { parent } : {}) }, `p${++n}`)).key;
  /** An item started, then let go: it rests. */
  const rest = async (key: string): Promise<void> => {
    await hold(t.ctx, p, key, 'me', `h-${key}`);
    await release(t.ctx, p, key, 'me', `x-${key}`);
    expect((await item(key)).state).toBe('resting');
  };
  const order = async (goals: readonly string[]): Promise<string> => {
    const { key } = await put(t.ctx, session, { kind: `${own.slug}/orders`, title: 'Ship the price cache' }, `o-${goals.join('-')}`);
    for (const g of goals) await link(t.ctx, session, key, { rel: 'waits-on', target: g }, `l-${key}-${g}`);
    return key;
  };
  const item = async (key: string) => (await findItem(t.ctx, p, key)).item;
  const pass = () => orderPass(t.ctx, p.orgId);
  const happen = async (key: string, data: EventData) => {
    const id = (await item(key)).id;
    await itemTransaction(t.ctx.db, async (tx) => {
      await append(tx, { orgId: p.orgId, itemId: id, before: await stateById(tx, id, true), data, actor: HUB, key: undefined, answer: 'test', named: () => [] });
    });
  };
  /** Every part the order was told, oldest first. */
  const told = async (key: string) => (await t.ctx.db.query<{ parts: OrderNews }>("select e.data -> 'parts' as parts from item_events e join items i on i.id = e.item_id where i.key = $1 and e.type = 'told' order by e.position", [key])).map((r) => r.parts);
  /** Moves every event on the item back past the look-back's wait, as if that much time went by. */
  const age = async (key: string) => {
    await t.ctx.db.query(`update item_events set at = at - make_interval(mins => ${NUDGE_MINUTES + 1}) where item_id = $1`, [(await item(key)).id]);
  };
  return { t, p, plan, rest, order, item, pass, happen, told, age };
}

describe('an order goes on past goals paused, or says why not (VAN-3164, VAN-3165)', () => {
  test('a goal paused nobody holds is not under way: beside a shipped goal, the planned goal starts', async () => {
    const w = await seeded();
    const done = await w.plan('Cache the price list');
    await w.happen(done, { type: 'moved', from: 'planned', to: 'shipped', class: 'done' });
    const planned = await w.plan('Read prices through the cache', await w.plan('Prices answer from a cache'));
    const resting = await w.plan('Retire the old API', await w.plan('The old API retires'));
    await w.rest(resting);
    const key = await w.order([done, planned, resting]);
    await w.pass();
    expect((await w.item(planned)).delegate).toBeTruthy();
    expect((await w.item(key)).labels['move']).toBe('machine');
    // The goal at rest waits its turn behind the one that starts.
    expect((await w.told(key)).flatMap((x) => x.next)).toEqual([expect.stringContaining(`${planned} (Read prices through the cache) is next`), `${resting} (Retire the old API) waits its turn.`]);
  });

  test('a goal paused starts in its turn: when the goal before it ships, the order names it next, once, through its proof moving it, and says each part that ships', async () => {
    const w = await seeded();
    const first = await w.plan('Cache the price list', await w.plan('Prices answer from a cache'));
    const resting = await w.plan('Retire the old API', await w.plan('The old API retires'));
    await w.rest(resting);
    const key = await w.order([first, resting]);
    await w.pass();
    expect((await w.item(first)).delegate).toBeTruthy();
    await w.happen(first, { type: 'moved', from: 'planned', to: 'shipped', class: 'done' });
    await w.pass();
    const after = (await w.told(key)).at(-1)!;
    expect(after.shipped).toEqual([`${first} (Cache the price list) is done.`]);
    expect(after.next).toEqual([expect.stringContaining(`${resting} (Retire the old API) is next`)]);
    expect((await w.item(key)).labels['move']).toBe('machine');
    // Started by the order, it is under way for it: a later pass starts it no more.
    await w.happen(resting, { type: 'noted', text: 'Reading the old API.' });
    await w.pass();
    // Nor does its proof moving it, as its parts are held and let go; a part that ships is news.
    const part = await w.plan('Move the readers off the old API', resting);
    await w.happen(resting, { type: 'moved', from: 'resting', to: 'building', class: 'in-progress' });
    await w.happen(resting, { type: 'moved', from: 'building', to: 'resting', class: 'in-progress' });
    await w.pass();
    await w.happen(part, { type: 'moved', from: 'planned', to: 'shipped', class: 'done' });
    await w.pass();
    expect((await w.told(key)).flatMap((x) => x.next).filter((l) => l.includes(`${resting} (Retire the old API) is next`))).toHaveLength(1);
    expect((await w.told(key)).at(-1)!.shipped).toEqual([`${part} (Move the readers off the old API), a part of ${resting}, is done.`]);
  });

  test("when the next goal's initiative is full, the wake names what fills it, under what waits on the person, and it is their move", async () => {
    const w = await seeded();
    const outcome = await w.plan('Prices answer from a cache');
    const filling = await w.plan('Cache the price list', outcome);
    await w.rest(filling);
    const next = await w.plan('Read prices through the cache', outcome);
    const key = await w.order([next]);
    await w.pass();
    expect((await w.item(next)).delegate).toBeFalsy();
    const parts = (await w.told(key)).at(-1)!;
    expect(parts.next).toEqual([`No new goal starts until ${next} (Read prices through the cache) ships.`]);
    expect(parts.waits).toEqual([expect.stringContaining(`${next} waits: the initiative of [${outcome} (Prices answer from a cache)]`)]);
    expect(parts.waits[0]).toContain(`[${filling} (Cache the price list)]`);
    expect(parts.waits[0]).toContain('nobody holds it');
    expect((await w.item(key)).labels['move']).toBe('person');
  });

  test('a goal that ships is said once: reported, then shipped, gives one line', async () => {
    const w = await seeded();
    const goal = await w.plan('Cache the price list');
    const key = await w.order([goal, await w.plan('Read prices through the cache')]);
    await w.pass();
    await w.happen(goal, { type: 'moved', from: 'planned', to: 'reported', class: 'done' });
    await w.pass();
    await w.happen(goal, { type: 'moved', from: 'reported', to: 'shipped', class: 'done' });
    await w.pass();
    expect((await w.told(key)).flatMap((x) => x.shipped)).toEqual([`${goal} (Cache the price list) is done.`]);
  });

  test('a goal its proof keeps in progress, left by its last run with nobody on it, starts again after a look back; one taken up in time never does', async () => {
    const w = await seeded();
    const goal = await w.plan('Retire the old API');
    const part = await w.plan('Move the readers off the old API', goal);
    const key = await w.order([goal]);
    await w.pass();
    // The run works a part, its proof moves the goal, and it lets the part go with the goal still open.
    await hold(w.t.ctx, w.p, part, 'me', 'h1');
    await w.happen(goal, { type: 'moved', from: 'planned', to: 'building', class: 'in-progress' });
    await w.pass();
    await release(w.t.ctx, w.p, part, 'me', 'x1');
    await w.pass();
    const looks = await w.t.ctx.db.query<{ payload: { order: string; look: string } }>("select payload from jobs where kind = 'order-pass' and payload ? 'look'");
    expect(looks.map((j) => j.payload.look)).toEqual([(await w.item(goal)).id]);
    // Inside the wait it is still under way: the next run may be taking it up.
    await lookAgain(w.t.ctx, w.p.orgId, looks[0]!.payload.order);
    expect((await w.told(key)).flatMap((x) => x.next).filter((l) => l.includes('starts again'))).toEqual([]);
    await w.age(part);
    await lookAgain(w.t.ctx, w.p.orgId, looks[0]!.payload.order);
    expect((await w.told(key)).at(-1)!.next).toEqual([expect.stringContaining(`Nobody works on ${goal} (Retire the old API) since its last run let go, so it starts again`)]);
    expect((await w.item(key)).labels['move']).toBe('machine');
    // Taken up again in time, it is never started twice.
    await hold(w.t.ctx, w.p, part, 'me', 'h2');
    await w.age(part);
    await lookAgain(w.t.ctx, w.p.orgId, looks[0]!.payload.order);
    expect((await w.told(key)).flatMap((x) => x.next).filter((l) => l.includes('starts again'))).toHaveLength(1);
  });

  test("a question on a goal's part reaches the order's person, and stays in what waits on them", async () => {
    const w = await seeded();
    const goal = await w.plan('Retire the old API');
    const part = await w.plan('Move the readers off the old API', goal);
    const key = await w.order([goal]);
    await w.pass();
    await w.happen(part, { type: 'asked', id: 'q1', text: 'Which readers go first?', to: [{ kind: 'user', id: w.p.userId }], by: null });
    await w.pass();
    expect((await w.told(key)).at(-1)!.waits).toEqual([`${part} (Move the readers off the old API), a part of ${goal}, asks you: Which readers go first?`]);
    await w.happen(goal, { type: 'noted', text: 'Reading the old API.' });
    await w.pass();
    expect((await w.item(key)).labels['move']).toBe('person');
  });
});
