/** The Floor (VAN-5017): runs read by where they stand, and a person's stop, resume, and steer, which the run hears on its next beat. */
import { describe, expect, test } from 'bun:test';
import { settleModels, world } from '../testing.ts';
import { scratchContext } from '../scratch.ts';
import type { AppContext } from '../context.ts';
import type { HttpError } from '../http.ts';
import { createAgent } from '../auth/agents.ts';
import type { Principal } from '../auth/principal.ts';
import { link, move, note, put } from '../tracking/write.ts';
import { claim, finish } from '../tracking/work.ts';
import { ask } from '../tracking/questions.ts';
import { setTurn } from '../tracking/rest.ts';
import { beat, endRun } from '../tracking/liveness.ts';
import { resumeRun, steerRun, stopRun } from './control.ts';
import { answerRun, runAsksOf } from './run-ask.ts';
import { ANSWERS_APP, answerId, answersFor, AskBody, dropGoneAsks, openAsk, reportAnswer } from '../tracking/run-asks.ts';
import { replyOf, replyRun } from './reply.ts';
import { listenerBeat } from '../tracking/wake.ts';
import { createConversation } from '../sprout/store.ts';
import { wakeId } from '../tracking/listener.ts';
import { foldNews } from '../tracking/wake-outcome.ts';
import { floorCounts, floorGroups, floorRuns, liveOn, spendOf } from './read.ts';
import { laneState, restartOf } from '../web/floor-day.ts';
import { runStatus } from './words.ts';
import { agentCards, agentWhole } from './agents.ts';

const WORK = `title: Shop work
kind: { prefix: SW, name: Shop work, base: work-item }
views: []
`;

/** A kind whose shipping state only proof moves on. */
const SHIPPED = `title: Shipped work
kind: { prefix: SP, name: Shipped work, lifecycle: flow }
views:
  - id: flow
    kind: lifecycle
    title: How shipped work ships
    states:
      - { id: open, text: Open, class: not-started }
      - { id: building, text: Building, class: in-progress }
      - { id: shipping, text: Shipping, class: in-progress }
      - { id: done, text: Done, class: done, evidence: [{ deployment: production }] }
    moves:
      - { from: open, to: building, who: [author] }
      - { from: building, to: shipping, who: [author] }
      - { from: shipping, to: done, who: [proof] }
`;

const floor = world(async (t) => {
  const me = await t.bearer('author');
  const other = await t.bearer('stranger');
  const ws = ((await t.json('/api/v1/workspaces', { headers: me.headers })).body['workspaces'] as { slug: string }[])[0]!;
  for (const yaml of [WORK, SHIPPED]) expect((await t.json(`/api/v1/workspaces/${ws.slug}/documents`, { method: 'POST', headers: me.headers, body: JSON.stringify({ yaml }) })).status).toBe(201);
  for (const [i, title] of ['Cache the prices', 'Read through the cache', 'Warm the cache'].entries()) await put(t.ctx, me.principal, { kind: 'SW', title, owner: 'me' }, `p${i}`);
  await put(t.ctx, me.principal, { kind: 'SP', title: 'Ship the price list', owner: 'me' }, 'p9');
  const agent = await createAgent(t.ctx.db, { orgId: me.principal.orgId, userId: me.principal.userId, name: 'shop', client: 'claude-code', host: 'laptop-1' });
  return { me, other, agent: agent.id };
});

async function seeded() {
  const t = await floor();
  const { me, other } = t.made;
  const agent = { id: t.made.agent };
  const run = (id: string): Principal => ({ ...me.principal, agent: { id: agent.id, label: 'shop on laptop-1' }, surface: 'mcp', run: id });
  /** A beat once the worker folded the feed into each run's news (VANW-6389), as it does within a second. */
  const heard = async (p: Principal, ctx: AppContext = t.ctx) => {
    await settleModels(ctx);
    return beat(ctx, p, undefined);
  };
  return { t, me, other, agent, run, heard };
}

const refusal = (p: Promise<unknown>): Promise<HttpError> => p.then(() => { throw new Error('not refused'); }, (e: unknown) => e as HttpError);

