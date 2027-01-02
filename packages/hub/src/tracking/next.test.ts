/** The one lineup (VAN-3164, VAN-3165, VAN-5055): every reader that names a next item names the same one, for a stream and for a program. */
import { describe, expect, test } from 'bun:test';
import { world, settleModels } from '../testing.ts';
import { replaceScopes } from '../scopes/repo.ts';
import { createAgent } from '../auth/agents.ts';
import type { Principal } from '../auth/principal.ts';
import { findItem } from './access.ts';
import { itemTransaction } from './feed.ts';
import { listsFor } from './projects.ts';
import { beat } from './liveness.ts';
import { actorOf, hold, link, put, release } from './write.ts';
import { append, HUB, stateById } from './store.ts';
import { goPass } from './go-check.ts';
import { placesIn, placesOf, programNext } from './next.ts';
import { workRows } from './open-rows.ts';
import { queue } from './queue.ts';
import { itemPart, kindOutline } from '../text/items.ts';
import { roadmapOf } from './roadmap-view.ts';
import { programPartText } from '../program/thing.ts';
import { listenerBeat } from './wake.ts';
import { aheadLines } from './go-wake.ts';
import { giveGo } from './go-give.ts';
import { fromLabel } from './go.ts';
import { startFirst } from './start-first.ts';
import { startAnswer, startItem } from './start.ts';
import { deskParts } from '../desk/read.ts';
import type { EventData } from './state.ts';

const PLAN = `title: Shop roadmap
kind: { prefix: PLAN, name: Shop roadmap, base: roadmap-item, parts: [PLAN] }
views: []
`;
const SEAT = { machine: 'laptop-1', app: 't3', thread: 'thread-1', session: 'session-1', dir: '/work/shop' };

const shop = world(async (t) => {
  const ada = await t.bearer('ada');
  const p = ada.principal;
  const spaces = (await t.json('/api/v1/workspaces', { headers: ada.headers })).body['workspaces'] as { id: string; slug: string; kind: string }[];
  const ws = spaces.find((w) => w.kind !== 'personal') ?? spaces[0]!;
  const own = spaces.find((w) => w.kind === 'personal')!;
  await listsFor(t.ctx, own.id);
  expect((await t.json(`/api/v1/workspaces/${ws.slug}/documents`, { method: 'POST', headers: ada.headers, body: JSON.stringify({ yaml: PLAN }) })).status).toBe(201);
  await replaceScopes(t.ctx.db, p.orgId, 'hub', [{ id: 'shop', name: 'Shop', kind: 'program', steward: 'ada@example.com', facets: [], profile: {}, topics: {} }]);
  const agent = await createAgent(t.ctx.db, { orgId: p.orgId, userId: p.userId, name: 'vantage', client: 'vantage', host: 'laptop-1' });
  const session: Principal = { ...p, agent: { id: agent.id, label: 'vantage on laptop-1' }, surface: 'mcp', run: 'run-a' };
  await beat(t.ctx, session, undefined, SEAT);
  return { ada, own: { id: own.id, slug: own.slug }, agent: agent.id };
});

