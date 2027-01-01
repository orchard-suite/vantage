/**
 * A conversation on the shared host does all a chat in the hub does
 * (ORC-0063 point 11): files by their path, the limits of a turn, pictures a
 * tool handed the agent, going back and forking, a secret's card, and the
 * full record of what the agent did. The shared host is played by the test,
 * by hand, as Graft's desk speaks on its line.
 */
import { afterEach, describe, expect, test } from 'bun:test';
import type { Ability } from '@vantage/host';
import { hubPolicy } from '../hub-settings.ts';
import { CODER, hostBench, ANA, BEN, ITEM } from './hosted-bench.ts';
import { forkPath, SPROUT_API, SPROUT_HOSTS_API, type ConversationEvent, type ConversationSummary } from './contract.ts';
import { append } from './store.ts';
import { advance } from './hosted.ts';
import { commandsUnsent } from './hosted-line.ts';
import { resumeDue } from './resume.ts';
import { SHARED_HOST, sharedLine } from './hosts.ts';
import { CUT_OPENING } from './hosted-cut.ts';
import { until } from './testing.ts';
import { monthStart } from '../day.ts';
import { allowance } from '../revise/limits.ts';
import { liveSpent, putBudget } from '../tracking/budget.ts';
import { runsPass } from '../tracking/liveness.ts';
import { stateById } from '../tracking/store.ts';
import { createWorker } from '../worker/loop.ts';

let bench: Awaited<ReturnType<typeof hostBench>> | undefined;
afterEach(async () => {
  await bench?.close();
  bench = undefined;
});

const TOKENS = { input: 10, output: 5, cacheRead: 0, cacheWrite: 0 };
const ALL: readonly Ability[] = ['files', 'limits', 'rewind', 'fork', 'grow', 'secrets', 'model', 'effort', 'switch', 'persona'];
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 1, 2, 3]);

type Row = { id: string; command: { do: string; turn?: string; session?: string; message?: string; words?: string; files?: unknown; limits?: { usd: number; steps: number; more?: { usd: number; steps: number } }; from?: unknown; template?: string; answer?: unknown; runs?: { model: string; effort?: string } } };

/** A hub whose shared host the test plays by hand, with every ability named. */
async function sandbox() {
  const h = (bench = await hostBench({ shared: true }));
  const origin = new URL(h.t.ctx.config.PUBLIC_URL).origin;
  const up = (...frames: object[]) => h.call(h.runtime!, '/api/v1/shared-host/frames', 'POST', { lines: frames.map((f) => JSON.stringify(f)) });
  expect((await up({ hello: 1, agent: 'claude-code', person: '', can: ALL })).status).toBe(200);
  const waiting = (id: string): Promise<Row[]> => h.t.ctx.db.query<Row>('select id, command from sprout_host_commands where conversation_id = $1 order by id', [id]);
  /** The oldest command of a verb the host has yet to answer. */
  const next = async (id: string, verb: string): Promise<Row> => (await until(() => waiting(id), (r) => r.some((x) => x.command.do === verb))).find((x) => x.command.do === verb)!;
  const ok = (row: { id: string }, more: object = {}) => ({ re: `hc_${row.id}`, ok: true, ...more });
  /** The runtime's own call of the hub, as Graft's desk makes it. */
  const runtime = (path: string, init: RequestInit = {}) => h.t.app.request(`/api/v1${path}`, { ...init, headers: { ...h.runtime!, origin, ...(init.headers as Record<string, string> | undefined) } });
  const event = (c: string, n: number, e: object) => ({ conversation: c, n, event: e });
  const ended = (c: string, n: number, turn: string, more: object = {}) => event(c, n, { kind: 'turn.ended', turn, outcome: 'done', model: 'claude-test', tokens: TOKENS, costUsd: 0.01, ms: 5, ...more });
  const chat = async (as: Record<string, string>): Promise<ConversationSummary> => (await h.call(as, SPROUT_API, 'POST', { template: CODER })).body as unknown as ConversationSummary;
  /** Takes the conversation's next message into a turn: opens it first when it is not open. */
  const take = async (id: string, open?: 'start' | 'resume', session = 'ses_1'): Promise<Row> => {
    if (open) await up(ok(await next(id, open), { session, at: 0 }));
    const send = await next(id, 'send');
    await up(ok(send));
    return send;
  };
  const events = (id: string): Promise<ConversationEvent[]> => h.events(id);
  return { h, up, next, ok, runtime, event, ended, chat, take, events, waiting };
}