describe('the Floor reads runs by where they stand', () => {
  test('a run at work, one a person stopped, and one that finished, with its spend', async () => {
    const { t, me, other, agent, run } = await seeded();
    const a = run('run-a');
    await beat(t.ctx, a, undefined);
    await claim(t.ctx, a, 'AUTH-1', undefined, 'c1');
    const b = run('run-b');
    await claim(t.ctx, b, 'AUTH-2', undefined, 'c2');
    await finish(t.ctx, b, 'AUTH-2', { run: { summary: 'Reads go through the cache.', proof: ['commit 4242abc'], cost: { amount: 1.5, currency: 'USD' } } }, 'f1');
    const c = run('run-c');
    await beat(t.ctx, c, undefined);
    await claim(t.ctx, c, 'AUTH-3', undefined, 'c3');
    expect(await stopRun(t.ctx, me.principal, 'run-c')).toEqual({ stopped: ['AUTH-3'] });
    const runs = await floorRuns(t.ctx, me.principal);
    const by = new Map(runs.map((r) => [r.id, r]));
    expect(by.get('run-a')).toMatchObject({ state: 'working', live: true, item: { key: 'AUTH-1' }, agent: { name: 'shop', host: 'laptop-1' }, person: { name: 'author' } });
    expect(by.get('run-b')).toMatchObject({ state: 'finished', spend: { amount: 1.5, currency: 'USD' }, summary: 'Reads go through the cache.' });
    expect(by.get('run-c')).toMatchObject({ state: 'stopped', stop: { how: 'stopped', by: 'author', resumable: true }, item: { key: 'AUTH-3' } });
    const g = floorGroups(runs);
    expect([g.working.map((r) => r.id), g.stopped.map((r) => r.id), g.finished.map((r) => r.id)]).toEqual([['run-a'], ['run-c'], ['run-b']]);
    expect(spendOf(runs)).toEqual([{ currency: 'USD', amount: 1.5 }]);
    // A person who reads none of its items sees none of its runs, and not the agent.
    expect(await floorRuns(t.ctx, other.principal)).toEqual([]);
    expect(await agentCards(t.ctx, other.principal)).toEqual([]);
    expect((await refusal(agentWhole(t.ctx, other.principal, agent.id))).status).toBe(404);
    const card = (await agentCards(t.ctx, me.principal))[0]!;
    expect(card).toMatchObject({ name: 'shop', working: 1, stopped: 1, holds: ['AUTH-1'], month: { amount: 1.5, currency: 'USD' } });
    expect((await agentWhole(t.ctx, me.principal, agent.id)).runs.map((r) => r.id).sort()).toEqual(['run-a', 'run-b', 'run-c']);
  });

  test('a run that ends: exited, its work stays stopped and cannot be resumed, and Restart hands it back once; let go where only proof moves on, it finished its part', async () => {
    const { t, me, agent, run } = await seeded();
    await put(t.ctx, me.principal, { item: 'AUTH-1', delegate: true }, 'd0');
    const a = run('run-a');
    await beat(t.ctx, a, undefined);
    await claim(t.ctx, a, 'AUTH-1', undefined, 'c1');
    await endRun(t.ctx, a);
    const runOf = async (id: string) => (await floorRuns(t.ctx, me.principal)).find((r) => r.id === id)!;
    const stopped = await runOf('run-a');
    expect(stopped).toMatchObject({ state: 'stopped', live: false, stop: { how: 'exited', resumable: false } });
    expect(stopped.stop?.heldUntil).toBeDefined();
    expect((await refusal(resumeRun(t.ctx, me.principal, 'run-a'))).message).toContain('no longer beats');
    const lapsed = () => t.ctx.db.query("select 1 from notifications where user_id = $1 and kind = 'lapsed'", [me.principal.userId]);
    expect(await lapsed()).toHaveLength(1);
    // Restart hands the item back to the run that stopped, even when it was handed to agents already, and is offered no more.
    const restart = restartOf(stopped)!;
    expect(restart).toMatchObject({ method: 'PUT', url: '/api/v1/items', body: { item: 'AUTH-1', delegate: agent.id } });
    await put(t.ctx, me.principal, restart.body as { item: string; delegate: string }, 'd1');
    const back = await runOf('run-a');
    expect(back).toMatchObject({ state: 'stopped', stop: { how: 'exited' } });
    expect(back.stop?.handedBack).toBeDefined();
    expect(restartOf(back)).toBeNull();

    // Let go where only proof moves it on: no stop, no notice, and it says who moves next.
    const b = run('run-b');
    await beat(t.ctx, b, undefined);
    await claim(t.ctx, b, 'AUTH-4', undefined, 'c2');
    await move(t.ctx, b, 'AUTH-4', { to: 'building' }, 'm1');
    await move(t.ctx, b, 'AUTH-4', { to: 'shipping' }, 'm2');
    await endRun(t.ctx, b);
    expect(await runOf('run-b')).toMatchObject({ state: 'finished', stop: null, item: { key: 'AUTH-4' }, next: { key: 'AUTH-4', who: 'the hub' } });
    expect(await lapsed()).toHaveLength(1);
  });
});

