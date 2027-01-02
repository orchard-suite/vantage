/** Where a start stands (VAN-3211): said from the press until a builder holds the item, with its place in line, and why it could not open. */
import { describe, expect, test } from 'bun:test';
import { startingWords, type Starting } from '@vantage/layout';
import { world } from '../testing.ts';
import { createAgent } from '../auth/agents.ts';
import type { Principal } from '../auth/principal.ts';
import { carryOnWords } from '../sprout/carry-on.ts';
import { cutOf } from '../sprout/resume.ts';
import { hostedChats } from '../sprout/chats.ts';
import { nameOn } from '../sprout/hosted-names.ts';
import { SHARED_HOST } from '../sprout/hosts.ts';
import { markedSummary } from '../sprout/marks.ts';
import { refreshPlan } from '../sprout/plan-refresh.ts';
import { startConversation } from '../sprout/start.ts';
import { append as appendEvents, conversationById, createConversation } from '../sprout/store.ts';
import { tidyConversations } from '../sprout/tidy.ts';
import { planRefresh } from '../web/plan-refresh.ts';
import { createWorker } from '../worker/loop.ts';
import { findItem } from './access.ts';
import { abort } from './abort.ts';
import { feedBound, itemTransaction } from './feed.ts';
import { buildersAtWork } from './fuse.ts';
import { beat } from './liveness.ts';
import { goNet, goPass } from './go-check.ts';
import { link } from './link-write.ts';
import { listsFor } from './projects.ts';
import { startAnswer, startItem } from './start.ts';
import { answerPass } from './answer-go.ts';
import { goLeadOf } from '../web/item-go.ts';
import { wakePass } from './wake.ts';
import { backOf, wakingOf } from './waking.ts';
import { answerQuestion, ask, withdrawQuestion } from './questions.ts';
import { startingOf } from './starting.ts';
import { nextUp } from '../floor/next.ts';
import { append, HUB, stateById } from './store.ts';
import { claim } from './work.ts';
import { PAGE_HEADER, SEEN_HEADER } from '../web/app-paths.ts';
import { move, note, put, release } from './write.ts';

const SEAT = { machine: 'laptop-1', app: 't3', thread: 'thread-1', session: 'session-1', dir: '/work/shop' };

/** A person whose builders open on their laptop, a session of theirs there, and three tasks to start. */
const desk = world(
  async (t) => {
    const ada = await t.bearer('ada');
    const p = ada.principal;
    const own = ((await t.json('/api/v1/workspaces', { headers: ada.headers })).body['workspaces'] as { id: string; slug: string; kind: string }[]).find((w) => w.kind === 'personal')!;
    await listsFor(t.ctx, own.id);
    const agent = await createAgent(t.ctx.db, { orgId: p.orgId, userId: p.userId, name: 'vantage', client: 'vantage', host: SEAT.machine });
    const session: Principal = { ...p, agent: { id: agent.id, label: 'vantage on laptop-1' }, surface: 'mcp', run: 'run-a' };
    await beat(t.ctx, session, undefined, SEAT);
    const as = { ...ada.headers, origin: new URL(t.ctx.config.PUBLIC_URL).origin };
    const text = (await t.json('/api/v1/text/read?address=sprout', { headers: as })).body['text'] as string;
    expect((await t.json('/api/v1/text/write', { method: 'POST', headers: as, body: JSON.stringify({ writes: [{ address: 'sprout', text: text.replace('own_machines: false', 'own_machines: true') }] }) })).status).toBe(200);
    expect((await t.json(`/api/v1/hosts/${SEAT.machine}`, { method: 'PUT', headers: as })).status).toBe(200);
    const task = async (title: string, key: string) => (await put(t.ctx, p, { kind: `${own.slug}/tasks`, title, owner: 'me' }, key)).key;
    const one = await task('Cache the prices', 'g1');
    const two = await task('Show the prices', 'g2');
    const three = await task('Price the shipping', 'g3');
    return { p, own, as, session, one, two, three };
  },
  { env: { AI_API_KEY: 'sk-test', AI_BASE_URL: 'https://models.example.com/v1', AI_MODEL: 'claude-model' } },
);

