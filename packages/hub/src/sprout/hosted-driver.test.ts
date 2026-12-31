/** The hub's side of the host contract (ORC-0077), with a host answered by hand: the turns of the contract a well-kept host rarely takes. */
import { afterEach, describe, expect, test } from 'bun:test';
import { fitTo, type Command } from '@vantage/host/contract';
import { agent } from '../mcp/testing.ts';
import { ANA, hostBench, ITEM, MACHINE } from './hosted-bench.ts';
import { machinesOf } from './hosts.ts';
import { pickRepository } from './run-repository.ts';
import { until } from './testing.ts';
import { keepable } from '../db/db.ts';

let bench: Awaited<ReturnType<typeof hostBench>> | undefined;
afterEach(async () => {
  await bench?.close();
  bench = undefined;
});

const TOKENS = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 };

/** A hub with one machine named, and the host on it played by the test. */
async function byHand(cannot: readonly string[] = []) {
  const h = (bench = await hostBench());
  const up = (...frames: object[]) => h.call(ANA, `/api/v1/hosts/${MACHINE}/frames`, 'POST', { lines: frames.map((f) => JSON.stringify(f)) });
  /** The oldest command of a verb the host has yet to answer. */
  const next = async (verb: string) => {
    const rows = await until(() => h.waiting(ANA), (r) => r.some((x) => x.command.do === verb));
    return rows.find((x) => x.command.do === verb)! as { id: string; command: { do: string; turn?: string; session?: string; after?: number; message?: string } };
  };
  const ok = (row: { id: string }, more: object = {}) => ({ re: `hc_${row.id}`, ok: true, ...more });
  const no = (row: { id: string }, why: string) => ({ re: `hc_${row.id}`, ok: false, why, says: `The host says ${why}.` });
  const verbs = async (): Promise<string[]> => (await h.waiting(ANA)).map((x) => x.command.do);
  expect((await up({ hello: 1, agent: 'scripted', person: 'ana@example.com', ...(cannot.length ? { cannot } : {}) })).status).toBe(200);
  const c = await h.open(ANA);
  const event = (n: number, e: object) => ({ conversation: c.id, n, event: e });
  const started = (n: number, turn: string, message = '') => event(n, { kind: 'turn.started', turn, message, model: 'scripted' });
  const text = (n: number, turn: string, delta: string) => event(n, { kind: 'text', turn, block: 0, delta });
  const done = (n: number, turn: string) => event(n, { kind: 'turn.ended', turn, outcome: 'done', model: 'scripted', tokens: TOKENS, costUsd: 0, ms: 1 });
  /** Opens the conversation and takes its first message into a turn; answers the turn. */
  const begin = async (words: string, session = 'ses_1'): Promise<string> => {
    await h.say(ANA, c.id, words);
    await up(ok(await next('start'), { session, at: 0 }));
    const send = await next('send');
    await up(ok(send));
    return send.command.turn!;
  };
  return { h, c, up, next, ok, no, verbs, event, started, text, done, begin };
}