describe('an open session whose turn ended waits on its person only with work in hand or a question open', () => {
  test('finished with nothing asked, it is done everywhere; holding work, it waits; asked, it waits after it lets go and after it closes; waiting on the hub, it is idle', async () => {
    const { t, me, run } = await seeded();
    const stand = async (id: string) => {
      const r = (await floorRuns(t.ctx, me.principal)).find((x) => x.id === id)!;
      return { lane: laneState(r), says: runStatus(r, me.principal.userId).text, key: r.item?.key };
    };
    const a = run('run-a');
    await beat(t.ctx, a, undefined);
    await claim(t.ctx, a, 'AUTH-1', undefined, 'c1');
    await setTurn(t.ctx, a, 'run-a', 'person');
    expect(await stand('run-a')).toEqual({ lane: 'waits', says: 'waits on you', key: 'AUTH-1' });
    await finish(t.ctx, a, 'AUTH-1', { run: { summary: 'The prices are cached.', proof: ['commit 4242abc'] } }, 'f1');
    await setTurn(t.ctx, a, 'run-a', 'person');
    expect(await stand('run-a')).toEqual({ lane: 'finished', says: 'finished', key: 'AUTH-1' });
    expect(await liveOn(t.ctx, me.principal, ['AUTH-1'], ['run-a'])).toEqual([]);

    const b = run('run-b');
    await beat(t.ctx, b, undefined);
    await claim(t.ctx, b, 'AUTH-2', undefined, 'c2');
    await ask(t.ctx, b, 'AUTH-2', '**How large is the cache?**', 'a1', { asks: 'choice', choices: [{ pick: true, because: 'It is the safer path.', label: 'Small', line: 'Fits the shop today.' }, { label: 'Large', line: 'Room for the sale.' }], header: 'Cache size', why: 'The work waits on it.' });
    await setTurn(t.ctx, b, 'run-b', 'person');
    expect(await stand('run-b')).toEqual({ lane: 'waits', says: 'asks you', key: 'AUTH-2' });
    await endRun(t.ctx, b);
    expect(await stand('run-b')).toEqual({ lane: 'waits', says: 'asks you', key: 'AUTH-2' });

    const c = run('run-c');
    await beat(t.ctx, c, undefined);
    await claim(t.ctx, c, 'AUTH-3', undefined, 'c3');
    await link(t.ctx, c, 'AUTH-3', { rel: 'waits-on', target: 'AUTH-2' }, 'l1');
    await setTurn(t.ctx, c, 'run-c', 'person');
    expect((await stand('run-c')).lane).toBe('idle');
    expect(await floorCounts(t.ctx, me.principal, new Date(Date.now() - 3_600_000), 'UTC', 'state')).toEqual([{ key: 'finished', n: 1 }, { key: 'working', n: 2 }]);
  });
});