describe('a conversation on the shared host', () => {
  test('a message hands its files by their path, which only the runtime fetches, and says what its turn may take', async () => {
    const s = await sandbox();
    const c = await s.chat(BEN);
    const form = new FormData();
    form.set('file', new File(['the till counts'], 'till.txt', { type: 'text/plain' }));
    const kept = (await (await s.h.t.app.request(`${SPROUT_API}/${c.id}/attachments`, { method: 'POST', headers: { ...BEN, origin: new URL(s.h.t.ctx.config.PUBLIC_URL).origin }, body: form })).json()) as { id: string; size: number };
    expect((await s.h.say(BEN, c.id, 'Read the file.', { attachments: [kept] })).status).toBe(202);
    const send = await s.take(c.id, 'start');
    const path = `/sprout/shared/${c.id}/attachments/${kept.id}`;
    expect(send.command.files).toEqual([{ name: 'till.txt', type: 'text/plain', size: kept.size, path }]);
    // The words go as Sprout's always have: the day where the person is heads them.
    expect(send.command.words).toMatch(/^\[[^\n]+\]\n\nRead the file\.$/);
    // A turn takes no more than the hub's caps on every turn, and no more than its person has left.
    const caps = await hubPolicy({ db: s.h.t.ctx.db, config: s.h.t.ctx.config }, s.h.orgId);
    expect(send.command.limits?.steps).toBe(caps.SPROUT_TURN_STEPS);
    expect(send.command.limits!.usd).toBeGreaterThan(0);
    expect(send.command.limits!.usd).toBeLessThanOrEqual(caps.SPROUT_TURN_USD);
    // The file is the runtime's to put in the sandbox, never another's to take.
    const got = await s.runtime(path);
    expect([got.status, await got.text()]).toEqual([200, 'the till counts']);
    expect((await s.h.call(BEN, `/api/v1${path}`)).status).toBe(403);
    expect((await s.runtime(`/sprout/shared/${c.id}/attachments/${'0'.repeat(64)}.txt`)).status).toBe(404);
  });

  test("a space's instructions come once: with the stack of a chat opened there, and with the next message of one its person moves there", async () => {
    const s = await sandbox();
    const post = async (path: string, body: object, verb = 'POST') => {
      const r = await s.h.call(BEN, path, verb, body);
      expect(r.status).toBeLessThan(300);
      return r.body;
    };
    for (const [slug, text] of [['shop', 'Call orders tickets.'], ['billing', 'Round to cents.']] as const) {
      await post('/api/v1/workspaces', { name: slug, slug });
      expect((await post('/api/v1/text/write', { writes: [{ address: `instructions/${slug}`, text }] }))['results']).toMatchObject([{ status: 'saved' }]);
    }
    /** What the runtime reads back as it opens the session, after the message behind the open is written. */
    const opens = async (id: string) => ((await (await s.runtime(`/sprout/shared/${id}?opening=1`)).json()) as { stack: { parts: { layer: string; name: string }[] } }).stack.parts.filter((x) => x.layer === 'space').map((x) => x.name);
    const turn = async (id: string, n: number, sent: Row) => {
      await s.up(s.event(id, 2 * n - 1, { kind: 'turn.started', turn: sent.command.turn!, message: 'x', model: 'claude-test' }), s.ended(id, 2 * n, sent.command.turn!));
      await s.h.when(id, (x) => s.h.ended(x).length === n);
    };
    const c = (await post(SPROUT_API, { template: CODER, space: 'shop', say: { text: 'Count the till.' } })) as unknown as ConversationSummary;
    await s.next(c.id, 'send');
    expect(await opens(c.id)).toEqual(['shop']);
    const first = await s.take(c.id, 'start');
    expect(first.command.words).toContain('/w/shop]');
    expect(first.command.words).not.toContain('Call orders tickets.');
    await turn(c.id, 1, first);
    // Moved while its session is open: the next message brings the second space's, once.
    await post(`${SPROUT_API}/${c.id}`, { space: 'billing' }, 'PATCH');
    await s.h.say(BEN, c.id, 'Now price it.');
    const second = await s.take(c.id);
    expect(second.command.words!.split('Round to cents.')).toHaveLength(2);
    expect(second.command.words).not.toContain('Call orders tickets.');
    await turn(c.id, 2, second);
    await s.h.say(BEN, c.id, 'And again.');
    expect((await s.take(c.id)).command.words).not.toContain('Round to cents.');
  });

  test('a model or a level picked partway through goes with the next message, and a level an admin turned off is refused and never sent', async () => {
    const s = await sandbox();
    const c = await s.chat(BEN);
    const pick = async (body: object) => expect((await s.h.call(BEN, `${SPROUT_API}/${c.id}/send`, 'POST', body)).status).toBe(200);
    await s.h.say(BEN, c.id, 'Count the till.');
    const first = await s.take(c.id, 'start');
    expect(first.command.runs?.effort).toBeUndefined();
    await s.up(s.event(c.id, 1, { kind: 'turn.started', turn: first.command.turn!, message: 'Count the till.', model: 'claude-test' }), s.ended(c.id, 2, first.command.turn!));
    await s.h.when(c.id, (x) => s.h.ended(x).length === 1);
    await pick({ type: 'model', model: 'quay-fast' });
    await pick({ type: 'effort', effort: 'high' });
    await s.h.say(BEN, c.id, 'Now price it.');
    const second = await s.take(c.id);
    expect(second.command.runs).toEqual({ model: 'quay-fast', effort: 'high' });
    await s.up(s.event(c.id, 3, { kind: 'turn.started', turn: second.command.turn!, message: 'Now price it.', model: 'claude-test' }), s.ended(c.id, 4, second.command.turn!));
    await s.h.when(c.id, (x) => s.h.ended(x).length === 2);
    expect((await s.h.call(ANA, '/api/v1/admin/sprout/settings', 'PATCH', { set: { 'levels.high': false, 'levels.max': false } })).status).toBe(200);
    expect((await s.h.call(BEN, `${SPROUT_API}/${c.id}/send`, 'POST', { type: 'effort', effort: 'max' })).status).toBe(409);
    await s.h.say(BEN, c.id, 'And again.');
    expect((await s.take(c.id)).command.runs).toEqual({ model: 'quay-fast', effort: 'medium' });
  });

  test("a skill the sandbox's agent calls counts in the catalog's uses, as the conversation's person's", async () => {
    const s = await sandbox();
    const c = await s.chat(BEN);
    await s.h.say(BEN, c.id, 'Dock the boat.');
    const turn = (await s.take(c.id, 'start')).command.turn!;
    await s.up(s.event(c.id, 1, { kind: 'turn.started', turn, message: 'Dock the boat.', model: 'claude-test' }), s.event(c.id, 2, { kind: 'tool.started', turn, call: 'k1', name: 'Skill', input: { skill: 'harbor:docking' } }));
    const uses = await until(
      () => s.h.t.ctx.db.query<{ namespace: string; name: string; conversation_id: string }>('select namespace, name, conversation_id from sprout_skill_uses'),
      (rows) => rows.length > 0,
    );
    expect(uses).toEqual([{ namespace: 'harbor', name: 'docking', conversation_id: c.id }]);
  });

  test("the whole record of a turn shows: a tool's pictures by their path, the agent's tasks, its suggestion, a compaction, its limits, and the limit that ended it", async () => {
    const s = await sandbox();
    const c = await s.chat(BEN);
    await s.h.say(BEN, c.id, 'Draw the shop.');
    const turn = (await s.take(c.id, 'start')).command.turn!;
    // The picture goes to the hub before the event that names it; only a picture is kept, and only by the runtime.
    const picture = (body: Uint8Array, type: string, as: Record<string, string> = {}) => s.runtime(`/sprout/shared/${c.id}/pictures`, { method: 'POST', headers: { 'content-type': type, ...as }, body: body as BodyInit });
    expect((await picture(new TextEncoder().encode('not a picture'), 'text/plain')).status).toBe(415);
    expect((await s.h.t.app.request(`/api/v1/sprout/shared/${c.id}/pictures`, { method: 'POST', headers: { ...BEN, origin: new URL(s.h.t.ctx.config.PUBLIC_URL).origin, 'content-type': 'image/png' }, body: PNG as BodyInit })).status).toBe(403);
    const shot = (await (await picture(PNG, 'image/png')).json()) as { path: string; type: string; size: number };
    expect([shot.type, shot.size]).toEqual(['image/png', PNG.length]);
    expect(shot.path).toMatch(new RegExp(`^/sprout/shared/${c.id}/attachments/[0-9a-f]{64}\\.png$`));
    const other = await s.chat(BEN);
    const foreign = { ...shot, path: shot.path.replace(c.id, other.id) };
    await s.up(
      s.event(c.id, 1, { kind: 'turn.started', turn, message: 'Draw the shop.', model: 'claude-test' }),
      s.event(c.id, 2, { kind: 'tool.started', turn, call: 'k1', name: 'Bash', input: { command: 'draw shop' } }),
      s.event(c.id, 3, { kind: 'tool.ended', turn, call: 'k1', output: 'drawn', error: false, pictures: [shot, foreign] }),
      s.event(c.id, 4, { kind: 'task.started', task: 'b1', description: 'Count the till', call: 'k2', background: true, link: 't3code://threads/env/b1' }),
      s.event(c.id, 5, { kind: 'task.ended', task: 'b1', status: 'completed', summary: 'Counted.' }),
      s.event(c.id, 6, { kind: 'compacted', trigger: 'auto', before: 90000, after: 12000 }),
      s.event(c.id, 7, { kind: 'limits', status: 'allowed_warning', window: 'five_hour', used: 0.8, resetsAt: '2026-12-23T20:00:00.000Z' }),
      // A kind of a newer host's is passed over, and the line keeps its place.
      s.event(c.id, 8, { kind: 'weather', sky: 'grey' }),
      s.event(c.id, 9, { kind: 'suggestion', turn, text: 'Now price it.' }),
      s.ended(c.id, 10, turn, { outcome: 'stopped', limit: 'steps', resumable: true, point: 'p1' }),
    );
    const e = await s.h.when(c.id, (x) => s.h.ended(x).length === 1);
    const id = shot.path.split('/').at(-1)!;
    expect(e.filter((x) => x.kind === 'tool.ended')).toEqual([expect.objectContaining({ call: 'k1', output: 'drawn', images: [id] })]);
    expect(e.filter((x) => ['task.started', 'task.ended', 'compacted', 'limits', 'suggestion'].includes(x.kind)).map(({ seq: _s, at: _a, ...x }) => x)).toEqual([
      { kind: 'task.started', task: 'b1', description: 'Count the till', call: 'k2', background: true, link: 't3code://threads/env/b1' },
      { kind: 'task.ended', task: 'b1', status: 'completed', summary: 'Counted.' },
      { kind: 'compacted', trigger: 'auto', before: 90000, after: 12000 },
      { kind: 'limits', status: 'allowed_warning', window: 'five_hour', used: 0.8, resetsAt: '2026-12-23T20:00:00.000Z' },
      { kind: 'suggestion', turn, text: 'Now price it.' },
    ]);
    expect(s.h.ended(e)[0]).toMatchObject({ outcome: 'stopped', limit: 'steps', resumable: true, point: 'p1' });
    // The picture shows from the conversation's own files, for its person.
    expect((await s.h.t.app.request(`${SPROUT_API}/${c.id}/attachments/${id}`, { headers: { ...BEN, origin: new URL(s.h.t.ctx.config.PUBLIC_URL).origin } })).status).toBe(200);
  });

  test('work cut off with its session never shows as running, and the chat wakes once to be told', async () => {
    const s = await sandbox();
    const c = await s.chat(BEN);
    const left = async (row: Row, task: string, description: string, end: object) => {
      await s.up(
        s.event(c.id, 1, { kind: 'turn.started', turn: row.command.turn, message: row.command.message, model: 'claude-test' }),
        s.event(c.id, 2, { kind: 'task.started', task, description, background: true }),
        s.ended(c.id, 3, row.command.turn!, { running: true }),
        s.event(c.id, 4, { kind: 'session.ended', ...end }),
      );
      return (await s.events(c.id)).findLast((x) => x.kind === 'task.ended');
    };
    await s.h.say(BEN, c.id, 'Count the shop.');
    expect(await left(await s.take(c.id, 'start'), 'b1', 'Count the till', { why: 'idle' })).toMatchObject({ task: 'b1', status: 'stopped', cut: true });
    // Nobody wrote: the hub wakes it, in the session it had, with what was lost.
    const wake = await s.take(c.id, 'resume');
    expect(wake.command.words).toContain(`${CUT_OPENING}, and it was cut off:\n- Count the till\n`);
    // Cut off again before anyone wrote: it waits for its person, and their next words carry it.
    expect(await left(wake, 'b2', 'Count the dock', { why: 'exited' })).toMatchObject({ task: 'b2', status: 'stopped', cut: true });
    expect(await s.waiting(c.id)).toEqual([]);
    await s.h.say(BEN, c.id, 'How is it going?');
    const words = (await s.take(c.id, 'resume')).command.words!;
    expect([words.includes('- Count the dock'), words.includes('Count the till'), words.endsWith('How is it going?')]).toEqual([true, false, true]);
  });

  test('a host that starts again keeps the work left running in what it holds, is asked for what followed, and stops what the hub let go of', async () => {
    const s = await sandbox();
    const [held, lost, over] = [await s.chat(BEN), await s.chat(ANA), await s.chat(BEN)];
    for (const c of [held, lost, over]) {
      await s.h.say(c === lost ? ANA : BEN, c.id, 'Count the till.');
      const { turn, message } = (await s.take(c.id, 'start')).command;
      await s.up(s.event(c.id, 1, { kind: 'turn.started', turn, message, model: 'claude-test' }), s.event(c.id, 2, { kind: 'task.started', task: 'b1', description: 'Count the till', background: true }), s.ended(c.id, 3, turn!, { running: true }));
    }
    await s.up(s.event(over.id, 4, { kind: 'task.ended', task: 'b1', status: 'completed', summary: '' }), s.event(over.id, 5, { kind: 'session.ended', why: 'idle' }));
    await s.up({ hello: 1, agent: 'claude-code', person: '', can: ALL, holds: [held.id, over.id] });
    const ends = async (id: string) => (await s.events(id)).flatMap((x) => (x.kind === 'task.ended' ? [x.status] : []));
    expect([await ends(held.id), await ends(lost.id), await ends(over.id)]).toEqual([[], ['stopped'], ['completed']]);
    expect((await s.waiting(held.id)).map((r) => r.command)).toMatchObject([{ do: 'stream', after: 3 }]);
    expect((await s.waiting(over.id)).map((r) => r.command)).toMatchObject([{ do: 'stop' }]);
    expect((await s.next(lost.id, 'send')).command.words).toContain(CUT_OPENING);
  });

  test('going back opens the next session from the point gone back to, and a fork opens from its source\'s session', async () => {
    const s = await sandbox();
    const c = await s.chat(BEN);
    const turnOf = async (text: string, open?: 'start', point = 'p') => {
      await s.h.say(BEN, c.id, text);
      const turn = (await s.take(c.id, open)).command.turn!;
      const n = (await s.events(c.id)).filter((x) => x.kind === 'turn.ended').length * 3;
      await s.up(s.event(c.id, n + 1, { kind: 'turn.started', turn, message: text, model: 'claude-test' }), s.event(c.id, n + 2, { kind: 'text', turn, block: 0, delta: 'Done.' }), s.ended(c.id, n + 3, turn, { point }));
      await s.h.when(c.id, (x) => x.at(-1)?.kind === 'state' && x.filter((y) => y.kind === 'turn.started' && y.turn === turn).length === 1 && x.some((y) => y.kind === 'turn.ended' && y.turn === turn));
      return turn;
    };
    const t1 = await turnOf('First.', 'start', 'p1');
    await turnOf('Second.', undefined, 'p2');
    const second = (await s.events(c.id)).filter((x) => x.kind === 'sent').at(-1)! as Extract<ConversationEvent, { kind: 'sent' }>;
    expect((await s.h.call(BEN, `${SPROUT_API}/${c.id}/send`, 'POST', { type: 'rewind', message: second.id })).status).toBeLessThan(300);
    await s.h.say(BEN, c.id, 'Again.');
    // The open session ends, and the next goes on from the point before the message gone back past.
    await s.up(s.ok(await s.next(c.id, 'stop')));
    const resume = await s.next(c.id, 'resume');
    expect(resume.command).toMatchObject({ session: 'ses_1', from: { at: 'p1' }, template: CODER });
    // Open there, the session takes the message: it went on from the point already.
    await s.up(s.ok(resume, { session: 'ses_1', at: 0 }));
    expect((await s.next(c.id, 'send')).command).toMatchObject({ words: expect.stringContaining('Again.') });
    expect((await s.waiting(c.id)).map((x) => x.command.do)).not.toContain('stop');

    const fork = (await s.h.call(BEN, forkPath(c.id), 'POST', { turn: t1 })).body as unknown as ConversationSummary;
    expect(fork).toMatchObject({ host: 'sandbox', template: CODER });
    await s.h.say(BEN, fork.id, 'Fork on.');
    expect((await s.next(fork.id, 'resume')).command).toMatchObject({ session: 'ses_1', from: { at: 'p1', fork: c.id }, template: CODER });
  });

  test('a turn a limit cut short goes on from any place after it: Sprout is told which message it was on and what it had done, by Resume, by the words keep going, and by the hub once an allowance resets', async () => {
    const s = await sandbox();
    const c = await s.chat(BEN);
    const { db } = s.h.t.ctx;
    const act = (what: object) => s.h.call(BEN, `${SPROUT_API}/${c.id}/send`, 'POST', what);
    let n = 0;
    /** Takes the next message into a turn that calls one tool, and ends it. */
    const turnOf = async (command: string, more: object = {}, open?: 'start'): Promise<{ turn: string; words: string }> => {
      const { command: sent } = await s.take(c.id, open);
      const turn = sent.turn!;
      await s.up(s.event(c.id, ++n, { kind: 'turn.started', turn, message: sent.message, model: 'claude-test' }), s.event(c.id, ++n, { kind: 'tool.started', turn, call: `k${n}`, name: 'Bash', input: { command } }), s.event(c.id, n + 1, { kind: 'tool.ended', turn, call: `k${n++}`, output: 'ok', error: false }), s.ended(c.id, ++n, turn, more));
      await s.h.when(c.id, (x) => x.some((y) => y.kind === 'turn.ended' && y.turn === turn));
      return { turn, words: sent.words! };
    };
    const cut = { outcome: 'stopped', limit: 'steps', resumable: true };
    await s.h.say(BEN, c.id, 'Count the till.');
    const first = await turnOf('count till', cut, 'start');
    await s.h.say(BEN, c.id, 'What is due today?');
    await turnOf('list due');
    // The turn before the last one waits still, and only it goes on.
    expect((await act({ type: 'resume', turn: 'trn_other' })).status).toBe(409);
    expect((await act({ type: 'resume', turn: first.turn })).status).toBe(202);
    const second = await turnOf('count float', cut);
    expect(second.words).toContain('reached the most steps one stretch of work may take');
    expect(second.words).toMatch(/Go on from where that turn stopped[^]*count till[^]*Count the till\.$/);
    expect(second.words).not.toContain('list due');
    expect((await act({ type: 'resume', turn: first.turn })).status).toBe(409);

    // Told to keep going, it reads the message the work began on, all that was done on it, and what its person added.
    await s.h.say(BEN, c.id, 'Keep going, but skip the float.');
    const third = await turnOf('count drawer', { outcome: 'stopped', limit: 'cost', resumable: true });
    expect(third.words).toMatch(/count till[^]*count float[^]*Count the till\.[^]*Keep going, but skip the float\.$/);

    // A turn that stopped at what its person had left waits for the reset, and the hub resumes it then.
    await db.query("insert into ai_user_limits (org_id, user_id, daily_usd, blocked, updated_by) select org_id, id, 2, false, id from users where email = 'ben@example.com'");
    await s.h.say(BEN, c.id, 'Count the safe.');
    const fourth = await turnOf('count safe', { outcome: 'stopped', limit: 'cost', resumable: true });
    const end = s.h.ended(await s.events(c.id)).at(-1)!;
    expect(end).toMatchObject({ limit: 'allowance', resetsAt: expect.any(String) });
    expect((await act({ type: 'resume.later', turn: fourth.turn, on: true })).status).toBe(200);
    expect(await resumeDue(s.h.t.ctx)).toEqual([]);
    await db.query("update sprout_resumes set at = now() - interval '1 minute'");
    expect(await resumeDue(s.h.t.ctx)).toEqual([c.id]);
    expect(await db.query('select 1 from sprout_resumes')).toEqual([]);
    await advance(s.h.t.ctx, c.id);
    expect((await turnOf('count vault')).words).toMatch(/a limit an admin set[^]*Count the safe\.$/);

    // Put away, it is not offered again.
    await s.h.say(BEN, c.id, 'Count the shelf.');
    const last = await turnOf('count shelf', cut);
    expect((await act({ type: 'resume.drop', turn: last.turn })).status).toBe(200);
    expect((await act({ type: 'resume', turn: last.turn })).status).toBe(409);
  });

  test('a turn carries the bigger budget it may move to, never past what its person has left, says so as it grows, and is held to that one', async () => {
    const s = await sandbox();
    const c = await s.chat(BEN);
    const db = s.h.t.ctx.db;
    const caps = await hubPolicy({ db, config: s.h.t.ctx.config }, s.h.orgId);
    await db.query("insert into ai_user_limits (org_id, user_id, daily_usd, blocked, updated_by) select org_id, id, 100, false, id from users where email = 'ben@example.com'");
    await s.h.say(BEN, c.id, 'Count the till.');
    const send = await s.take(c.id, 'start');
    expect(send.command.limits).toEqual({ usd: caps.SPROUT_TURN_USD, steps: caps.SPROUT_TURN_STEPS, more: { usd: caps.SPROUT_BIG_JOB_USD, steps: caps.SPROUT_BIG_JOB_STEPS } });
    // What it had left when it was sent is less than a big job may cost: at the end that was its limit.
    await db.query("update ai_user_limits set daily_usd = 8 where user_id = (select id from users where email = 'ben@example.com')");
    const turn = send.command.turn!;
    const grew = { kind: 'turn.grew', turn, usd: 8, steps: caps.SPROUT_BIG_JOB_STEPS, costUsd: 4.1 } as const;
    await s.up(s.event(c.id, 1, { kind: 'turn.started', turn, message: send.command.message, model: 'claude-test' }), s.event(c.id, 2, { ...grew, why: 'cost' }), s.ended(c.id, 3, turn, { outcome: 'stopped', limit: 'cost', resumable: true }));
    const e = await s.h.when(c.id, (x) => x.some((y) => y.kind === 'turn.ended'));
    expect(e.find((x) => x.kind === 'turn.grew')).toMatchObject(grew);
    expect(e.find((x) => x.kind === 'turn.ended')).toMatchObject({ limit: 'allowance' });
    await s.h.say(BEN, c.id, 'And the float.');
    expect((await s.next(c.id, 'send')).command.limits?.more?.usd).toBeCloseTo(7.99, 5);
  });

  test("a builder in the sandbox spends what agents may, never its person's allowance for chats, and the house's limit counts and stops it", async () => {
    const s = await sandbox();
    const { ctx } = s.h.t;
    const db = ctx.db;
    const caps = await hubPolicy({ db, config: ctx.config }, s.h.orgId);
    const ben = (await db.query<{ id: string }>("select id from users where email = 'ben@example.com'"))[0]!.id;
    // A day of chats left ben two cents.
    await db.query('insert into ai_user_limits (org_id, user_id, daily_usd, blocked, updated_by) values ($1, $2, 0.02, false, $2)', [s.h.orgId, ben]);
    const c = await s.chat(BEN);
    await db.query("update sprout_conversation_rows set works = 'start' where id = $1", [c.id]);
    const mayStill = async () => ((await (await s.runtime(`/sprout/shared/${c.id}`)).json()) as { budget_usd: number }).budget_usd;
    expect(await mayStill()).toBe(1_000_000);
    await s.h.say(BEN, c.id, 'Build the till.');
    const first = await s.take(c.id, 'start');
    // A builder's stretch has one limit of its own, and never grows past it.
    expect(first.command.limits).toMatchObject({ usd: caps.SPROUT_BUILDER_USD });
    expect(first.command.limits!.more).toBeUndefined();
    await s.up(s.event(c.id, 1, { kind: 'turn.started', turn: first.command.turn!, message: 'Build the till.', model: 'claude-test' }), s.ended(c.id, 2, first.command.turn!, { costUsd: 3 }));
    await s.h.when(c.id, (x) => s.h.ended(x).length === 1);
    expect((await allowance(db, ctx.config, s.h.orgId, ben)).today).toBe(0);
    expect(await liveSpent(db, s.h.orgId, { house: true }, monthStart(new Date()))).toEqual({ usd: 3, runs: 1 });

    // The house's limit leaves it 2 dollars, less than a turn may cost: that is the limit that cuts it, and nothing goes past it.
    await putBudget(db, s.h.orgId, { subject: { house: true }, measure: 'money', amount: 5, currency: 'USD', span: 'month', setBy: ben });
    expect(await mayStill()).toBe(2);
    await s.h.say(BEN, c.id, 'And the float.');
    const second = await s.take(c.id);
    expect(second.command.limits!.usd).toBe(2);
    await s.up(s.event(c.id, 3, { kind: 'turn.started', turn: second.command.turn!, message: 'And the float.', model: 'claude-test' }), s.ended(c.id, 4, second.command.turn!, { outcome: 'stopped', limit: 'cost', costUsd: 2, resumable: true }));
    const e = await s.h.when(c.id, (x) => s.h.ended(x).length === 2);
    expect(s.h.ended(e).at(-1)).toMatchObject({ limit: 'allowance', resetsAt: expect.any(String) });
    expect(await liveSpent(db, s.h.orgId, { house: true }, monthStart(new Date()))).toEqual({ usd: 5, runs: 1 });
    expect((await s.h.say(BEN, c.id, 'Go on.')).status).toBe(429);
  });

  test("a builder in the sandbox holds its item from its first turn, and each commit it pushes is its proof, a push the hub heard twice too, until it rests (VAN-5035, VAN-5085)", async () => {
    const s = await sandbox();
    const { ctx } = s.h.t;
    expect((await s.up({ hello: 1, agent: 'claude-code', person: '', can: [...ALL, 'hold'] })).status).toBe(200);
    const { id } = (await ctx.db.query<{ id: string }>('select id from items where key = $1', [ITEM.key]))[0]!;
    const item = async () => (await stateById(ctx.db, id))!;
    const ws = ((await s.h.call(ANA, '/api/v1/workspaces')).body['workspaces'] as { slug: string }[])[0]!;
    const repository = 'github.com/acme/shop';
    const made = await s.h.call(ANA, `/api/v1/workspaces/${ws.slug}/connectors`, 'POST', { name: 'Shop code', slug: 'shop-code', connector: 'git', config: { repositories: ['acme/shop'] }, clientId: 'c-git' });
    expect(made.status).toBeLessThan(300);
    // The hub runs the connector itself, each hour.
    await ctx.db.query("update sources set every_minutes = 60, approval = 'approved' where id = $1", [made.body['id']]);
    const lands = async (sha: string) => {
      const commits = [{ sha, at: '2026-12-01T10:00:00Z', title: 'cache the prices', files: [{ path: 'src/price.ts' }], work: [ITEM.key] }];
      expect((await s.h.t.json(`/api/v1/connector/${made.body['id'] as string}/batches`, { method: 'POST', headers: await s.h.t.connector('c-git'), body: JSON.stringify({ partial: true, entities: [], changes: [{ repository, branch: 'main', head: sha, commits }] }) })).status).toBe(202);
      await createWorker(ctx).drain();
    };
    expect((await s.h.call(ANA, `/api/v1/items/${ITEM.key}/start`, 'POST', { host: 'sandbox', template: CODER })).body).toMatchObject({ started: true });
    const [c] = await ctx.db.query<{ id: string }>('select id from sprout_conversations where item_id = $1', [id]) as [{ id: string }];
    const run = `conversation:${c.id}`;
    const turn = (await s.take(c.id, 'start')).command.turn!;
    expect((await item()).claim).toBeNull();
    const began = s.event(c.id, 1, { kind: 'turn.started', turn, message: 'Start on it.', model: 'claude-test' });
    await s.up(began);
    // Nobody waits for a commit to see that it is held, though the item is in a state before work.
    expect(await item()).toMatchObject({ class: 'not-started', claim: { run } });

    const push = (sha: string) => ({ kind: 'pushed', repository, branch: 'main', commits: [{ sha, message: `fix(shop): cache the prices\n\nWork: ${ITEM.key}`, files: ['src/price.ts'] }] });
    const [one, two] = ['a'.repeat(40), 'b'.repeat(40)];
    // The hub went away before it answered: the host tells the same push again, and the hub keeps it once.
    await s.up(s.event(c.id, 2, push(one)));
    await s.up(s.event(c.id, 2, push(one)));
    expect(await ctx.db.query('select run_id, sha from run_commits')).toEqual([{ run_id: run, sha: one }]);
    // Its repository is read at once, not at the connector's next hour.
    expect(await ctx.db.query("delete from jobs where kind = 'connector-run' returning id")).toHaveLength(1);

    // Nothing beats in a sandbox: the hub renews the claim itself while the turn runs, so a long turn never loses its item.
    await ctx.db.query("update item_rows set claim_until = now() + interval '1 minute' where id = $1", [id]);
    await runsPass(ctx);
    expect(Date.parse((await item()).claim!.until)).toBeGreaterThan(Date.now() + 10 * 60_000);

    // Its claim is gone when the commit lands: the commit claims it for the conversation again, and is its proof.
    expect((await s.h.call({ ...ANA, 'idempotency-key': 'let-go' }, `/api/v1/items/${ITEM.key}/release`, 'POST', { person: 'me' })).status).toBe(200);
    expect((await item()).claim).toBeNull();
    await lands(one);
    expect(await item()).toMatchObject({ claim: { run }, links: expect.arrayContaining([expect.objectContaining({ rel: 'proof', target: expect.stringContaining(one) })]) });

    await s.up(s.event(c.id, 3, push(two)), s.ended(c.id, 4, turn));
    await s.h.when(c.id, (x) => s.h.ended(x).length === 1);
    expect((await until(item, (x) => !x.claim)).claim).toBeNull();
    // At rest it holds nothing, and a commit read then is proof and no claim.
    await lands(two);
    const rests = await item();
    expect([rests.claim, rests.links.filter((l) => l.rel === 'proof').length]).toEqual([null, 2]);
  });

  test("a secret Sprout asks for in the sandbox goes from the person's card to the sealed store, and the host hears only that it was saved", async () => {
    const s = await sandbox();
    const c = await s.chat(ANA);
    const ask = async (n: number, turn: string, call: string) => {
      await s.up(s.event(c.id, n, { kind: 'asked', turn, call, ask: { kind: 'secret', name: 'shop/till', label: 'The till token', reason: 'For the till connector.' } }));
      return (await s.h.when(c.id, (x) => x.some((y) => y.kind === 'ask' && y.ask === call))).find((y) => y.kind === 'ask' && y.ask === call);
    };
    await s.h.say(ANA, c.id, 'Connect the till.');
    const turn = (await s.take(c.id, 'start')).command.turn!;
    await s.up(s.event(c.id, 1, { kind: 'turn.started', turn, message: 'Connect the till.', model: 'claude-test' }));
    expect(await ask(2, turn, 'q1')).toMatchObject({ body: { kind: 'secret', name: 'shop/till', replaces: false } });
    expect((await s.h.call(ANA, `${SPROUT_API}/${c.id}/secret`, 'POST', { ask: 'q1', value: 'till-sealed-41' })).status).toBe(202);
    expect((await s.next(c.id, 'answer')).command).toMatchObject({ call: 'q1', answer: { saved: true } });
    // Asked again under the same name, the card says it replaces the one stored.
    expect(await ask(3, turn, 'q2')).toMatchObject({ body: { kind: 'secret', name: 'shop/till', replaces: true } });
    // The value is in nothing the hub keeps of the conversation or sends its host.
    for (const table of ['sprout_events', 'sprout_host_commands', 'audit', 'sprout_queue']) expect([table, JSON.stringify(await s.h.t.ctx.db.query(`select * from ${table}`))]).not.toEqual([table, expect.stringContaining('till-sealed-41')]);
  });

  test("the runtime reads back Sprout's own text for a sandbox, the person's web, and serves Sprout's tools as the person", async () => {
    const s = await sandbox();
    const [ana, ben] = [await s.chat(ANA), await s.chat(BEN)];
    await s.h.t.ctx.db.query("update users set display_name = 'Ben Okafor' where email = 'ben@example.com'");
    const back = (await (await s.runtime(`/sprout/shared/${ben.id}`)).json()) as { person_name?: string; sprout: boolean; chat?: string; web?: { on: boolean } };
    // What the person writes there, such as a commit, goes out under their own name.
    expect(back.person_name).toBe('Ben Okafor');
    expect(back.sprout).toBe(true);
    expect(back.chat).toContain('You work in a sandbox of your own');
    expect(back.web).toMatchObject({ on: expect.any(Boolean) });
    const tools = async (id: string, as?: Record<string, string>) => {
      const init = { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream', ...as }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list', params: {} }) };
      const r = as ? await s.h.t.app.request(`/api/v1/sprout/shared/${id}/mcp`, { ...init, headers: { ...init.headers, origin: new URL(s.h.t.ctx.config.PUBLIC_URL).origin } }) : await s.runtime(`/sprout/shared/${id}/mcp`, init);
      if (r.status !== 200) return r.status;
      return ((await r.json()) as { result: { tools: { name: string }[] } }).result.tools.map((t) => t.name);
    };
    // Only a Platform admin's conversation holds the secret ask; a person never calls the door themself.
    expect(await tools(ana.id)).toContain('request_secret');
    expect(await tools(ben.id)).not.toContain('request_secret');
    expect(await tools(ben.id, BEN)).toBe(403);
  });

  test('@Sprout in a comment, from a person whose chats run in the sandbox, opens there and goes at once', async () => {
    const s = await sandbox();
    const text = (await s.h.call(ANA, '/api/v1/text/read?address=sprout')).body['text'] as string;
    await s.h.call(ANA, '/api/v1/text/write', 'POST', { writes: [{ address: 'sprout', text: text.replace('shared: true', `shared: true\n  template: ${CODER}`) }] });
    const ws = ((await s.h.call(ANA, '/api/v1/workspaces')).body['workspaces'] as { slug: string }[])[0]!;
    const doc = ((await s.h.call(ANA, `/api/v1/workspaces/${ws.slug}/documents`)).body['documents'] as { slug: string }[])[0]!;
    expect((await s.h.call(ANA, `/api/v1/workspaces/${ws.slug}/documents/${doc.slug}/comments`, 'POST', { text: '@Sprout what is this for?' })).status).toBe(201);
    const [row] = await until(() => s.h.t.ctx.db.query<{ id: string; host: string | null; template: string | null }>('select id, host, template from sprout_conversations'), (r) => r.length > 0);
    expect(row).toMatchObject({ host: 'sandbox', template: CODER });
    expect((await s.next(row!.id, 'start')).command).toMatchObject({ do: 'start', template: CODER });
  });

  test("a chat the hub's own engine began goes on in a sandbox knowing what was said, as does one whose sandbox was lost", async () => {
    const s = await sandbox();
    const c = await s.chat(BEN);
    // What the engine kept of the chat before it came to the sandbox: only the hub's record, no session a host holds.
    await append(s.h.t.ctx.db, c.id, [
      { kind: 'sent', id: 'msg_old', text: 'My dog is called Biscuit.' },
      { kind: 'turn.started', turn: 'trn_old', model: 'claude-test' },
      { kind: 'text', turn: 'trn_old', block: 0, delta: 'Biscuit is a fine name.' },
      { kind: 'turn.ended', turn: 'trn_old', outcome: 'done', model: 'claude-test', tokens: TOKENS, costUsd: 0.01, ms: 5 },
    ]);
    await s.h.say(BEN, c.id, "What is my dog's name?");
    const first = (await s.take(c.id, 'start')).command;
    expect(first.words).toContain('## You\n\nMy dog is called Biscuit.');
    expect(first.words).toContain('## Sprout\n\nBiscuit is a fine name.');
    await s.up(s.event(c.id, 1, { kind: 'turn.started', turn: first.turn, message: first.message, model: 'claude-test' }), s.ended(c.id, 2, first.turn!, { point: 'p1' }), s.event(c.id, 3, { kind: 'session.ended', why: 'exited', error: 'its sandbox stopped' }));
    await s.h.when(c.id, (x) => x.some((y) => y.kind === 'turn.ended' && y.turn === first.turn));
    // The sandbox was lost with the session in it: the next resume is refused, and the new session is told it all again.
    await s.h.say(BEN, c.id, 'And what did I ask you?');
    const resume = await s.next(c.id, 'resume');
    await s.up({ re: `hc_${resume.id}`, ok: false, why: 'no-session', says: 'The host does not hold that session.' });
    // The message went right behind the resume, and the host refuses it in order: it goes again once the new session is open.
    const behind = await s.next(c.id, 'send');
    await s.up({ re: `hc_${behind.id}`, ok: false, why: 'no-conversation', says: 'That conversation is not open on this host.' });
    const again = (await s.take(c.id, 'start', 'ses_2')).command;
    expect(again.words).toContain('My dog is called Biscuit.');
    expect(again.words).toContain("## You\n\nWhat is my dog's name?");
    expect((await s.events(c.id)).flatMap((x) => (x.kind === 'sent' && x.fresh ? [x] : []))).toEqual([]);
  });

  test('a sandbox that does not open fails the message sent behind its start, never leaving it waiting', async () => {
    const s = await sandbox();
    const c = await s.chat(BEN);
    await s.h.say(BEN, c.id, 'Count the till.');
    const start = await s.next(c.id, 'start');
    const behind = await s.next(c.id, 'send');
    await s.up({ re: `hc_${start.id}`, ok: false, why: 'failed', says: 'Its sandbox did not open: no room.' });
    await s.up({ re: `hc_${behind.id}`, ok: false, why: 'no-conversation', says: 'That conversation is not open on this host.' });
    const shown = await s.h.when(c.id, (x) => x.some((y) => y.kind === 'turn.ended' && y.turn === behind.command.turn));
    expect(shown.filter((y) => y.kind === 'turn.ended').map((y) => (y as { outcome: string }).outcome)).toEqual(['failed']);
    expect((await s.waiting(c.id)).map((r) => r.command.do)).toEqual([]);
  });
  test("a command whose save ends after a later one's still goes down the line, never passed over", async () => {
    const s = await sandbox();
    const c = await s.chat(BEN);
    const db = s.h.t.ctx.db;
    const put = async (id?: number): Promise<number> =>
      Number((await db.query<{ id: string }>(`insert into sprout_host_commands (${id === undefined ? '' : 'id, '}org_id, user_id, machine, conversation_id, command) ${id === undefined ? '' : 'overriding system value '}select ${id === undefined ? '' : `${id}, `}org_id, user_id, $2, id, '{"do":"stream"}' from sprout_conversations where id = $1 returning id`, [c.id, SHARED_HOST]))[0]!.id);
    // A save takes its id when it writes the row, and shows the row only when it ends: a later save can end first.
    const first = Number((await db.query<{ id: string }>("select nextval(pg_get_serial_sequence('sprout_host_commands', 'id')) as id"))[0]!.id);
    const later = await put();
    const sent = new Set<number>();
    const line = sharedLine(s.h.orgId);
    expect((await commandsUnsent(db, line, sent)).map((r) => r.row)).toEqual([later]);
    await put(first);
    expect((await commandsUnsent(db, line, sent)).map((r) => r.row)).toEqual([first]);
  });
});