async function seeded() {
  const t = await shop();
  const { ada, own, agent } = t.made;
  const p = ada.principal;
  const session: Principal = { ...p, agent: { id: agent, label: 'vantage on laptop-1' }, surface: 'mcp', run: 'run-a' };
  let n = 0;
  /** The draft plan that makes work nearer than what is in no plan (VAN-3211), made with the first item that asks for it. */
  let sprint: string | undefined;
  const near = new Set<string>();
  const inSprint = async (key: string, into: boolean): Promise<void> => {
    sprint ??= (await put(t.ctx, p, { kind: `${own.slug}/plans`, title: 'Sprint 1' }, 'sprint')).key;
    await put(t.ctx, p, { item: key, plan: into ? sprint : null }, `in-${key}-${into}`);
  };
  /** A roadmap item in the program, last in its place, under an outcome when one is named; one marked near is in the draft plan, or for an epic, its work is. */
  const plan = async (title: string, opts: { parent?: string; near?: boolean; type?: string } = {}): Promise<string> => {
    if (opts.parent && near.has(opts.parent) && (await findItem(t.ctx, p, opts.parent)).item.plan) await inSprint(opts.parent, false);
    const key = (await put(t.ctx, p, { kind: 'PLAN', title, owner: 'me', scope: 'shop', place: 'last', body: '## Seen in use\n\nA buyer waited on the prices.\n', ...(opts.parent ? { parent: opts.parent } : {}), ...(opts.type ? { labels: { type: opts.type } } : {}) }, `p${++n}`)).key;
    if (opts.near || (opts.parent && near.has(opts.parent))) {
      near.add(key);
      await inSprint(key, true);
      // A place is written against its own horizon: last among the work nearer now.
      await put(t.ctx, p, { item: key, place: 'last' }, `last-${key}`);
    }
    return key;
  };
  const item = async (key: string) => (await findItem(t.ctx, p, key)).item;
  /** Started, then let go: it rests, and its stream runs. */
  const rest = async (key: string): Promise<void> => {
    await hold(t.ctx, p, key, 'me', `h-${key}`);
    await release(t.ctx, p, key, 'me', `x-${key}`);
  };
  const happen = async (key: string, data: EventData) => {
    const id = (await item(key)).id;
    await itemTransaction(t.ctx.db, async (tx) => {
      await append(tx, { orgId: p.orgId, itemId: id, before: await stateById(tx, id, true), data, actor: HUB, key: undefined, answer: 'test', named: () => [] });
    });
  };
  const kindId = async (): Promise<string> => (await t.ctx.db.query<{ id: string }>("select id from item_kinds where address like '%shop-roadmap'"))[0]!.id;
  /** The program's answer, as `<stream key or none>:<next key or none>`. */
  const answer = async (): Promise<string[]> => (await programNext(t.ctx.db, p.orgId, [await kindId()])).map((s) => `${s.top?.key ?? 'none'}:${s.next?.key ?? 'none'}`);
  /** Ada's session starts each item, in her words, as a running plan does. */
  const start = async (goals: readonly string[]): Promise<readonly string[]> => {
    const ids: string[] = [];
    for (const g of goals) ids.push((await item(g)).id);
    await itemTransaction(t.ctx.db, async (tx) => {
      for (const id of ids) await giveGo(tx, p.orgId, id, { by: p.userId, from: fromLabel(session)!, words: 'Ship the shop roadmap' }, actorOf(session));
    });
    return goals;
  };
  /** What the newest pass told the conversation that started the work, in one line. */
  const news = async (keys: readonly string[]): Promise<string> =>
    (await t.ctx.db.query<{ news: string }>("select e.data ->> 'news' as news from item_events e join items i on i.id = e.item_id where i.key = any($1::text[]) and e.type = 'told' and e.data ? 'parts' order by e.position desc limit 1", [[...keys]]))[0]!.news;
  return { t, p, own, session, plan, item, rest, happen, answer, start, news, pass: () => goPass(t.ctx, p.orgId) };
}

