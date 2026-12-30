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
    expect(await stand('run-b')).toEqual({ lane: 'waits', says: 'waits on you', key: 'AUTH-2' });
    await endRun(t.ctx, b);
    expect(await stand('run-b')).toEqual({ lane: 'waits', says: 'waits on you', key: 'AUTH-2' });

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
    expect((await note(t.ctx, chief, 'AUTH-2', 'The owner moved the launch up: ship the read path first.', 'n1', undefined, 'run')).line).toBe('noted on AUTH-2, to run run-a');
    await note(t.ctx, chief, 'AUTH-2', 'A finding for whoever reads this later.', 'n2');
    await note(t.ctx, a, 'AUTH-2', 'Where I stopped.', 'n3', undefined, 'run');
    expect(await heard(a)).toEqual({ back: [], taken: [], heard: [{ item: 'AUTH-2', by: 'author', text: 'The owner moved the launch up: ship the read path first.' }] });
    expect(await heard(a)).toEqual({ back: [], taken: [] });
    // With no run on the item, the note waits for the next round.
    expect((await note(t.ctx, chief, 'AUTH-3', 'Start from the cache key.', 'n4', undefined, 'run')).line).toBe('noted on AUTH-3, for the next round');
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