describe("the hub's side of the host contract", () => {
  test("a host that cannot relay a question leaves it in its own window: the card is drawn from its call, and the answer stops the turn and goes as the next message", async () => {
    const b = await byHand(['answer']);
    const turn = await b.begin('Which do I pick?');
    const questions = [{ question: 'Which do you pick?', header: 'Pick', options: [{ label: 'FIG', description: '' }, { label: 'LIME', description: '' }], multiSelect: false }];
    await b.up(b.started(1, turn), b.event(2, { kind: 'tool.started', turn, call: 'ask_1', name: 'AskUserQuestion', input: { questions } }));
    const asked = await until(() => b.h.events(b.c.id), (e) => e.some((x) => x.kind === 'ask'));
    expect(asked.slice(-2)).toMatchObject([{ kind: 'ask', ask: 'ask_1', body: { kind: 'question', questions } }, { kind: 'state', state: 'waiting' }]);
    expect((await b.h.call(ANA, `/api/sprout/conversations/${b.c.id}/send`, 'POST', { type: 'answer', ask: 'ask_1', answer: { answers: { 'Which do you pick?': 'LIME' }, note: 'The green one.' } })).status).toBe(202);
    await b.up(b.ok(await b.next('interrupt')), b.event(3, { kind: 'turn.ended', turn, outcome: 'stopped', model: 'scripted', tokens: TOKENS, costUsd: 0, ms: 1 }));
    const send = (await b.next('send')) as { command: { words?: string } };
    expect(send.command.words).toContain('- Which do you pick? LIME\n\nThe green one.');
  });

  test('a question the person answers in the host window closes its card in Vantage, so a second answer there never stops the turn', async () => {
    const b = await byHand(['answer']);
    const turn = await b.begin('Which do I pick?');
    const questions = [{ question: 'Which do you pick?', header: 'Pick', options: [{ label: 'FIG', description: '' }, { label: 'LIME', description: '' }], multiSelect: false }];
    const said = 'Your questions have been answered: "Which do you pick?"="LIME". You can now continue.';
    // One card ends in a later batch than it was drawn, the other in the same batch.
    await b.up(b.started(1, turn), b.event(2, { kind: 'tool.started', turn, call: 'ask_1', name: 'AskUserQuestion', input: { questions } }));
    await until(() => b.h.events(b.c.id), (e) => e.some((x) => x.kind === 'ask'));
    await b.up(b.event(3, { kind: 'tool.ended', call: 'ask_1', output: said, error: false }));
    await b.up(b.event(4, { kind: 'tool.started', turn, call: 'ask_2', name: 'AskUserQuestion', input: { questions } }), b.event(5, { kind: 'tool.ended', call: 'ask_2', output: 'Interrupted.', error: true }));
    const events = await until(() => b.h.events(b.c.id), (e) => e.filter((x) => x.kind === 'ask.answered').length === 2);
    expect(events.filter((x) => x.kind === 'ask.answered')).toMatchObject([{ ask: 'ask_1', answer: { answers: { 'Which do you pick?': 'LIME' } } }, { ask: 'ask_2', answer: { note: expect.stringContaining('no answer') } }]);
    expect(events.at(-1)).toMatchObject({ kind: 'state', state: 'working' });
    expect((await b.h.call(ANA, `/api/sprout/conversations/${b.c.id}/send`, 'POST', { type: 'answer', ask: 'ask_1', answer: { answers: { 'Which do you pick?': 'FIG' } } })).status).toBe(409);
    expect(await b.verbs()).not.toContain('interrupt');
  });

  test('a send the host refuses as busy waits, and goes again when the turn the agent began itself ends', async () => {
    const b = await byHand();
    await b.h.say(ANA, b.c.id, 'first');
    await b.up(b.ok(await b.next('start'), { session: 'ses_1', at: 0 }));
    const send = await b.next('send');
    // The agent woke itself just before the message came.
    await b.up(b.no(send, 'busy'));
    expect(await b.verbs()).toEqual([]);
    await b.up(b.started(1, 'own_1'), b.text(2, 'own_1', 'FIG'));
    expect(await b.verbs()).toEqual([]);
    await b.up(b.done(3, 'own_1'));
    // The message still waits to go, so the conversation does not rest.
    expect((await b.h.call(ANA, `/api/sprout/conversations/${b.c.id}`)).body).toMatchObject({ state: 'working' });
    const again = await b.next('send');
    expect(again.command).toMatchObject({ turn: send.command.turn, message: send.command.message });
    await b.up(b.ok(again), b.started(4, send.command.turn!, send.command.message), b.text(5, send.command.turn!, 'OK'), b.done(6, send.command.turn!));
    const e = await b.h.events(b.c.id);
    // The message was taken once, and both turns are in the conversation.
    expect(e.filter((x) => x.kind === 'sent').length).toBe(1);
    expect(b.h.said(e)).toEqual(['FIG', 'OK']);
    expect((await b.h.call(ANA, `/api/sprout/conversations/${b.c.id}`)).body).toMatchObject({ state: 'done' });
  });

  test('a session the host let go begins again, told from the hub\'s record what was said before', async () => {
    const b = await byHand();
    const first = await b.begin('The till is in the back room.');
    await b.up(b.started(1, first), b.text(2, first, 'Noted: FIG.'), b.done(3, first), b.event(4, { kind: 'session.ended', why: 'idle' }));
    await b.h.say(ANA, b.c.id, 'second');
    const resume = await b.next('resume');
    expect(resume.command).toMatchObject({ session: 'ses_1' });
    await b.up(b.no(resume, 'no-session'));
    await b.up(b.ok(await b.next('start'), { session: 'ses_2', at: 0 }));
    const send = (await b.next('send')) as { id: string; command: { turn?: string; words?: string } };
    // The new session reads the conversation so far ahead of the new message, once.
    const words = send.command.words!;
    expect(words).toContain('this conversation began before the session you run in now');
    expect(words.indexOf('The till is in the back room.')).toBeLessThan(words.indexOf('Noted: FIG.'));
    expect(words.endsWith('second')).toBe(true);
    expect(words.split('second').length).toBe(2);
    await b.up(b.ok(send), b.started(1, send.command.turn!), b.done(2, send.command.turn!));
    const sent = (await b.h.events(b.c.id)).flatMap((x) => (x.kind === 'sent' ? [x] : []));
    // It knows what was said, so it never says it knows nothing.
    expect(sent.map((x) => x.fresh === true)).toEqual([false, false]);
    // The next resume names the new session.
    await b.up(b.event(3, { kind: 'session.ended', why: 'idle' }));
    await b.h.say(ANA, b.c.id, 'third');
    const again = await b.next('resume');
    expect(again.command).toMatchObject({ session: 'ses_2' });
    // A session the host kept knows what was said: its message goes alone.
    await b.up(b.ok(again, { session: 'ses_2', at: 0 }));
    expect(((await b.next('send')).command as { words?: string }).words).toBe('third');
  });

  test('events the hub missed are asked for again, each is taken once, and what the host let go is passed over', async () => {
    const b = await byHand();
    const turn = await b.begin('first');
    await b.up(b.started(1, turn), b.text(4, turn, 'D'));
    const stream = await b.next('stream');
    expect(stream.command).toMatchObject({ after: 1 });
    // More arrive out of place while the hub waits: it asks once.
    await b.up(b.text(5, turn, 'E'));
    expect(await b.verbs()).toEqual(['stream']);
    await b.up(b.ok(stream, { at: 5 }), b.started(1, turn), b.text(2, turn, 'B'), b.text(3, turn, 'C'), b.text(4, turn, 'D'), b.text(5, turn, 'E'));
    expect(b.h.said(await b.h.events(b.c.id))).toEqual(['BCDE']);
    // A second gap, and this time the host kept none of it: the hub takes what comes next.
    await b.up(b.text(9, turn, 'I'));
    await b.up({ ...b.ok(await b.next('stream'), { at: 9 }), gap: true }, b.text(9, turn, 'I'), b.done(10, turn));
    const e = await b.h.events(b.c.id);
    expect(b.h.said(e)).toEqual(['BCDEI']);
    expect(b.h.ended(e).length).toBe(1);
    expect(await b.verbs()).toEqual([]);
  });

  test('a batch is taken by conversation: each chat\'s events in it are one write however the host mixed them, an answer goes in order with its chat, and the hub says it takes merged text', async () => {
    const b = await byHand();
    // Three chats open on the machine, each with a turn under way.
    const chats = [b.c, await b.h.open(ANA), await b.h.open(ANA)];
    const turns: string[] = [await b.begin('first')];
    for (const c of chats.slice(1)) {
      await b.h.say(ANA, c.id, 'hello');
      const rows = await until(() => b.h.waiting(ANA), (r) => r.some((x) => x.command.do === 'start' && (x.command as { conversation?: string }).conversation === c.id));
      const start = rows.find((x) => x.command.do === 'start' && (x.command as { conversation?: string }).conversation === c.id)!;
      await b.up(b.ok(start, { session: `ses_${c.id}`, at: 0 }));
      const sends = await until(() => b.h.waiting(ANA), (r) => r.some((x) => x.command.do === 'send' && (x.command as { conversation?: string }).conversation === c.id));
      const send = sends.find((x) => x.command.do === 'send' && (x.command as { conversation?: string }).conversation === c.id)! as { id: string; command: { turn?: string } };
      await b.up(b.ok(send));
      turns.push(send.command.turn!);
    }
    const frame = (i: number, n: number, e: object, more: object = {}) => ({ conversation: chats[i]!.id, n, event: e, ...more });
    const writes = { n: 0 };
    const db = b.h.t.ctx.db;
    const transaction = db.transaction.bind(db);
    db.transaction = ((fn: Parameters<typeof transaction>[0]) => {
      writes.n += 1;
      return transaction(fn);
    }) as typeof db.transaction;
    const mixed: object[] = [];
    for (let k = 0; k < 4; k++) for (let i = 0; i < 3; i++) mixed.push(k === 0 ? frame(i, 1, { kind: 'turn.started', turn: turns[i], message: '', model: 'scripted' }) : frame(i, k + 1, { kind: 'text', turn: turns[i], block: 0, delta: String(k) }));
    const answered = await b.up(...mixed);
    db.transaction = transaction;
    expect(answered.body).toEqual({ ok: true, takes: ['merged', 'room'] });
    expect(writes.n).toBe(3);
    for (const c of chats) expect(b.h.said(await b.h.events(c.id))).toEqual(['123']);

    // Pieces merged into one frame are taken as their places; one that begins among those taken asks for what follows.
    await b.up(frame(0, 7, { kind: 'text', turn: turns[0], block: 0, delta: '456' }, { from: 5 }));
    expect(b.h.said(await b.h.events(b.c.id))).toEqual(['123456']);
    await b.up(frame(0, 9, { kind: 'text', turn: turns[0], block: 0, delta: '789' }, { from: 7 }));
    expect((await b.next('stream')).command).toMatchObject({ after: 7 });
    expect(b.h.said(await b.h.events(b.c.id))).toEqual(['123456']);
  });

  test('a run of an item names its repository to a host that named `worktree`, so each builder has a folder of its own, and a host that named none is sent none (VAN-3211)', async () => {
    const { h, up, next } = await byHand();
    await up({ hello: 1, agent: 'scripted', person: 'ana@example.com', can: ['worktree', 'model'] });
    const ws = ((await h.call(ANA, '/api/v1/workspaces')).body['workspaces'] as { slug: string }[])[0]!;
    expect((await h.call(ANA, `/api/v1/workspaces/${ws.slug}/connectors`, 'POST', { name: 'Shop code', slug: 'shop-code', connector: 'git', config: { repositories: ['acme/shop'] }, clientId: 'c-git' })).status).toBeLessThan(300);
    expect((await h.call(ANA, `/api/v1/items/${ITEM.key}/start`, 'POST', { host: MACHINE })).body).toMatchObject({ started: true });
    const start = (await next('start')).command as Extract<Command, { do: 'start' }>;
    expect(start).toMatchObject({ repository: 'github.com/acme/shop' });
    expect(fitTo(start, [])).not.toHaveProperty('repository');
    // It names the model the hub means, so the machine's own default never decides what the hub's work costs.
    expect(start).toMatchObject({ model: 'opus' });
    expect([fitTo(start, []), fitTo(start, ['model'])].map((c) => c.model)).toEqual([undefined, 'opus']);
    // Among many repositories a feature names its own; with no feature, only the one repository the item's space reads is named.
    const [shop, till] = ['github.com/acme/shop', 'github.com/acme/till'];
    expect([pickRepository([shop, till], [shop, till], ['github/acme/till/drawer']), pickRepository([shop, till], [shop, till], []), pickRepository([shop, till], [shop], [])]).toEqual([till, undefined, shop]);
  });

  test("a builder on a machine that named `stack` is sent every instruction it reads, none of them its person's; a chat there is sent none", async () => {
    const { h, up, next, c } = await byHand();
    await up({ hello: 1, agent: 'scripted', person: 'ana@example.com', can: ['stack'] });
    expect((await h.call(ANA, '/api/v1/me/prefs', 'PUT', { 'sprout.instructions': 'Call me Captain.' })).status).toBeLessThan(300);
    await (await agent(h.t, (await h.t.bearer('ada', { admin: true })).headers)).call('vantage_write', { writes: [{ address: 'instructions', text: 'Orders are called tickets.' }] });
    expect((await h.call(ANA, `/api/v1/items/${ITEM.key}/start`, 'POST', { host: MACHINE })).body).toMatchObject({ started: true });
    const start = (await next('start')).command as Extract<Command, { do: 'start' }>;
    expect(start.stack).toContain('Orders are called tickets.');
    expect(start.stack).not.toContain('Call me Captain.');
    expect(fitTo(start, [])).not.toHaveProperty('stack');
    await h.say(ANA, c.id, 'Hello');
    const chat = (await until(() => h.waiting(ANA), (rows) => rows.length > 1)).map((x) => x.command as Command).find((x) => x.conversation === c.id);
    expect(chat).toMatchObject({ do: 'start' });
    expect(chat).not.toHaveProperty('stack');
  });

  test('a session that ends under a message or a turn ends that turn too, so the conversation stops showing as working, and what waited goes on', async () => {
    const b = await byHand();
    const state = async () => (await b.h.call(ANA, `/api/sprout/conversations/${b.c.id}`)).body['state'];
    // The host took the message, and its session ended before a turn began.
    await b.begin('first');
    expect(await state()).toBe('working');
    await b.up(b.event(1, { kind: 'session.ended', why: 'exited', error: 'The agent fell over.' }));
    expect(await state()).toBe('failed');
    expect(b.h.ended(await b.h.events(b.c.id))).toMatchObject([{ outcome: 'failed', error: 'The agent fell over.' }]);
    // It ended with a turn under way, and another message waiting.
    await b.h.say(ANA, b.c.id, 'second');
    await b.up(b.ok(await b.next('resume'), { session: 'ses_1', at: 0 }));
    const second = await b.next('send');
    await b.up(b.ok(second), b.started(1, second.command.turn!), b.text(2, second.command.turn!, 'FIG'));
    await b.h.say(ANA, b.c.id, 'third');
    await b.up(b.ok(await b.next('steer')), b.event(3, { kind: 'session.ended', why: 'idle' }));
    expect(b.h.ended(await b.h.events(b.c.id)).map((e) => e.outcome)).toEqual(['failed', 'failed']);
    await b.up(b.ok(await b.next('resume'), { session: 'ses_1', at: 0 }));
    const third = await b.next('send');
    expect((third.command as { words?: string }).words).toBe('third');
    // A send the host has yet to answer is not lost: it is refused, and goes again.
    await b.up(b.event(1, { kind: 'session.ended', why: 'idle' }));
    expect(await state()).toBe('working');
    await b.up(b.no(third, 'no-conversation'));
    await b.up(b.ok(await b.next('resume'), { session: 'ses_1', at: 0 }));
    expect((await b.next('send')).command.turn).toBe(third.command.turn!);
  });

  test('an event that does not fit its kind keeps its place, so the end behind it is heard', async () => {
    const b = await byHand();
    const turn = await b.begin('first');
    await b.up(b.started(1, turn), b.event(2, { kind: 'text', turn, delta: 7 }), b.event(3, { kind: 'session.ended', why: 'moved' }));
    expect(await b.verbs()).toEqual([]);
    expect((await b.h.call(ANA, `/api/sprout/conversations/${b.c.id}`)).body).toMatchObject({ state: 'failed' });
  });

  test('a machine whose runner is behind says why, each conversation that waits on it and the list of machines say it too, and its next hello clears it', async () => {
    const b = await byHand();
    expect((await b.h.call(ANA, '/api/v1/hosts')).body).toMatchObject({ runner: { version: expect.any(String), sha256: { 'darwin-arm64': expect.any(String) } } });
    await b.h.t.ctx.db.query('update sprout_hosts set seen_at = null');
    await b.h.say(ANA, b.c.id, 'first');
    await until(() => b.h.events(b.c.id), (e) => e.some((x) => x.kind === 'host'));
    const behind = 'its runner is 1.0.0 and the hub needs 1.2.0; it could not be downloaded';
    const say = () => b.h.call(ANA, `/api/v1/hosts/${MACHINE}/frames`, 'POST', { lines: [], behind });
    expect([(await say()).status, (await say()).status]).toEqual([200, 200]);
    const told = async () => (await b.h.events(b.c.id)).flatMap((x) => (x.kind === 'host' ? [[x.waits, x.why]] : []));
    expect(await told()).toEqual([[true, undefined], [true, behind]]);
    const owner = b.h.key(ANA);
    expect(await machinesOf(b.h.t.ctx.db, owner)).toMatchObject([{ machine: MACHINE, here: false, behind }]);
    await b.up({ hello: 1, agent: 'scripted', person: 'ana@example.com' });
    expect((await told()).at(-1)).toEqual([false, undefined]);
    expect((await machinesOf(b.h.t.ctx.db, owner))?.[0]).not.toHaveProperty('behind');
  });

  test('a stop while the conversation still opens on its host ends it there and then, and the next message opens it again', async () => {
    const b = await byHand();
    await b.h.say(ANA, b.c.id, 'first');
    await b.next('start');
    expect((await b.h.call(ANA, `/api/sprout/conversations/${b.c.id}/send`, 'POST', { type: 'stop' })).status).toBe(202);
    await until(() => b.verbs(), (v) => v.join() === 'stop');
    expect((await b.h.call(ANA, `/api/sprout/conversations/${b.c.id}`)).body).toMatchObject({ state: 'done' });
    expect(b.h.ended(await b.h.events(b.c.id))).toMatchObject([{ outcome: 'stopped' }]);
    await b.h.say(ANA, b.c.id, 'second');
    await b.up(b.ok(await b.next('start'), { session: 'ses_1', at: 0 }));
    expect(((await b.next('send')).command as { words?: string }).words).toContain('second');
  });

  test('a second start of an item whose run never ran a turn ends that run and opens a fresh one, and one that ran a turn is answered or woken', async () => {
    const { h, up, next, ok } = await byHand();
    const start = async () => (await h.call(ANA, `/api/v1/items/${ITEM.key}/start`, 'POST', { host: MACHINE })).body as { started: boolean; resumed?: true; conversation: { id: string } };
    const first = await start();
    // The host opened it and took its first message, and no turn began.
    await up(ok(await next('start'), { session: 'ses_1', at: 0 }));
    await up(ok(await next('send')));
    const second = await start();
    expect(second.started).toBe(true);
    expect(second.conversation.id).not.toBe(first.conversation.id);
    expect((await h.call(ANA, `/api/sprout/conversations/${first.conversation.id}`)).body).toMatchObject({ state: 'done' });
    await up(ok(await next('stop')), ok(await next('start'), { session: 'ses_2', at: 0 }));
    const send = await next('send');
    const say = (n: number, e: object) => ({ conversation: second.conversation.id, n, event: e });
    await up(ok(send), say(1, { kind: 'turn.started', turn: send.command.turn, message: '', model: '' }));
    expect(await start()).toMatchObject({ started: false, conversation: { id: second.conversation.id } });
    await up(say(2, { kind: 'text', turn: send.command.turn, block: 0, delta: 'FIG' }), say(3, { kind: 'turn.ended', turn: send.command.turn, outcome: 'done', model: 'scripted', tokens: TOKENS, costUsd: 0, ms: 1 }));
    expect(await start()).toMatchObject({ started: false, resumed: true, conversation: { id: second.conversation.id } });
  });

  test('a host that says another contract number is still taken, frames that are none are passed over, and a frame the database cannot keep as it stands does not stop the line', async () => {
    const b = await byHand();
    expect((await b.up({ hello: 2, agent: 'scripted', person: 'ana@example.com' })).status).toBe(200);
    expect((await b.h.call(ANA, `/api/v1/hosts/${MACHINE}/frames`, 'POST', { lines: ['not a frame', '{"re":"hc_999999","ok":true}'] })).status).toBe(200);
    expect(await b.h.events(b.c.id)).toEqual([]);
    // A tool's output may hold the character U+0000, which the database keeps in no text: the frame is kept with a mark in its place, and the machine's line goes on.
    const turn = await b.begin('first');
    expect((await b.up(b.started(1, turn), b.text(2, turn, 'a\u0000b'))).status).toBe(200);
    expect(b.h.said(await b.h.events(b.c.id))).toEqual(['a\ufffdb']);
    // So may half of a pair, from a string cut in the middle of a character. A whole pair, and a backslash written before the letters, stay as they are.
    expect((await b.up(b.text(3, turn, 'c\ud83dd'))).status).toBe(200);
    expect(b.h.said(await b.h.events(b.c.id))).toEqual(['a\ufffdbc\ufffdd']);
    expect(keepable('"\\ud83d\\ude00 \\\\u0000 \\ude00 \\ud83d"')).toBe('"\\ud83d\\ude00 \\\\u0000 \\ufffd \\ufffd"');
  });
});