describe('a person stops, resumes, and steers a run, and the run hears it on its next beat', () => {
  test('stop fences the run; resume lifts the fence and tells it what to take back', async () => {
    const { t, me, run, heard } = await seeded();
    const a = run('run-a');
    await beat(t.ctx, a, undefined);
    await claim(t.ctx, a, 'AUTH-1', undefined, 'c1');
    await stopRun(t.ctx, me.principal, 'run-a');
    expect(await heard(a)).toEqual({ back: [], taken: [], stopped: [{ item: 'AUTH-1', by: 'author' }] });
    // Told once.
    expect(await heard(a)).toEqual({ back: [], taken: [] });
    expect((await refusal(claim(t.ctx, a, 'AUTH-1', undefined, 'c2'))).message).toContain('a person stopped your run on AUTH-1');
    expect((await refusal(stopRun(t.ctx, me.principal, 'run-a'))).message).toContain('holds no item now');
    expect(await resumeRun(t.ctx, me.principal, 'run-a')).toEqual({ items: ['AUTH-1'] });
    expect(await heard(a)).toEqual({ back: [], taken: [], resumed: { by: 'author', items: ['AUTH-1'] } });
    expect((await claim(t.ctx, a, 'AUTH-1', undefined, 'c3')).line).toContain('AUTH-1 is claimed by you');
    expect((await floorRuns(t.ctx, me.principal))[0]).toMatchObject({ state: 'working', stop: null });
  });

  test('a steer is a note on the item the run works, heard once on its next beat', async () => {
    const { t, me, run, heard } = await seeded();
    const a = run('run-a');
    await beat(t.ctx, a, undefined);
    await claim(t.ctx, a, 'AUTH-2', undefined, 'c1');
    expect((await steerRun(t.ctx, me.principal, 'run-a', 'Keep the old reads until the cache is warm.')).line).toBe('noted on AUTH-2, to run run-a');
    // The pass that follows the feed keeps the news as a row; the beat hands it back and it is told.
    await settleModels(t.ctx);
    const kept = () => t.ctx.db.query<{ kind: string }>("select kind from run_news where run = 'run-a'");
    expect(await kept()).toEqual([{ kind: 'heard' }]);
    expect(await heard(a)).toEqual({ back: [], taken: [], heard: [{ item: 'AUTH-2', by: 'author', text: 'Keep the old reads until the cache is warm.' }] });
    expect(await kept()).toEqual([]);
    expect(await heard(a)).toEqual({ back: [], taken: [] });
    // Another agent steers it with a note to it; a plain note from an agent, and the run's own notes, are not steers.
    const chief = run('run-chief');
    // A note to `run` reaches the run whose claim holds, though no runtime reports it at work.
    expect((await note(t.ctx, chief, 'AUTH-2', 'The owner moved the launch up: ship the read path first.', 'n1', { to: 'run' })).line).toBe('noted on AUTH-2, to run run-a');
    await note(t.ctx, chief, 'AUTH-2', 'A finding for whoever reads this later.', 'n2');
    await note(t.ctx, a, 'AUTH-2', 'Where I stopped.', 'n3', { to: 'run' });
    expect(await heard(a)).toEqual({ back: [], taken: [], heard: [{ item: 'AUTH-2', by: 'author', text: 'The owner moved the launch up: ship the read path first.' }] });
    expect(await heard(a)).toEqual({ back: [], taken: [] });
    // With no run on the item, the note waits for the next round.
    expect((await note(t.ctx, chief, 'AUTH-3', 'Start from the cache key.', 'n4', { to: 'run' })).line).toBe('noted on AUTH-3, for the next round');
  });

  test('only a person acts on a run, someone who does not write the item may not stop another person\'s run, and the routes answer as the service does', async () => {
    const { t, me, other, run } = await seeded();
    const a = run('run-a');
    await beat(t.ctx, a, undefined);
    await claim(t.ctx, a, 'AUTH-1', undefined, 'c1');
    expect((await refusal(stopRun(t.ctx, a, 'run-a'))).status).toBe(403);
    expect((await refusal(stopRun(t.ctx, other.principal, 'run-a'))).status).toBeGreaterThanOrEqual(400);
    expect((await refusal(stopRun(t.ctx, other.principal, 'no-such-run'))).status).toBe(404);
    // The routes answer as the service does.
    const post = (path: string, body?: unknown) => t.json(`/api/v1/runs/run-a/${path}`, { method: 'POST', headers: me.headers, ...(body ? { body: JSON.stringify(body) } : {}) });
    expect((await post('steer', { text: 'Smaller steps.' })).body).toMatchObject({ status: 'done', key: 'AUTH-1' });
    expect((await post('stop')).body).toEqual({ stopped: ['AUTH-1'] });
    expect((await post('resume')).body).toEqual({ items: ['AUTH-1'] });
    expect((await post('steer', { text: '' })).status).toBe(400);
  });

  test('a beat of a live session is one statement, a claim past half its time is renewed, and a restart between two beats loses nothing: the news waits in its row', async () => {
    const { t, me, run, heard } = await seeded();
    const a = run('run-a');
    await beat(t.ctx, a, undefined);
    await claim(t.ctx, a, 'AUTH-1', undefined, 'c1');
    let sent = 0;
    const counted: AppContext = { ...t.ctx, db: new Proxy(t.ctx.db, { get: (db, k) => (k === 'query' ? (text: string, params?: readonly unknown[]) => (sent++, db.query(text, params)) : Reflect.get(db, k)) }) };
    for (const _ of [1, 2]) {
      sent = 0;
      expect(await beat(counted, a, undefined)).toEqual({ back: [], taken: [] });
      expect(sent).toBe(1);
    }
    // A claim past half its time takes a second statement, which renews it.
    await t.ctx.db.query("update item_rows set claim_until = now() + interval '5 minutes' where key = 'AUTH-1'");
    sent = 0;
    await beat(counted, a, undefined);
    expect(sent).toBe(2);
    expect((await t.ctx.db.query<{ renewed: boolean }>("select claim_until > now() + interval '19 minutes' as renewed from item_rows where key = 'AUTH-1'"))[0]?.renewed).toBe(true);
    // The hub restarts between the note and the beat: a new process on the same database hands the news back once.
    await steerRun(t.ctx, me.principal, 'run-a', 'Ship the read path first.');
    await settleModels(t.ctx);
    const after = await scratchContext({ db: t.ctx.db });
    expect(await heard(a, after)).toEqual({ back: [], taken: [], heard: [{ item: 'AUTH-1', by: 'author', text: 'Ship the read path first.' }] });
    expect(await heard(a, after)).toEqual({ back: [], taken: [] });
  });
});