describe('the one lineup', () => {
  test('epics go horizon first, then place; parts go by horizon, then place; an item with open parts is never next, its first open part is', async () => {
    const w = await seeded();
    const later = await w.plan('Retire the old API');
    await w.plan('Remove the old routes', { parent: later });
    const now = await w.plan('Prices answer from a cache', { near: true });
    const cache = await w.plan('Cache the price list', { parent: now });
    const read = await w.plan('Read prices through the cache', { parent: now });
    // Nothing runs, so the program names the first stream that may start: the outcome in now, at its first part.
    expect(await w.answer()).toEqual([`${now}:${cache}`]);
    // Place orders the parts: the second part moved first is next.
    await put(w.t.ctx, w.p, { item: read, place: 'first' }, 'move-read');
    expect(await w.answer()).toEqual([`${now}:${read}`]);
    // A rank is written against its own horizon, so a part out of the plan placed first still runs after a part in it.
    await put(w.t.ctx, w.p, { item: read, plan: null }, 'read-out');
    await put(w.t.ctx, w.p, { item: read, place: 'first' }, 'read-later');
    expect(await w.answer()).toEqual([`${now}:${cache}`]);
  });

  test('open items in hand stand where the whole lineup puts them, and in the plan above a closed parent, though the read left their parents out', async () => {
    const w = await seeded();
    const later = await w.plan('Retire the old API');
    await w.plan('Remove the old routes', { parent: later });
    const now = await w.plan('Prices answer from a cache', { near: true });
    const cache = await w.plan('Cache the price list', { parent: now });
    const warm = await w.plan('Warm the cache at open', { parent: cache, type: 'task' });
    const shut = await w.plan('Count the stock', { near: true });
    const under = await w.plan('Count the back room', { parent: shut });
    const bare = await w.plan('Print the shelf labels');
    const printed = await w.plan('Pick a label size', { parent: bare });
    await w.plan('Paint the door');
    await put(w.t.ctx, w.p, { item: under, plan: null }, 'under-out');
    const sprint = (await w.t.ctx.db.query<{ id: string; key: string }>("select id, key from items where title = 'Sprint 1'"))[0]!;
    // An epic planned before an epic was refused one still holds its plan.
    await w.t.ctx.db.query('update item_rows set plan_id = $2 where key = $1', [shut, sprint.id]);
    for (const key of [shut, printed]) await w.happen(key, { type: 'moved', from: (await w.item(key)).state, to: 'done', class: 'done' } as EventData);
    const kindIds = (await w.t.ctx.db.query<{ id: string }>("select id from item_kinds where address like '%shop-roadmap'")).map((k) => k.id);
    await settleModels(w.t.ctx);
    const rows = await workRows(w.t.ctx, w.p, [(await w.item(now)).workspaceId]);
    // The part of a closed item is in its plan, and has no place in the lineup.
    expect(rows.find((r) => r.key === under)?.plan).toBe(sprint.key);
    const inHand = rows.filter((r) => ![now, cache, later].includes(r.key));
    expect(inHand.map((r) => r.key)).toContain(warm);
    const order = (places: ReadonlyMap<string, { key: string; at: number; skip?: string }>): string[] =>
      [...places.values()].filter((x) => inHand.some((r) => r.key === x.key)).sort((a, b) => a.at - b.at).map((x) => `${x.key} ${x.skip ?? ''}`);
    const placed = order(await placesOf(w.t.ctx.db, w.p.orgId, kindIds, inHand));
    expect(placed).toEqual(order(await placesIn(w.t.ctx.db, w.p.orgId, kindIds)));
    expect(placed.some((x) => x.startsWith(under))).toBe(false);
    expect(placed).toHaveLength(4);
  });

  test('an item held or blocked is skipped and the answer says why; every other part of the epic is free, never one for the epic (VAN-3211)', async () => {
    const w = await seeded();
    const outcome = await w.plan('Prices answer from a cache', { near: true });
    const held = await w.plan('Cache the price list', { parent: outcome });
    const blocked = await w.plan('Read prices through the cache', { parent: outcome });
    const waiting = await w.plan('Show prices on the board', { parent: outcome });
    const beside = await w.plan('Print the price tags', { parent: outcome });
    const other = await w.plan('Agree the cache size');
    await link(w.t.ctx, w.p, blocked, { rel: 'waits-on', target: other }, 'w1');
    await hold(w.t.ctx, w.p, held, 'me', 'h1');
    const [s] = await programNext(w.t.ctx.db, w.p.orgId, [(await w.item(outcome)).kindId]);
    expect(s?.next?.key).toBe(waiting);
    expect(s?.free.map((x) => [x.key, x.carried ?? 'not started'])).toEqual([[waiting, 'not started'], [beside, 'not started']]);
    expect(s?.skipped.map((x) => [x.key, x.why])).toEqual([
      [held, expect.stringMatching(/^held by /)],
      [blocked, `waits on ${other}`],
    ]);
    // A start of the epic starts its parts, so each free one is the hub's to start and nobody hands it out again.
    await startItem(w.t.ctx, w.session, outcome, true, 'start-outcome', 'Ship the prices');
    const [after] = await programNext(w.t.ctx.db, w.p.orgId, [(await w.item(outcome)).kindId]);
    expect(after?.free.map((x) => [x.key, x.carried])).toEqual([[waiting, 'go'], [beside, 'go']]);
  });

  test('the next to hand out is an epic that may start whole, never one whose free item only looks ready; starting it makes the one behind it next (VAN-3164)', async () => {
    const w = await seeded();
    const pack = await w.plan('Orders pack themselves', { near: true });
    const slip = await w.plan('Draw the packing slip', { parent: pack });
    const paid = await w.plan('A paid order prints its slip', { parent: pack });
    const prices = await w.plan('Every page reads one price list', { near: true });
    const row = await w.plan('Hold one row for each product', { parent: prices });
    const days = await w.plan('Keep the day a price starts', { parent: prices });
    await link(w.t.ctx, w.p, days, { rel: 'waits-on', target: row }, 'w-days');
    await link(w.t.ctx, w.p, paid, { rel: 'waits-on', target: days }, 'w-paid');
    expect(await w.answer()).toEqual([`${prices}:${row}`]);
    const next = async (): Promise<string> => programPartText(w.t.ctx, w.p, 'shop', 'next');
    // A press on the epic that waits is told what it needs, all of it, in an order that starts with what waits on nothing.
    const found = await findItem(w.t.ctx, w.p, pack);
    expect((await startAnswer(w.t.ctx, w.p, found)).first).toMatchObject({ parts: 2, epics: [{ key: prices, n: 2, of: 2 }], begins: row, own: 2, free: 1, goals: [row, days, pack] });
    // Work a reader may not open counts, and is never named for them, nor started by them.
    expect(await startFirst(w.t.ctx, (await w.t.bearer('bob')).principal, found.item)).toEqual({ parts: 2, epics: [], loose: [], own: 2, free: 1 });
    // The epic that waits comes back named once the work it needs is started, before any of it ships.
    await startItem(w.t.ctx, w.session, prices, true, 'start-prices', 'Ship the price list');
    expect(await next()).toMatch(new RegExp(`next item to hand out: \\[?${pack}.* begins with \\[?${slip}`));
  });

  test('one press on blocked work starts each unstarted thing in its way first and it last, and leaves alone what is started', async () => {
    const w = await seeded();
    const { ctx } = w.t;
    const waits = (on: string, target: string): Promise<unknown> => link(ctx, w.p, on, { rel: 'waits-on', target }, `${on}-${target}`);
    const chain = async (key: string): Promise<readonly string[] | undefined> => (await startAnswer(ctx, w.p, await findItem(ctx, w.p, key))).chain;
    const page = await w.plan('The price page shows sale days');
    const days = await w.plan('Keep the day a price starts');
    const list = await w.plan('One price list');
    const rows = await w.plan('Hold one row for each product', { parent: list });
    const more = await w.plan('Name each price once', { parent: list });
    const tax = await w.plan('Prices show their tax');
    await waits(page, tax);
    await waits(page, days);
    await waits(days, list);
    // Work with parts is started whole, before what waits on it; a part is never named beside it.
    await waits(days, rows);
    await waits(more, tax);
    expect(await chain(page)).toEqual([tax, list, days, page]);
    expect(await chain(tax)).toBeUndefined();
    // Started work gets no second start, deep in the way or near.
    await startItem(ctx, w.p, list, true, 'go-list');
    expect(await chain(page)).toEqual([tax, days, page]);
    await startItem(ctx, w.p, days, 'after', 'go-days');
    await startItem(ctx, w.p, page, 'after', 'go-page');
    // It is started, so only what nobody started under it is left, and its start keeps every wait.
    expect(await chain(page)).toEqual([tax]);
    expect((await stateById(ctx.db, (await findItem(ctx, w.p, page)).item.id))!.go).toMatchObject({ by: w.p.userId });
    expect((await stateById(ctx.db, (await findItem(ctx, w.p, page)).item.id))!.go!.past).toBeUndefined();
  });

  test('two running streams: the board, the queue, the program read, the Inbox, and started work all name the same next item of each, and no epic holds a part back', async () => {
    const w = await seeded();
    const cache = await w.plan('Prices answer from a cache', { near: true });
    const list = await w.plan('Cache the price list', { parent: cache });
    const read = await w.plan('Read prices through the cache', { parent: cache });
    const ship = await w.plan('Orders ship the same day', { near: true });
    const pick = await w.plan('Pick orders by aisle', { parent: ship });
    const labels = await w.plan('Print the labels', { parent: ship });
    await w.plan('Retire the old API');
    await w.rest(list);
    await w.rest(pick);
    const expected = [`${cache}:${list}`, `${ship}:${pick}`];
    expect(await w.answer()).toEqual(expected);
    // Every part started, out of the lineup, starts them all, the first in the lineup first.
    const o = await w.start([labels, read, pick, list]);
    await w.pass();
    expect(await w.news(o)).toStartWith(`${list} (Cache the price list) starts`);
    for (const k of [read, pick, labels]) await put(w.t.ctx, w.p, { item: k, delegate: true }, `d-${k}`);
    // The board, as an agent and as a person reads it.
    const board = await kindOutline(w.t.ctx, w.p, 'PLAN', undefined);
    const nextAt = board.indexOf('free to start, by running epic');
    expect(board.indexOf(`[${list} (Cache the price list)]`, nextAt)).toBeGreaterThan(nextAt);
    expect(board.indexOf(`[${pick} (Pick orders by aisle)]`, nextAt)).toBeGreaterThan(nextAt);
    expect((await roadmapOf(w.t.ctx, w.p, 'PLAN')).next?.map((s) => `${s.stream?.key}:${s.item?.key}`)).toEqual(expected);
    // The queue: every part handed out, in the lineup; no epic holds one back.
    const q = await queue(w.t.ctx, w.session, { kinds: ['PLAN'] });
    expect(q.cards.map((c) => c.key)).toEqual([list, read, pick, labels]);
    // The program read the chief of staff and the roadmap skill read.
    const program = await programPartText(w.t.ctx, w.p, 'shop', 'next');
    // Every free part of each running epic, never one for an epic; each is started, so the hub starts it.
    expect(program).toContain('2 epics running, 4 items free to start');
    expect(program).toContain('Prices answer from a cache: 2 free to start, each with a builder of its own');
    for (const [k, title] of [[list, 'Cache the price list'], [read, 'Read prices through the cache'], [pick, 'Pick orders by aisle'], [labels, 'Print the labels']] as const) expect(program).toMatch(new RegExp(`- free \\[${k}\\]\\(\\S+\\) ${title} \\(\\w+\\), started, so the hub starts it`));
    // The epic that runs nothing yet is the next item to hand out.
    expect(program).toContain('the next item to hand out is');
    expect(program).toContain('Retire the old API');
    // The Desk's free to start.
    const desk = (await deskParts(w.t.ctx, w.p)).parts.freed.map((r) => r.key);
    expect(desk).toEqual(expect.arrayContaining([list, pick]));
    // An item's path (VAN-3182): its own line first, then each wait in the line that holds it.
    await link(w.t.ctx, w.p, read, { rel: 'waits-on', target: labels }, 'read-labels');
    const path = (await itemPart(w.t.ctx, w.p, read, 'path'))!;
    expect(path).toMatch(new RegExp(`lane 1: \\[${cache} .*running\\n    1\\. \\[${list} .*started\\n    2\\. \\[${read} .*<- this item`));
    expect(path).toMatch(new RegExp(`lane 2: \\[${ship} .*running\\n    1\\. \\[${labels} .*${read} waits on it`));
    expect(path).not.toContain('hand out');
  });

  test('the queue gives a program\'s items in its order, not its owners\'', async () => {
    const w = await seeded();
    const outcome = await w.plan('Prices answer from a cache', { near: true });
    const old = await w.plan('Cache the price list', { parent: outcome });
    const newer = await w.plan('Read prices through the cache', { parent: outcome });
    await put(w.t.ctx, w.p, { item: newer, place: 'first' }, 'move-newer');
    await put(w.t.ctx, w.p, { item: old, title: 'Cache the whole price list' }, 'touch-old');
    for (const k of [old, newer]) await put(w.t.ctx, w.p, { item: k, delegate: true }, `d-${k}`);
    const q = await queue(w.t.ctx, w.session, { kinds: ['PLAN'] });
    expect(q.cards.map((c) => c.key)).toEqual([newer, old]);
  });

  test('a move on the roadmap steers started work: of two goals a shipped goal frees, B moved ahead of A starts first (VAN-5055)', async () => {
    const w = await seeded();
    const work = await w.plan('Cache the price list');
    const a = await w.plan('Read prices through the cache');
    const b = await w.plan('Show prices on the board');
    await link(w.t.ctx, w.p, a, { rel: 'waits-on', target: work }, 'wait-a');
    await link(w.t.ctx, w.p, b, { rel: 'waits-on', target: work }, 'wait-b');
    const o = await w.start([work, a, b]);
    await w.pass();
    await hold(w.t.ctx, w.p, work, 'me', 'h-work');
    await put(w.t.ctx, w.p, { item: b, place: 'first' }, 'move-b');
    await w.happen(work, { type: 'moved', from: 'building', to: 'shipped', class: 'done' });
    await w.pass();
    const told = await w.news(o);
    const at = (key: string, title: string) => told.indexOf(`${key} (${title}) starts`);
    expect(at(b, 'Show prices on the board')).toBeGreaterThan(-1);
    expect(at(a, 'Read prices through the cache')).toBeGreaterThan(at(b, 'Show prices on the board'));
  });
  test('open work no stream reaches shows in the program\'s next part, and started work that closes names it with the roadmap\'s next goal (VAN-5041)', async () => {
    const w = await seeded();
    const goal = (await put(w.t.ctx, w.p, { kind: `${w.own.slug}/tasks`, title: 'Price the shipping', owner: 'me', scope: 'shop' }, 'goal')).key;
    const loose = (await put(w.t.ctx, w.p, { kind: `${w.own.slug}/tasks`, title: 'Try the board on two phones', owner: 'me', scope: 'shop' }, 'loose')).key;
    const next = await w.plan('Show prices on the board', { near: true });
    const program = await programPartText(w.t.ctx, w.p, 'shop', 'next');
    expect(program).toContain('2 open items off the roadmap, which no epic reaches');
    expect(program).toMatch(new RegExp(`- off the roadmap: \\[${loose}\\]\\(\\S+\\) Try the board on two phones \\(todo\\), under no epic`));
    expect(program).toContain(`next item to hand out: ${next} Show prices on the board`);
    const [key] = await w.start([goal]);
    await w.pass();
    await w.happen(goal, { type: 'moved', from: 'todo', to: 'done', class: 'done' });
    await w.pass();
    const woke = (await listenerBeat(w.t.ctx.db, { orgId: w.p.orgId, userId: w.p.userId, machine: 'laptop-1', apps: ['t3'] })).filter((x) => x.item === key).at(-1);
    const said = woke!.message!.split('\n').find((l) => l.startsWith('Next: '))!;
    expect(said).toContain(`${next} (Show prices on the board) is the roadmap's next item.`);
    expect(said).toContain(`One open item sits off the roadmap, where no epic reaches: ${loose} (Try the board on two phones).`);
    expect(said).not.toContain('nothing starts now');
    // A program that holds nothing says so, never a list of ideas.
    expect(aheadLines({ stray: { rows: [], total: 0 } })).toEqual(['The roadmap holds no open item, and no open work sits off it.']);
  });
});