/** The desk, and where each item's start stands now. */
async function pressed() {
  const t = await desk();
  const { p } = t.made;
  const at = async (key: string) => {
    const id = (await findItem(t.ctx, p, key)).item.id;
    return (await startingOf(t.ctx, t.ctx.db, p.orgId, [id])).get(id)?.starting;
  };
  const press = (key: string, nth = 1) => startItem(t.ctx, p, key, false, `press-${key}-${nth}`);
  const pass = () => goPass(t.ctx, p.orgId);
  const chats = (key: string) => t.ctx.db.query<{ id: string; settled: boolean }>('select c.id, c.settled_at is not null as settled from sprout_conversations c join items i on i.id = c.item_id where i.key = $1 order by c.created_at', [key]);
  /** The state of the card on the item's own page, as its reader gets it. */
  const card = async (key: string) => {
    const r = await t.app.request(`/w/${t.made.own.slug}/work/${key}`, { headers: { ...t.made.as, [PAGE_HEADER]: '1', accept: 'application/json' } });
    return ((await r.json()) as { view: { item: { card: { at: string } } } }).view.item.card.at;
  };
  return { t, ...t.made, at, press, pass, chats, card };
}

describe('a start shows from the press until a builder holds the item (VAN-3211)', () => {
  const opening: Starting = { step: 'opening', on: SEAT.machine };
  /** The laptop is never on the line in a test, so a builder the check opened waits for it. */
  const asleep: Starting = { step: 'asleep', on: SEAT.machine };

  test('it opens on its machine before the check ran and after, a second press says so, and it is gone once claimed; a machine away is said as asleep', async () => {
    const w = await pressed();
    expect([await w.at(w.one), await w.card(w.one)]).toEqual([undefined, 'step']);
    await w.press(w.one);
    expect([await w.at(w.one), await w.card(w.one)]).toEqual([opening, 'starting']);
    expect((await w.press(w.one, 2)).line).toBe(`unchanged: ${w.one} is starting on ${SEAT.machine}`);
    await w.pass();
    expect(await w.at(w.one)).toEqual(asleep);
    expect((await w.press(w.one, 3)).line).toBe(`unchanged: ${w.one} starts when ${SEAT.machine} is awake`);
    await w.t.ctx.db.query('update sprout_hosted set away = false');
    expect(await w.at(w.one)).toEqual(opening);
    await claim(w.t.ctx, w.session, w.one, undefined, 'c1');
    expect(await w.at(w.one)).toBeUndefined();
    // Its builder's turn ends with the work open: it says it starts again, and why it stopped, never that nobody is at it.
    const { id } = (await findItem(w.t.ctx, w.p, w.one)).item;
    await itemTransaction(w.t.ctx.db, async (tx) => {
      await append(tx, { orgId: w.p.orgId, itemId: id, before: await stateById(tx, id, true), data: { type: 'released', userId: w.p.userId, how: 'rested' }, actor: HUB, key: undefined, answer: 'test', named: () => [] });
    });
    expect(startingWords((await w.at(w.one))!)).toBe(`Restarting on ${SEAT.machine}. It ended its turn before the work was done`);
  });

  test('a Start pressed on a page read before the item was done starts nothing and says so, before it asks anything', async () => {
    const { t, session, one, two, chats, as } = await pressed();
    const headers = { ...as, [SEEN_HEADER]: String(await feedBound(t.ctx.db)), 'idempotency-key': 'old-1' };
    await claim(t.ctx, session, one, undefined, 'c1');
    await move(t.ctx, session, one, { to: 'doing' }, 'm1');
    await move(t.ctx, session, one, { to: 'done', note: 'It shipped.' }, 'm2');
    const say = 'This item is done now, so nothing was started.';
    for (const [method, path] of [['GET', 'moves'], ['POST', 'start']] as const) {
      const r = await t.json(`/api/v1/items/${one}/${path}`, { method, headers, ...(method === 'POST' ? { body: '{}' } : {}) });
      expect([path, r.status, r.body['details']]).toEqual([path, 409, { say, moved: true }]);
    }
    expect(await chats(one)).toEqual([]);
    // Another item that stood still starts from the same old page.
    expect((await t.json(`/api/v1/items/${two}/start`, { method: 'POST', headers: { ...headers, 'idempotency-key': 'old-2' }, body: '{}' })).status).toBeLessThan(300);
  });

  test("two checks at once open one builder, wake one at rest with one message, and write each start once in the item's history", async () => {
    const w = await pressed();
    const db = w.t.ctx.db;
    const { id } = (await findItem(w.t.ctx, w.p, w.one)).item;
    const starts = async () => Number((await db.query<{ n: string }>("select count(*) as n from item_events where item_id = $1 and type = 'told'", [id]))[0]!.n);
    const both = () => Promise.all([w.pass(), goNet(w.t.ctx, w.p.orgId), w.pass()]);
    await w.press(w.one);
    await both();
    expect([(await w.chats(w.one)).length, await starts()]).toEqual([1, 1]);
    const [chat] = await w.chats(w.one);
    // Its builder ended its turn long enough ago that the check wakes it, and the five-minute check runs beside the one its news queued.
    await db.query("update sprout_queue set state = 'dropped' where conversation_id = $1", [chat!.id]);
    await appendEvents(db, chat!.id, [{ kind: 'turn.ended', turn: 't1', outcome: 'done', model: '', tokens: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 }, costUsd: 0, ms: 0 }, { kind: 'state', state: 'done' }]);
    await itemTransaction(db, async (tx) => append(tx, { orgId: w.p.orgId, itemId: id, before: await stateById(tx, id, true), data: { type: 'released', userId: w.p.userId, how: 'rested' }, actor: HUB, key: undefined, answer: 'let go', named: () => [] }));
    await db.query("update item_events set at = at - interval '1 hour' where item_id = $1", [id]);
    await both();
    expect(await db.query("select 1 from sprout_queue where conversation_id = $1 and state = 'queued'", [chat!.id])).toHaveLength(1);
    expect([(await w.chats(w.one)).length, await starts()]).toEqual([1, 2]);
  });

  test('a start on an item with open asks says that each holds it, and no builder opens until they are answered', async () => {
    const w = await pressed();
    await ask(w.t.ctx, w.session, w.one, '**Open the shop account**\n\nMake it at the till.', 'a1', { header: 'Shop account', why: 'The till needs it.', words: true, asks: 'yours' });
    await ask(w.t.ctx, w.p, w.one, 'Which prices go first?', 'a2', { header: 'Price order', why: 'It sets the work.', words: true });
    expect((await w.press(w.one)).line).toBe(`${w.one} is started, and held: no builder opens until each of its 2 open asks is answered or withdrawn: the question "Shop account"; the question "Price order"`);
    await w.pass();
    expect(await w.chats(w.one)).toEqual([]);
  });

  test('a start whose builder fails to open says why, starts again only when its person presses Start, and a Stop on the way ends the builder for good', async () => {
    const w = await pressed();
    await w.press(w.one);
    await w.pass();
    const [first] = await w.chats(w.one);
    await appendEvents(w.t.ctx.db, first!.id, [{ kind: 'turn.ended', turn: 't1', outcome: 'failed', error: 'The laptop has no agent signed in.', model: '', tokens: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 }, costUsd: 0, ms: 0 }, { kind: 'state', state: 'failed' }]);
    await createWorker(w.t.ctx).drain();
    const failed: Starting = { step: 'failed', why: 'The laptop has no agent signed in' };
    expect([await w.at(w.one), await w.card(w.one)]).toEqual([failed, 'start-failed']);
    // News elsewhere in the started work never starts it again.
    await note(w.t.ctx, w.p, w.one, 'Use the old colours.', 'n1');
    await w.pass();
    expect([await w.at(w.one), (await w.chats(w.one)).length]).toEqual([failed, 1]);
    await w.press(w.one, 2);
    expect(await w.at(w.one)).toEqual(opening);
    await w.pass();
    expect([await w.at(w.one), (await w.chats(w.one)).length]).toEqual([asleep, 2]);
    // Its person stops it before the builder came: nothing takes it up later, and the check leaves it alone.
    await abort(w.t.ctx, w.p, w.one, 'Not now.', 'stop-one');
    await w.pass();
    expect(await w.at(w.one)).toBeUndefined();
    expect((await w.chats(w.one)).map((c) => c.settled)).toEqual([true, true]);
    expect((await buildersAtWork(w.t.ctx.db, w.p.orgId)).map((x) => x.key)).toEqual([]);
    await w.press(w.one, 3);
    await w.pass();
    expect([await w.at(w.one), (await w.chats(w.one)).length]).toEqual([asleep, 3]);
  });

  test('a builder its person stops in its own app is not started again when its session closes, until they start the item', async () => {
    const w = await pressed();
    await w.press(w.one);
    await w.pass();
    const [chat] = await w.chats(w.one);
    const db = w.t.ctx.db;
    const ends = (turn: string, limit?: 'cost') => appendEvents(db, chat!.id, [{ kind: 'turn.ended', turn, outcome: 'stopped', ...(limit ? { limit, resumable: true as const } : {}), model: '', tokens: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 }, costUsd: 0, ms: 0 }, { kind: 'state', state: 'done' }]);
    const sent = async () => (await db.query("select 1 from sprout_queue where conversation_id = $1 and state = 'queued'", [chat!.id])).length;
    // Its session closed long enough ago that the check would start it again.
    const closes = async (turn: string, limit?: 'cost') => {
      await db.query("update sprout_queue set state = 'dropped' where conversation_id = $1", [chat!.id]);
      await ends(turn, limit);
      const id = (await findItem(w.t.ctx, w.p, w.one)).item.id;
      await itemTransaction(db, async (tx) => append(tx, { orgId: w.p.orgId, itemId: id, before: await stateById(tx, id, true), data: { type: 'released', userId: w.p.userId, how: 'exited' }, actor: HUB, key: undefined, answer: 'let go', named: () => [] }));
      await db.query("update item_events set at = at - interval '1 hour' where item_id = $1", [id]);
      await w.pass();
    };
    await closes('t1');
    expect(await sent()).toBe(0);
    await w.press(w.one, 2);
    await w.pass();
    expect(await sent()).toBe(1);
    // One a limit cut was stopped by nobody, though its turn ends as stopped: it is started again.
    await closes('t2', 'cost');
    expect(await sent()).toBe(1);
    // Its work goes on, so its chat no longer asks its person to resume that turn.
    expect(await cutOf(db, chat!.id)).toBeUndefined();
  });

  test('beside a builder on another part of its parent, "Start after" holds the start until that work ends, and a plain start does not', async () => {
    const w = await pressed();
    for (const part of [w.one, w.two]) await link(w.t.ctx, w.p, part, { rel: 'part-of', target: w.three }, `part-${part}`);
    await w.press(w.one);
    await w.pass();
    const answer = async () => startAnswer(w.t.ctx, w.p, await findItem(w.t.ctx, w.p, w.two));
    const a = await answer();
    expect([a.warnings.map((x) => [x.id, x.about.key]), a.after?.label, a.go]).toEqual([[['parent', w.one]], `Start after ${w.one}`, { label: 'Start', call: { method: 'PUT', url: '/api/v1/items', body: { item: w.two, start: 'anyway' } } }]);
    const sent = await w.t.json(a.after!.call!.url, { method: a.after!.call!.method, headers: w.as, body: JSON.stringify(a.after!.call!.body) });
    expect([sent.status, JSON.stringify(sent.body).includes('"status":"refused"')]).toEqual([200, false]);
    await w.pass();
    expect(await w.chats(w.two)).toEqual([]);
    // It waits on that work now, and nothing asks about it again.
    const held = await answer();
    expect([held.warnings, held.after, held.go.label]).toEqual([[], undefined, `Start after ${w.one}`]);
    // The day says it comes next, and after what. A plain start keeps the wait; Start now goes past it.
    const next = async () => (await nextUp(w.t.ctx, w.p, {}, Date.now())).items.map((x) => [x.key, x.after?.name, x.start, x.waits]);
    expect(await next()).toEqual([[w.two, w.one, undefined, [w.one]]]);
    await w.press(w.two, 2);
    expect(await next()).toEqual([[w.two, w.one, undefined, [w.one]]]);
    await move(w.t.ctx, w.p, w.one, { to: 'done' }, 'd1');
    await w.pass();
    expect(await w.chats(w.two)).toHaveLength(1);
  });

  test('Start now goes past work a builder is on, and only a person sends it', async () => {
    const w = await pressed();
    await link(w.t.ctx, w.p, w.two, { rel: 'waits-on', target: w.one }, 'wait');
    await w.press(w.one);
    await w.pass();
    await w.press(w.two);
    await w.pass();
    expect(await w.chats(w.two)).toEqual([]);
    const alone: Principal = { ...w.session, background: { kind: 'routine', ref: 'r1' } };
    expect(await startItem(w.t.ctx, alone, w.two, 'now', 'n0').then(() => 'started', (e: Error) => e.message)).toContain('only a person');
    const sent = await w.t.json('/api/v1/items', { method: 'PUT', headers: { ...w.as, 'idempotency-key': 'n1' }, body: JSON.stringify({ item: w.two, start: 'now' }) });
    expect(sent.body['line']).toContain(`${w.two} starts now, past what it waits on`);
    await w.pass();
    expect(await w.chats(w.two)).toHaveLength(1);
  });

  test('a start past a wait opens a builder though the one that asked for the wait would resume it', async () => {
    const w = await pressed();
    await w.press(w.two);
    await claim(w.t.ctx, w.session, w.two, undefined, 'c1');
    await link(w.t.ctx, w.session, w.two, { rel: 'waits-on', target: w.three }, 'wait');
    await ask(w.t.ctx, w.session, w.two, 'Should the page show both prices?', 'q1', { header: 'Both prices', why: 'The page waits on it.', words: true, asks: 'yours' });
    await release(w.t.ctx, w.session, w.two, undefined, 'r1');
    await w.pass();
    expect(await w.chats(w.two)).toEqual([]);
    await withdrawQuestion(w.t.ctx, { ...w.session, run: 'run-b' }, w.two, { note: 'Both prices stay.' }, 'b1');
    expect((await startItem(w.t.ctx, w.p, w.two, true, 'n1', 'Keep both prices.')).line).toContain(`${w.two} starts now, past what it waits on`);
    await w.pass();
    expect(await w.chats(w.two)).toHaveLength(1);
    // One woken where it rests hears what was said with the start, and that its question is gone, until it takes the item up.
    const told = async () => carryOnWords(w.t.ctx, (await findItem(w.t.ctx, w.p, w.two)).item);
    expect(await told()).toContain('Your person started it again, and said:\nKeep both prices.');
    expect(await told()).toContain('was taken back, so nothing waits on it: Both prices stay.');
    await claim(w.t.ctx, w.session, w.two, undefined, 'c2');
    expect(await told()).not.toContain('oth prices');
    // A wait it finds on the way holds it again, though the one it was started past stays open: nothing asks its person, and it is woken when that wait ends.
    await link(w.t.ctx, w.session, w.two, { rel: 'waits-on', target: w.one }, 'wait-2');
    await release(w.t.ctx, w.session, w.two, undefined, 'r2');
    await w.pass();
    const now = async () => (await findItem(w.t.ctx, w.p, w.two)).item;
    expect([(await now()).questions, (await now()).resume?.woke]).toEqual([[], undefined]);
    expect((await backOf(w.t.ctx, await now()))?.on).toBe('work');
    await move(w.t.ctx, w.p, w.one, { to: 'done' }, 'd2');
    await wakePass(w.t.ctx, w.p.orgId);
    expect((await now()).resume?.woke).toBe(true);
  });

  test('begun work its person made wait on other work is never said to need a Resume: its start stands, so it comes back by itself, until they pause it', async () => {
    const w = await pressed();
    await w.press(w.two);
    await claim(w.t.ctx, w.session, w.two, undefined, 'c1');
    await link(w.t.ctx, w.p, w.two, { rel: 'waits-on', target: w.one }, 'wait');
    await release(w.t.ctx, w.session, w.two, undefined, 'r1');
    await w.t.ctx.db.query("update item_rows set state = 'building', class = 'in-progress' where key = any($1::text[])", [[w.one, w.two]]);
    const back = async () => backOf(w.t.ctx, (await findItem(w.t.ctx, w.p, w.two)).item, w.p);
    expect((await findItem(w.t.ctx, w.p, w.two)).item.waiter).toBeNull();
    expect(await back()).toMatchObject({ soon: false, on: 'work' });
    // The work it waits on is begun, and its builder let it go with no start that stands: it is stopped, and says so.
    await claim(w.t.ctx, w.session, w.one, undefined, 'c2');
    expect(await back()).toMatchObject({ now: [w.one] });
    await release(w.t.ctx, w.session, w.one, undefined, 'r2');
    expect(await back()).toMatchObject({ stopped: [w.one] });
    await w.t.ctx.db.query(`update item_rows set go = go || '{"paused": true}' where key = $1`, [w.two]);
    expect(await back()).toBeUndefined();
  });

  test('past the builder limit each start says its place, the newest press first, and takes the room in that order', async () => {
    const w = await pressed();
    await w.t.ctx.db.query("insert into scopes (org_id, id, name, kind, facets, profile, origin) values ($1, 'shop', 'Shop', 'department', '{}', '{}', 'hub')", [w.p.orgId]);
    await w.t.ctx.db.query(`insert into steering (org_id, scope, rules, lineup, set_by) values ($1, 'shop', '{"builders": 1}', '{}', $2)`, [w.p.orgId, w.p.userId]);
    const line = (place: number): Starting => ({ step: 'line', why: 'builders', place });
    for (const k of [w.one, w.two, w.three]) {
      await w.press(k);
      // It says so from the press, before the check ran.
      expect(await w.at(k)).toEqual(k === w.one ? opening : line(1));
      await w.pass();
    }
    expect([await w.at(w.one), await w.at(w.two), await w.at(w.three)]).toEqual([asleep, line(2), line(1)]);
    // The day lists the line in the order the check takes it, never the one at work.
    expect((await nextUp(w.t.ctx, w.p, {}, Date.now())).items.map((x) => [x.key, x.after])).toEqual([[w.three, undefined], [w.two, undefined]]);
    await w.press(w.two, 2);
    await w.pass();
    expect([await w.at(w.two), await w.at(w.three)]).toEqual([line(1), line(2)]);
    await move(w.t.ctx, w.p, w.one, { to: 'done' }, 'd1');
    await w.pass();
    expect([await w.at(w.two), await w.at(w.three)]).toEqual([asleep, line(1)]);
  });

  test('work an agent checks is locked: nobody else starts, takes, or changes it, a started item waits, a note lands, and it is free when the agent goes quiet or is stopped', async () => {
    const w = await pressed();
    const { ctx } = w.t;
    const plan = (await put(ctx, w.p, { kind: `${w.own.slug}/plans`, title: 'Prices week', labels: { goal: 'Prices come from one cache' } }, 'k-plan')).key;
    for (const k of [w.one, w.two]) await put(ctx, w.p, { item: k, plan }, `k-${k}`);
    await put(ctx, w.p, { item: w.one, body: 'The shop reads each price twice.' }, 'k-body');
    await link(ctx, w.p, w.three, { rel: 'waits-on', target: w.one }, 'k-wait');
    // Started before the check, and no builder holds it yet.
    await w.press(w.two);
    const { row } = await startConversation(ctx, w.p, { orgId: w.p.orgId, userId: w.p.userId }, { about: { item: plan, refresh: true }, host: SEAT.machine });
    const heard = (ago: string) => ctx.db.query(`update sprout_hosts set seen_at = now() - interval '${ago}'`);
    await heard('0 seconds');
    // It begins with what every item says, and the work beside the plan that hangs on it.
    const [{ told }] = (await ctx.db.query<{ told: string }>("select body -> 'about' ->> 'text' as told from sprout_events where conversation_id = $1 and body ->> 'kind' = 'about'", [row.id])) as [{ told: string }];
    expect(told).toContain('The shop reads each price twice.');
    expect(told).toContain(`- ${w.three}: Price the shipping`);
    const refusal = (act: Promise<unknown>): Promise<string> => act.then(() => 'not refused', (e: Error) => e.message);
    const edit = (n: string) => put(ctx, w.p, { item: w.one, title: 'Cache every price' }, n);
    const locked = `${w.one} is locked while its plan is checked. 0 of 2 checked.`;
    expect(await refusal(edit('k1'))).toContain(locked);
    expect(await refusal(w.press(w.one))).toContain(locked);
    expect(await refusal(claim(ctx, w.session, w.one, undefined, 'k2'))).toContain(locked);
    expect(await refusal(put(ctx, w.p, { item: w.three, plan }, 'k3'))).toContain(`${plan} is locked while it is checked.`);
    expect(await refusal(move(ctx, w.p, plan, { to: 'running' }, 'k4'))).toContain(`${plan} is locked`);
    // It counts the items the agent is through with, by the line it says on each.
    await appendEvents(ctx.db, row.id, [{ kind: 'text', turn: 't1', block: 0, delta: `I read both. ${w.one} and ${w.two} share a cause.\n\n- **${w.two}**: stands.` }]);
    expect(await refusal(edit('k1b'))).toContain('1 of 2 checked.');
    await note(ctx, w.p, w.one, 'The old cache is gone.', 'k5');
    await w.pass();
    expect((await w.chats(w.two)).length).toBe(0);
    // A host that is not heard from holds nothing.
    await heard('1 day');
    expect(await refusal(edit('k6'))).toBe('not refused');
    await heard('0 seconds');
    expect(await refusal(put(ctx, w.p, { item: w.one, title: 'Cache the prices' }, 'k7'))).toContain('is locked');
    expect((await w.t.json(`/api/v1/items/${w.one}/lock`, { method: 'DELETE', headers: w.as })).status).toBe(200);
    expect(await refusal(put(ctx, w.p, { item: w.one, title: 'Cache the prices' }, 'k8'))).toBe('not refused');
    await w.pass();
    expect((await w.chats(w.two)).length).toBe(1);
  });

  test("an agent that reads a plan again has the agent's emoji, and its chat is put away once it answered and not before, and is still the one its person's words go to", async () => {
    const w = await pressed();
    const { ctx } = w.t;
    const key = (await put(ctx, w.p, { kind: `${w.own.slug}/plans`, title: 'Prices week', labels: { goal: 'Prices come from one cache' } }, 'k-plan')).key;
    for (const k of [w.one, w.two]) await put(ctx, w.p, { item: k, plan: key }, `k-${k}`);
    const plan = (await findItem(ctx, w.p, key)).item;
    const chat = await createConversation(ctx.db, { orgId: w.p.orgId, userId: w.p.userId }, 'harbor-large', SHARED_HOST, undefined, undefined, { id: plan.id, works: 'refresh' });
    const rests = (turn: string) => appendEvents(ctx.db, chat.id, [{ kind: 'turn.ended', turn, outcome: 'done', model: 'harbor-large', tokens: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 }, costUsd: 0, ms: 900 }, { kind: 'state', state: 'done' }]);
    const stands = async () => [(await tidyConversations(ctx)).settled.length, (await conversationById(ctx.db, chat.id))!.settled_why, (await planRefresh(ctx, w.p, plan, [w.one, w.two]))?.state];
    expect([nameOn(chat, { text: 'Read it.', points: null, attachments: null }).mark, (await markedSummary(ctx, w.p, chat)).mark?.works]).toEqual(['🐝', 'refresh']);
    await appendEvents(ctx.db, chat.id, [{ kind: 'sent', id: 'msg_1', text: 'Read this plan again.' }]);
    await rests('trn_1');
    // Its turn ended with no answer: its person sees that it stopped.
    expect(await stands()).toEqual([0, null, 'stopped']);
    const answer = (title: string, n: string, item?: string) =>
      put(ctx, w.session, { ...(item ? { item } : { kind: `${w.own.slug}/proposals` }), title, body: `Read it.\n\n\`\`\`proposal\nreason: One goes first.\nrefresh: { plan: ${key}, read: [${w.one}, ${w.two}] }\nchanges:\n  - { id: o, do: arrange, plan: ${key}, items: [${w.two}, ${w.one}] }\n\`\`\`\n` }, n);
    const { key: filed } = await answer('Read the prices plan again', 'a1');
    expect(await stands()).toEqual([1, 'finished', 'ready']);
    expect((await refreshPlan(ctx, hostedChats(ctx), w.p, key, 'Leave the order.')).conversation).toBe(chat.id);
    expect(await stands()).toEqual([0, null, 'reading']);
    await ctx.db.query('delete from sprout_queue where conversation_id = $1', [chat.id]);
    await rests('trn_2');
    expect(await stands()).toEqual([0, null, 'ready']);
    await answer('Read the prices plan once more', 'a2', filed);
    expect(await stands()).toEqual([1, 'finished', 'ready']);
  });

  test('an answer to a builder at rest is its next message in the same write, and a Start pressed then sends no second one', async () => {
    const w = await pressed();
    const { ctx } = w.t;
    await w.press(w.one);
    await w.pass();
    const [chat] = await w.chats(w.one);
    const rest = async () => {
      await ctx.db.query("update sprout_queue set state = 'dropped' where conversation_id = $1", [chat!.id]);
      await appendEvents(ctx.db, chat!.id, [{ kind: 'turn.ended', turn: 't1', outcome: 'done', model: '', tokens: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 }, costUsd: 0, ms: 0 }, { kind: 'state', state: 'done' }]);
    };
    const queued = async () => (await ctx.db.query<{ text: string }>("select text from sprout_queue where conversation_id = $1 and state in ('queued', 'taken')", [chat!.id])).map((x) => x.text);
    const lead = async () => (await goLeadOf(ctx, w.p, await findItem(ctx, w.p, w.one)))?.move;
    await ctx.db.query('update sprout_hosted set session = $2 where conversation_id = $1', [chat!.id, SEAT.thread]);
    await claim(ctx, w.session, w.one, undefined, 'c1');
    await ask(ctx, w.session, w.one, 'Should the cache live a week?', 'a1', { header: 'A question', why: 'The work waits on it.', words: true, asks: 'yours' });
    await release(ctx, w.session, w.one, undefined, 'r1');
    await rest();
    await w.pass();
    expect([await queued(), await lead()]).toEqual([[], 'person']);
    await answerQuestion(ctx, w.p, w.one, { text: 'A week, never more.' }, 'ans1');
    // Read before any pass ran: the page has a builder on it, and the side panel says so with it.
    expect([(await queued()).length, await lead()]).toEqual([1, 'run']);
    expect((await queued())[0]).toContain('A week, never more.');
    await w.press(w.one, 2);
    await w.pass();
    expect((await queued()).length).toBe(1);
    // Its machine is away: the message waits there, however long, and nobody is said to be at work.
    const waking = async () => wakingOf(ctx, (await findItem(ctx, w.p, w.one)).item);
    await ctx.db.query('update sprout_hosted set away = false');
    expect(await waking()).toEqual({ answeredBy: w.p.userId });
    await ctx.db.query('update sprout_hosted set away = true');
    await ctx.db.query("update wake_outcomes set outcome_at = now() - interval '1 day'");
    await ctx.db.query("update item_rows set resume_until = now() - interval '20 hours' where key = $1", [w.one]);
    expect(await waking()).toEqual({ answeredBy: w.p.userId, away: true });
  });

  test('an answer whose session is gone starts one builder, which reads the answer first, and never a second; one whose session may still wake starts none', async () => {
    const w = await pressed();
    const { ctx } = w.t;
    // A task is its person's own work, so an answer starts only work a builder takes.
    expect((await w.t.json(`/api/v1/workspaces/${w.own.slug}/documents`, { method: 'POST', headers: w.as, body: JSON.stringify({ yaml: 'title: Shop work\nkind: { prefix: SW, name: Shop work, base: work-item }\nviews: []\n' }) })).status).toBe(201);
    const one = (await put(ctx, w.p, { kind: 'SW', title: 'Cache the orders', owner: 'me' }, 'g4')).key;
    await claim(ctx, w.session, one, undefined, 'c1');
    await ask(ctx, w.session, one, 'Should the cache live a week?', 'a1', { header: 'A question', why: 'The work waits on it.', words: true, asks: 'yours' });
    await release(ctx, w.session, one, undefined, 'r1');
    await answerQuestion(ctx, w.p, one, { text: 'A week, never more.' }, 'ans1');
    const run = async () => [await answerPass(ctx), await createWorker(ctx).drain().then(() => w.pass()).then(() => w.chats(one)).then((c) => c.length)];
    // The session that asked is on the line: the answer is its own to read.
    expect(await run()).toEqual([0, 0]);
    await ctx.db.query("update runs set seen_at = now() - interval '1 hour', last_at = now() - interval '1 hour'");
    await ctx.db.query('update item_rows set resume_run = null, resume_agent = null, resume_until = null, resume_woke = false, waiter = null where key = $1', [one]);
    expect(await run()).toEqual([1, 1]);
    const [chat] = await w.chats(one);
    const [{ told }] = (await ctx.db.query<{ told: string }>("select body -> 'about' ->> 'text' as told from sprout_events where conversation_id = $1 and body ->> 'kind' = 'about'", [chat!.id])) as [{ told: string }];
    expect(told).toContain('A week, never more.');
    expect(await run()).toEqual([0, 1]);
    // Stopped by its person, the old answer starts nothing again.
    await abort(ctx, w.p, one, 'Not now.', 'stop-one');
    expect(await run()).toEqual([0, 1]);
  });
});