describe('a person writes to their agent that stopped with work in its hands', () => {
  const SEAT = { machine: 'laptop-1', app: 't3', thread: 'thread-1', session: 'session-1', dir: '/work/shop' };
  async function stopped() {
    const w = await seeded();
    const a = w.run('run-a');
    await beat(w.t.ctx, a, undefined, SEAT);
    await claim(w.t.ctx, a, 'AUTH-1', undefined, 'c1');
    await setTurn(w.t.ctx, a, 'run-a', 'person');
    const me = w.me.principal;
    const card = async () => (await floorRuns(w.t.ctx, me, { runs: ['run-a'] }))[0]!;
    const listens = () => listenerBeat(w.t.ctx.db, { orgId: me.orgId, userId: me.userId, machine: 'laptop-1', apps: ['t3'] });
    return { ...w, a, me, card, listens, offer: async () => replyOf(w.t.ctx.db, me, await card()) };
  }

  test('their words reach its own conversation once and whole, news of other work never takes their place, and it keeps its claim', async () => {
    const w = await stopped();
    await w.listens();
    expect(await w.offer()).toMatchObject({ holds: 'AUTH-1' });
    await replyRun(w.t.ctx, w.me, await w.card(), ' Use the small cache.\nThen run the tests. ');
    expect(await w.offer()).toMatchObject({ sent: 'Use the small cache.\nThen run the tests.' });
    expect(await foldNews(w.t.ctx.db, { orgId: w.me.orgId, run: 'run-a', message: 'Other work shipped.' })).toBe(false);
    const heard = await w.listens();
    expect(heard).toMatchObject([{ item: 'AUTH-1', run: 'run-a', seat: { thread: 'thread-1' } }]);
    expect(heard[0]!.message).toContain('Use the small cache.\nThen run the tests.');
    expect(await w.listens()).toEqual([]);
    expect(await w.card()).toMatchObject({ claimed: true });
    // Its next turn starts, so there is nothing to write to; once that turn ends, the box is empty again.
    await setTurn(w.t.ctx, w.a, 'run-a', 'agent');
    expect(await w.offer()).toBeNull();
    await setTurn(w.t.ctx, w.a, 'run-a', 'person');
    expect((await w.offer())!.sent).toBeUndefined();
  });

  test('words wait for a machine that sleeps past the hold, are tried again when its app failed, say so when no turn came, and are taken back when their person stops the run', async () => {
    const w = await stopped();
    await w.listens();
    const asleep = async () => {
      await w.t.ctx.db.query("update listeners set seen_at = now() - interval '3 hours', awake_since = now() - interval '9 hours'");
      const until = new Date(Date.now() - 2 * 3_600_000).toISOString();
      await w.t.ctx.db.query("update wake_outcomes set woke_at = now() - interval '3 hours', until = $1, id = $2", [until, wakeId({ item: 'AUTH-1', run: 'run-a', until })]);
    };
    await replyRun(w.t.ctx, w.me, await w.card(), 'Go on.');
    await asleep();
    expect(await w.offer()).toMatchObject({ sent: 'Go on.' });
    expect(await w.listens()).toHaveLength(1);
    // Picked up, and no turn came of it: the box is back, and says so.
    expect((await w.offer())!.sent).toBeUndefined();
    expect((await w.offer())!.missed).toBeDefined();
    // Its app failed to open it: the next beat tries again.
    await replyRun(w.t.ctx, w.me, await w.card(), 'Try this.');
    expect(await w.listens()).toHaveLength(1);
    await w.t.ctx.db.query("update wake_outcomes set outcome = 'failed' where said = 'Try this.'");
    expect(await w.listens()).toHaveLength(1);
    await w.t.ctx.db.query("update wake_outcomes set outcome = 'landed' where said = 'Try this.'");
    await replyRun(w.t.ctx, w.me, await w.card(), 'Go on again.');
    await stopRun(w.t.ctx, w.me, 'run-a');
    expect(await w.listens()).toEqual([]);
  });

  test('a question open in its own app is answered from here once by its own person alone, reaches the listener there, and opens again when it did not land', async () => {
    const w = await stopped();
    const db = w.t.ctx.db;
    const questions = [{ question: 'Did the seed run?', options: [{ label: 'Done', description: 'It ran.' }, { label: 'It failed' }] }];
    const opens = (call: string, more: object = { kind: 'question', questions }) => openAsk(db, w.a, 'run-a', AskBody.parse({ call, ...more }));
    const listens = (apps: readonly string[] = ['t3', ANSWERS_APP]) => answersFor(db, { orgId: w.me.orgId, userId: w.me.userId, machine: 'laptop-1', apps });
    const beats = () => listenerBeat(db, { orgId: w.me.orgId, userId: w.me.userId, machine: 'laptop-1', apps: ['t3', ANSWERS_APP] });
    const box = async () => runAsksOf(db, w.me, await w.card());
    const says = (outcome: Parameters<typeof reportAnswer>[3], reason?: string) => reportAnswer(db, w.me, answerId('run-a', 'toolu_1'), outcome, reason);
    await opens('toolu_1');
    // A listener too old to carry an answer: the question is read here, and answered there.
    await w.listens();
    expect(await box()).toMatchObject({ reaches: false, asks: [{ id: 'toolu_1', questions: [{ text: 'Did the seed run?', choices: [{ label: 'Done', line: 'It ran.' }, { label: 'It failed' }] }] }] });
    expect((await refusal(answerRun(w.t.ctx, w.me, 'run-a', 'toolu_1', 'Done'))).status).toBe(400);
    await beats();
    // It is at work on an ask, never stopped with nothing said; and nobody else reads or answers it.
    expect(await w.offer()).toBeNull();
    expect(await w.card()).toMatchObject({ asks: { owner: w.me.userId }, item: { key: 'AUTH-1' } });
    expect(await runAsksOf(db, w.other.principal, await w.card())).toBeNull();
    expect((await refusal(answerRun(w.t.ctx, w.other.principal, 'run-a', 'toolu_1', 'Done'))).status).toBe(404);
    expect((await refusal(answerRun(w.t.ctx, w.a, 'run-a', 'toolu_1', 'Done'))).status).toBe(403);
    await answerRun(w.t.ctx, w.me, 'run-a', 'toolu_1', ' Done ');
    expect((await refusal(answerRun(w.t.ctx, w.me, 'run-a', 'toolu_1', 'It failed'))).status).toBe(409);
    expect(await box()).toMatchObject({ asks: [{ sent: 'Done' }] });
    expect(await listens(['t3'])).toEqual([]);
    expect((await listens()).map((x) => [x.run, x.call, x.answer, x.seat.app === 't3' && x.seat.thread])).toEqual([['run-a', 'toolu_1', 'Done', 'thread-1']]);
    expect(await listens()).toEqual([]);
    // It did not reach it: the question is open here again, and says why.
    await says('failed', 'it is busy');
    expect(await box()).toMatchObject({ asks: [{ missed: 'it is busy' }] });
    await answerRun(w.t.ctx, w.me, 'run-a', 'toolu_1', 'Done');
    expect(await listens()).toHaveLength(1);
    // A listener that never said what became of it is handed it again; one that did is not.
    await db.query("update run_asks set picked_at = now() - interval '5 minutes'");
    expect(await listens()).toHaveLength(1);
    await says('landed');
    await db.query("update run_asks set picked_at = now() - interval '5 minutes'");
    expect(await listens()).toEqual([]);
    // Two questions on one card and a plan go to their app alone; one no longer open there closes here.
    await opens('toolu_2', { kind: 'question', questions: [...questions, ...questions] });
    expect((await refusal(answerRun(w.t.ctx, w.me, 'run-a', 'toolu_2', 'Done'))).status).toBe(400);
    expect(await says('no-session')).toBe(true);
    expect((await box())!.asks.map((x) => x.id)).toEqual(['toolu_2']);
    // One asked before its session's first beat is kept while that beat is on its way, and let go of when none comes.
    await db.query("update runs set beats = false, seen_at = null where id = 'run-a'");
    await db.query("update listeners set awake_since = now() - interval '9 hours'");
    expect(await dropGoneAsks(db)).toBe(0);
    await db.query("update run_asks set asked_at = now() - interval '1 minute' where call = 'toolu_2'");
    expect((await box())?.asks ?? []).toEqual([]);
    await db.query("update runs set beats = true, seen_at = now() where id = 'run-a'");
    // Its computer slept with it open: it still stands, and says so. Its person stops the run: nothing is asked.
    await db.query("update runs set seen_at = now() - interval '3 hours', last_at = now() - interval '3 hours' where id = 'run-a'");
    await db.query("update listeners set seen_at = now() - interval '3 hours', awake_since = now() - interval '9 hours'");
    expect(await box()).toMatchObject({ asleep: true, reaches: true });
    await stopRun(w.t.ctx, w.me, 'run-a');
    expect(await db.query('select 1 from run_asks')).toEqual([]);
  });

  test('a conversation the hub opened takes their words as its next message, in their name', async () => {
    const w = await seeded();
    const { id } = await createConversation(w.t.ctx.db, w.me.principal, 'sonnet', 'sandbox');
    const a = w.run(`conversation:${id}`);
    await beat(w.t.ctx, a, undefined);
    await claim(w.t.ctx, a, 'AUTH-1', undefined, 'c1');
    await setTurn(w.t.ctx, a, `conversation:${id}`, 'person');
    const card = async () => (await floorRuns(w.t.ctx, w.me.principal, { runs: [`conversation:${id}`] }))[0]!;
    expect(await replyOf(w.t.ctx.db, w.me.principal, await card())).toEqual({ holds: 'AUTH-1', last: expect.anything() });
    await replyRun(w.t.ctx, w.me.principal, await card(), 'Go on.');
    expect(await w.t.ctx.db.query('select text, scheduled from sprout_queue where conversation_id = $1', [id])).toEqual([{ text: 'Go on.', scheduled: false }]);
  });

  test('only its own person writes to it, never an agent, and a machine that does not listen says so and takes no words', async () => {
    const w = await stopped();
    const send = async (p: Principal) => refusal(replyRun(w.t.ctx, p, await w.card(), 'Go on.'));
    expect((await send(w.other.principal)).status).toBe(403);
    expect((await send(w.a)).status).toBe(403);
    expect(await w.offer()).toMatchObject({ why: 'nothing on laptop-1 is listening for the hub' });
    expect((await send(w.me)).message).toContain('nothing on laptop-1 is listening');
    expect(await w.t.ctx.db.query('select 1 from wake_outcomes')).toEqual([]);
  });
});
