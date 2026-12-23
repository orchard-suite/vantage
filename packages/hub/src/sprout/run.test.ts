import { describe, expect, test } from 'bun:test';
import type { PermissionResult } from '@anthropic-ai/claude-agent-sdk';
import { keepAct } from './acts.ts';
import { keepAttachment } from './attachments.ts';
import { ended, kinds, rig, type Rig } from './run-rig.ts';
import { serializeQuote } from './quotes.ts';
import { enqueue, ownConversation } from './store.ts';
import { rewindTo } from './rewind.ts';
import { answer, blockStart, done, failed, suggestion, messageStart, TEST_SESSION, textDelta, thinkingDelta, toolCall, toolResult, until } from './testing.ts';

describe('a conversation running a turn', () => {
  test("writes what the person sent, Claude Code's thinking, text, and tool calls in order, and the turn's cost", async () => {
    const r = await rig([
      async ({ say }) => {
        say(messageStart());
        say(blockStart(0, 'thinking'));
        say(thinkingDelta(0, 'Look'));
        say(thinkingDelta(0, 'ing'));
        say(blockStart(1, 'text'));
        say(textDelta(1, 'Hel'));
        say(textDelta(1, 'lo'));
        say(toolCall('c1', 'mcp__vantage__vantage_find', { q: 'orders' }));
        say(toolResult('c1', 'found'));
        say(messageStart());
        say(blockStart(0, 'text'));
        say(textDelta(0, 'Done'));
        say(done(0.01, 100, 20));
      },
    ]);
    await enqueue(r.ctx.db, r.row.id, 'Find the orders', { page: { href: '/w/shop', title: 'Shop' } });
    await r.run.pump();
    await r.until(ended(1));
    const es = await r.events();
    const turn = es.find((e) => e['kind'] === 'turn.started')!['turn'];
    expect(es.slice(1)).toEqual([
      { kind: 'sent', id: es[0]!['id'], text: 'Find the orders', page: { href: '/w/shop', title: 'Shop' } },
      { kind: 'titled', title: 'Find the orders' },
      { kind: 'turn.started', turn, model: '' },
      { kind: 'state', state: 'working' },
      { kind: 'thinking', turn, block: 0, delta: 'Looking' },
      { kind: 'text', turn, block: 1, delta: 'Hello' },
      { kind: 'tool.started', turn, call: 'c1', name: 'mcp__vantage__vantage_find', input: { q: 'orders' } },
      { kind: 'tool.ended', call: 'c1', output: 'found', error: false },
      { kind: 'text', turn, block: 2, delta: 'Done' },
      { kind: 'turn.ended', turn, outcome: 'done', model: 'claude-test', tokens: { input: 100, output: 20, cacheRead: 0, cacheWrite: 0 }, costUsd: 0.01, ms: expect.any(Number), point: '00000000-0000-4000-8000-000000000000' },
      { kind: 'state', state: 'done' },
    ]);
    // Claude Code reads the page the person was on with their words.
    expect(r.claude.received[0]).toContain('Find the orders');
    expect(r.claude.received[0]).toContain('/w/shop');
    expect((await ownConversation(r.ctx.db, r.owner, r.row.id)).session_id).toBe(TEST_SESSION);
    const used = await r.ctx.db.query<{ cost_usd: string | number; input_tokens: number; outcome: string }>('select cost_usd, input_tokens, outcome from sprout_turns where conversation_id = $1', [r.row.id]);
    expect(used.map((u) => ({ ...u, cost_usd: Number(u.cost_usd) }))).toEqual([{ cost_usd: 0.01, input_tokens: 100, outcome: 'done' }]);
    await r.run.close();
    await r.ctx.db.close();
  });

  test('the files sent with a message reach Claude Code before its words, and the message with no words is named for them', async () => {
    const r = await rig([async ({ say }) => say(done(0.01))]);
    const png = await keepAttachment(r.ctx.blob, r.row.id, 'shop.png', 'image/png', new Uint8Array([0x89, 0x50, 0x4e, 0x47]));
    await enqueue(r.ctx.db, r.row.id, '', { attachments: [png] });
    await r.run.pump();
    const es = await r.until(ended(1));
    expect(es.find((e) => e.kind === 'sent')).toMatchObject({ text: '', attachments: [png] });
    expect(es.find((e) => e.kind === 'titled')).toMatchObject({ title: 'shop.png' });
    const content = r.claude.messages[0]!.message.content;
    expect(Array.isArray(content) ? content.map((b) => b.type) : content).toEqual(['image', 'text']);
    await r.run.close();
    await r.ctx.db.close();
  });

  test('an email handed in from outside reaches Claude Code as the line that reads it, and the conversation is named for its subject', async () => {
    const r = await rig([async ({ say }) => say(done(0.01))]);
    const points = { mail: '<CAB1x@mail.example.com>', subject: 'Checkout errors', from: 'A user' };
    await enqueue(r.ctx.db, r.row.id, '', { points });
    await r.run.pump();
    const es = await r.until(ended(1));
    expect(es.find((e) => e.kind === 'sent')).toMatchObject({ text: '', points });
    expect(es.find((e) => e.kind === 'titled')).toMatchObject({ title: 'Checkout errors' });
    expect(JSON.stringify(r.claude.messages[0]!.message.content)).toContain("internetMessageId eq '<CAB1x@mail.example.com>'");
    await r.run.close();
    await r.ctx.db.close();
  });

  test("a quote of an answer reaches Claude Code as reference material bound to its comment, and the conversation is named by its words", async () => {
    const r = await rig([async ({ say }) => say(done(0.01))]);
    const quote = serializeQuote({ version: 1, conversationId: r.row.id, messageId: 'turn-1', text: 'Ship it on Friday.', start: 0, end: 18, prefix: '', suffix: '', comment: 'Why Friday?' });
    await enqueue(r.ctx.db, r.row.id, `About ${quote}`);
    await r.run.pump();
    const es = await r.until(ended(1));
    expect(es.find((e) => e.kind === 'sent')).toMatchObject({ text: `About ${quote}` });
    expect(es.find((e) => e.kind === 'titled')).toMatchObject({ title: 'About Ship it on Friday. Comment: Why Friday?' });
    expect(r.claude.received[0]).toContain('About [assistant-quote-1]');
    expect(r.claude.received[0]).toContain('"comment": "Why Friday?"');
    expect(r.claude.received[0]).not.toContain('sprout-quote://');
    await r.run.close();
    await r.ctx.db.close();
  });

  test('a message sent while a turn runs waits, then runs in the same session; each turn costs only its own share', async () => {
    const r = await rig([async ({ say }) => say(done(0.01)), async ({ say }) => say(done(0.035))]);
    await enqueue(r.ctx.db, r.row.id, 'one', undefined);
    await enqueue(r.ctx.db, r.row.id, 'two', undefined);
    await r.run.pump();
    const es = await r.until(ended(2));
    expect(es.filter((e) => e.kind === 'turn.ended').map((e) => (e.kind === 'turn.ended' ? e.costUsd : 0))).toEqual([0.01, 0.025]);
    expect(r.claude.starts.length).toBe(1);
    expect(r.claude.received.length).toBe(2);
    // Only the first message names the conversation.
    expect(es.filter((e) => e.kind === 'titled').length).toBe(1);
    await r.run.close();
    await r.ctx.db.close();
  });

  test("Claude Code's guess at the next message is kept after a turn that ended well, and not after one that failed", async () => {
    const r = await rig([async ({ say }) => (say(done(0.01)), say(suggestion('  Now draw the till  '))), async ({ say }) => (say(failed(0.02, ['No.'])), say(suggestion('Try again')))]);
    await enqueue(r.ctx.db, r.row.id, 'one', undefined);
    await r.run.pump();
    await r.until((es) => es.some((e) => e.kind === 'suggestion'));
    await enqueue(r.ctx.db, r.row.id, 'two', undefined);
    await r.run.pump();
    const es = await r.until(ended(2));
    const turns = es.flatMap((e) => (e.kind === 'turn.started' ? [e.turn] : []));
    expect(es.filter((e) => e.kind === 'suggestion')).toMatchObject([{ turn: turns[0], text: 'Now draw the till' }]);
    await r.run.close();
    await r.ctx.db.close();
  });

  test('a message after going back resumes the session at the point it went back to; going back before the first starts a new session', async () => {
    const said = async ({ say }: { readonly say: (m: ReturnType<typeof done>) => void }) => (say(answer('msg_1', 10, 5)), say(done(0.01)));
    const r = await rig([said, said, said, said]);
    const point = '00000000-0000-4000-8000-000000000000';
    for (const text of ['one', 'two']) {
      await enqueue(r.ctx.db, r.row.id, text, undefined);
      await r.run.pump();
    }
    let es = await r.until(ended(2));
    const sent = es.flatMap((e) => (e.kind === 'sent' ? [e.id] : []));
    await rewindTo(r.ctx.db, r.row.id, sent[1]!);
    await enqueue(r.ctx.db, r.row.id, 'three', undefined);
    await r.run.pump();
    es = await r.until(ended(3));
    expect(r.claude.starts.map((s) => [s.resume, s.from])).toEqual([
      [undefined, undefined],
      [TEST_SESSION, { point, fork: false }],
    ]);
    await rewindTo(r.ctx.db, r.row.id, sent[0]!);
    await enqueue(r.ctx.db, r.row.id, 'four', undefined);
    await r.run.pump();
    await r.until(ended(4));
    expect(r.claude.starts.map((s) => s.resume)).toEqual([undefined, TEST_SESSION, undefined]);
    await r.run.close();
    await r.ctx.db.close();
  });

  test('a message sent after the session was cleared begins a new session, which forgets the old transcript and counts its cost from nothing', async () => {
    const r = await rig([async ({ say }) => say(done(0.01)), async ({ say }) => say(done(0.02))]);
    await enqueue(r.ctx.db, r.row.id, 'one', undefined);
    await r.run.pump();
    await r.until(ended(1));
    await r.ctx.db.query("insert into sprout_transcripts (session_id, subpath, project_key, uuid, entry) values ($1, '', 'p', 'u1', '{}')", [TEST_SESSION]);
    await enqueue(r.ctx.db, r.row.id, 'two', { fresh: true });
    await r.run.pump();
    const es = await r.until(ended(2));
    expect(es.filter((e) => e.kind === 'queued' || e.kind === 'sent').map((e) => ('fresh' in e ? `${e.kind} fresh` : e.kind))).toEqual(['queued', 'sent', 'queued fresh', 'sent fresh']);
    expect(r.claude.starts.map((s) => s.resume)).toEqual([undefined, undefined]);
    expect(r.claude.closes).toBe(1);
    expect(es.filter((e) => e.kind === 'turn.ended').map((e) => (e.kind === 'turn.ended' ? e.costUsd : 0))).toEqual([0.01, 0.02]);
    expect(await r.ctx.db.query('select 1 from sprout_transcripts where session_id = $1', [TEST_SESSION])).toEqual([]);
    expect((await ownConversation(r.ctx.db, r.owner, r.row.id)).session_id).toBe(TEST_SESSION);
    await r.run.close();
    await r.ctx.db.close();
  });

  test('a question waits for the person; their answer goes back to Claude Code, and the conversation shows it waiting meanwhile', async () => {
    let got: PermissionResult | null | undefined;
    const questions = [{ question: 'Which shop?', header: 'Shop', options: [{ label: 'North', description: 'the north one' }], multiSelect: false }];
    const r = await rig([
      async ({ say, ask }) => {
        say(toolCall('a1', 'AskUserQuestion', { questions }));
        got = await ask('AskUserQuestion', 'a1', { questions });
        say(toolResult('a1', 'answered'));
        say(done(0.01));
      },
    ]);
    await enqueue(r.ctx.db, r.row.id, 'Help', undefined);
    await r.run.pump();
    await r.until((es) => es.some((e) => e.kind === 'ask'));
    expect((await ownConversation(r.ctx.db, r.owner, r.row.id)).state).toBe('waiting');
    expect(r.run.answer('nope', { answers: {} })).toBe(false);
    expect(r.run.answer('a1', { answers: { 'Which shop?': 'North' }, note: 'the big one' })).toBe(true);
    await r.until(ended(1));
    expect(got).toEqual({ behavior: 'allow', updatedInput: { questions, answers: { 'Which shop?': 'North' }, response: 'the big one' } });
    const es = await r.events();
    const at = kinds(es).indexOf('ask');
    expect(kinds(es).slice(at, at + 4)).toEqual(['ask', 'state', 'ask.answered', 'state']);
    expect(es[at]).toMatchObject({ kind: 'ask', ask: 'a1', body: { kind: 'question', questions } });
    // The ask is not drawn as a tool call too.
    expect(kinds(es)).not.toContain('tool.started');
    await r.run.close();
    await r.ctx.db.close();
  });

  test('a chat left in plan mode answers its next message as an ordinary chat, and its old event changes nothing', async () => {
    const r = await rig([async ({ say }) => (say(blockStart(0, 'text')), say(textDelta(0, 'Twelve in the north bin.')), say(done(0.01)))], { planned: true });
    await enqueue(r.ctx.db, r.row.id, 'Count the stock', undefined);
    await r.run.pump();
    const es = await r.until(ended(1));
    expect(es.filter((e) => e.kind === 'text').map((e) => e['delta'])).toEqual(['Twelve in the north bin.']);
    expect(es.find((e) => e.kind === 'turn.ended')).toMatchObject({ outcome: 'done' });
    expect(kinds(es)).not.toContain('ask');
    await r.run.close();
    await r.ctx.db.close();
  });

  test('a plan Sprout proposes by itself waits for a yes: a no with a note goes back as the change asked for', async () => {
    const answers: (PermissionResult | null)[] = [];
    const r = await rig(
      [
        async ({ say, ask }) => {
          answers.push(await ask('ExitPlanMode', 'p1', { plan: '1. Draw it' }));
          answers.push(await ask('ExitPlanMode', 'p2', { plan: '1. Draw it bigger' }));
          say(done(0.01));
        },
      ],
    );
    await enqueue(r.ctx.db, r.row.id, 'Plan a diagram', undefined);
    await r.run.pump();
    await r.until((es) => es.some((e) => e.kind === 'ask' && e.ask === 'p1'));
    r.run.answer('p1', { allow: false, note: 'make it bigger' });
    await r.until((es) => es.some((e) => e.kind === 'ask' && e.ask === 'p2'));
    r.run.answer('p2', { allow: true });
    await r.until(ended(1));
    expect(answers).toEqual([
      { behavior: 'deny', message: 'The person wants the plan changed: make it bigger' },
      { behavior: 'allow', updatedInput: { plan: '1. Draw it bigger' } },
    ]);
    await r.run.close();
    await r.ctx.db.close();
  });

  test('a stop interrupts Claude Code and the turn reads as stopped, not failed; an open ask is let go', async () => {
    let asked: PermissionResult | null | undefined;
    const r = await rig([
      async ({ say, ask, stopped }) => {
        say(blockStart(0, 'text'));
        say(textDelta(0, 'Working'));
        asked = await ask('AskUserQuestion', 'a1', { questions: [] });
        await stopped;
        say(failed(0.002, ['interrupted']));
      },
    ]);
    await enqueue(r.ctx.db, r.row.id, 'Go', undefined);
    await r.run.pump();
    await r.until((es) => es.some((e) => e.kind === 'ask'));
    await r.run.stop();
    const es = await r.until(ended(1));
    expect(es.find((e) => e.kind === 'turn.ended')).toMatchObject({ outcome: 'stopped', costUsd: 0.002 });
    expect(asked).toEqual({ behavior: 'deny', message: 'The person did not answer.' });
    expect((await ownConversation(r.ctx.db, r.owner, r.row.id)).state).toBe('done');
    await r.run.close();
    await r.ctx.db.close();
  });

  test('a stop for a message sent now spares the turn that works on that message, and stops any other', async () => {
    const r = await rig([
      async ({ say, stopped }) => {
        say(blockStart(0, 'text'));
        await stopped;
        say(failed(0.002, ['interrupted']));
      },
    ]);
    const id = await enqueue(r.ctx.db, r.row.id, 'Go', undefined);
    await r.run.pump();
    await r.run.stop(id);
    await Bun.sleep(30);
    expect((await r.until((es) => es.some((e) => e.kind === 'turn.started'))).some((e) => e.kind === 'turn.ended')).toBe(false);
    await r.run.stop('msg_another');
    expect((await r.until(ended(1))).find((e) => e.kind === 'turn.ended')).toMatchObject({ outcome: 'stopped' });
    await r.run.close();
    await r.ctx.db.close();
  });

  test('a forced stop lets go of a Claude Code that ignores Stop: the turn reads as stopped, and the next message opens a new session', async () => {
    const r = await rig([
      async ({ say, stopped }) => {
        say(blockStart(0, 'text'));
        await stopped;
        await new Promise(() => undefined);
      },
      async ({ say }) => say(done(0.01)),
    ]);
    await enqueue(r.ctx.db, r.row.id, 'Go', undefined);
    await r.run.pump();
    await r.run.stop();
    await Bun.sleep(30);
    expect((await r.until((es) => es.some((e) => e.kind === 'turn.started'))).some((e) => e.kind === 'turn.ended')).toBe(false);
    await r.run.forceStop();
    expect((await r.until(ended(1))).find((e) => e.kind === 'turn.ended')).toMatchObject({ outcome: 'stopped' });
    expect(r.claude.closes).toBe(1);
    await enqueue(r.ctx.db, r.row.id, 'Again', undefined);
    await r.run.pump();
    expect((await r.until(ended(2))).filter((e) => e.kind === 'turn.ended').map((e) => (e as { outcome: string }).outcome)).toEqual(['stopped', 'done']);
    expect(r.claude.starts).toHaveLength(2);
    await r.run.close();
    await r.ctx.db.close();
  });

  test('a stop before the message reaches Claude Code ends the turn as stopped, and Claude Code never reads it', async () => {
    let release = (): void => undefined;
    const r = await rig([async ({ say }) => say(done(0.01))], { hold: new Promise((resolve) => (release = resolve)) });
    await enqueue(r.ctx.db, r.row.id, 'Go', undefined);
    const pumped = r.run.pump();
    await r.until((es) => es.some((e) => e.kind === 'turn.started'));
    await r.run.stop();
    release();
    await pumped;
    const es = await r.until(ended(1));
    expect(es.find((e) => e.kind === 'turn.ended')).toMatchObject({ outcome: 'stopped' });
    expect(r.claude.received).toEqual([]);
    await r.run.close();
    await r.ctx.db.close();
  });

  test('a turn Claude Code cannot start fails with the reason, and the door it opened is closed', async () => {
    const r = await rig([]);
    r.claude.failStart = 'no credential';
    await enqueue(r.ctx.db, r.row.id, 'Go', undefined);
    await r.run.pump();
    const es = await r.until(ended(1));
    expect(es.find((e) => e.kind === 'turn.ended')).toMatchObject({ outcome: 'failed', error: 'no credential' });
    expect((await ownConversation(r.ctx.db, r.owner, r.row.id)).state).toBe('failed');
    expect(r.doors).toEqual({ opened: 1, closed: 1 });
    await r.run.close();
    await r.ctx.db.close();
  });

  test('a person over their limit is told why, and Claude Code never starts', async () => {
    const r = await rig([], { refuse: 'You have used your tokens for today.' });
    await enqueue(r.ctx.db, r.row.id, 'Go', undefined);
    await r.run.pump();
    const es = await r.until(ended(1));
    expect(es.find((e) => e.kind === 'turn.ended')).toMatchObject({ outcome: 'failed', error: 'You have used your tokens for today.' });
    expect(r.claude.starts.length).toBe(0);
    await r.run.close();
    await r.ctx.db.close();
  });

  test('a model or a level the person picks reaches the running session', async () => {
    const r = await rig([async ({ say }) => say(done(0.01))]);
    await enqueue(r.ctx.db, r.row.id, 'Go', undefined);
    await r.run.pump();
    await r.until(ended(1));
    // A conversation that picked no level starts at the model's own.
    expect(r.claude.starts[0]?.effort).toBeUndefined();
    await r.run.apply({ model: 'claude-other' });
    await r.run.apply({ effort: 'high' });
    await r.run.apply({ effort: null });
    expect(r.claude.models).toEqual(['claude-other']);
    expect(r.claude.efforts).toEqual(['high', null]);
    await r.run.close();
    await r.ctx.db.close();
  });

  test("a call kept for the person's Send shows as a card where the turn stands, leaves the conversation waiting, and Sprout hears how it ended with their next message", async () => {
    const box: { r?: Rig } = {};
    const body = { title: 'Publish the shop map', to: [], lines: ['It goes to the wiki, for people in the organization.'] };
    let act = '';
    const r = (box.r = await rig([
      async ({ say }) => {
        const me = box.r!;
        say(toolCall('c1', 'mcp__vantage__vantage_publish', { workspace: 'shop', publication: 'map' }));
        // The door keeps the call and tells the run, as the hub's own tools do.
        const kept = await keepAct(me.ctx.db, { conversationId: me.row.id, ...me.owner }, { via: 'hub', tool: 'vantage_publish', args: { workspace: 'shop', publication: 'map' }, body });
        act = kept === 'full' ? '' : kept.id;
        await me.told.held!({ act, tool: 'vantage_publish', body });
        say(toolResult('c1', 'It waits.'));
        say(done(0.01));
      },
      async ({ say }) => say(done(0.02)),
    ]));
    await enqueue(r.ctx.db, r.row.id, 'Publish the map', undefined);
    await r.run.pump();
    await r.until(ended(1));
    const es = await r.events();
    const turn = es.find((e) => e['kind'] === 'turn.started')!['turn'];
    expect(es.slice(4)).toEqual([
      { kind: 'state', state: 'working' },
      { kind: 'tool.started', turn, call: 'c1', name: 'mcp__vantage__vantage_publish', input: { workspace: 'shop', publication: 'map' } },
      { kind: 'act.held', turn, act, tool: 'vantage_publish', body },
      { kind: 'tool.ended', call: 'c1', output: 'It waits.', error: false },
      expect.objectContaining({ kind: 'turn.ended', outcome: 'done' }),
      { kind: 'state', state: 'waiting' },
    ]);
    expect((await ownConversation(r.ctx.db, r.owner, r.row.id)).state).toBe('waiting');

    // The person cancels it, then writes again: Sprout reads what became of it before their words, once.
    await r.ctx.db.query("update sprout_acts set state = 'cancelled' where id = $1", [act]);
    await enqueue(r.ctx.db, r.row.id, 'What now?', { page: { href: '/w/shop', title: 'Shop' } });
    await r.run.pump();
    await r.until(ended(2));
    expect(r.claude.received[1]).toBe('[On the page "Shop" (/w/shop)]\n\n[Since your last turn, of the acts that waited for the person\'s Send:\n- "Publish the shop map": the person cancelled it. It did not go. Do not make it again unless they ask.]\n\nWhat now?');
    expect((await r.events()).at(-1)).toEqual({ kind: 'state', state: 'done' });
    await r.run.close();
    await r.ctx.db.close();
  });

  test('a turn past its step limit has its tools refused, sums up, and ends done with the limit named', async () => {
    const asked: (PermissionResult | null)[] = [];
    const r: Rig = await rig(
      [
        async ({ say, ask }) => {
          for (const call of ['c1', 'c2', 'c3']) {
            say(toolCall(call, 'mcp__vantage__vantage_find', { q: call }));
            await r.until((es) => es.some((e) => e.kind === 'tool.started' && e.call === call));
            asked.push(await ask('mcp__vantage__vantage_find', call, { q: call }));
          }
          say(blockStart(0, 'text'));
          say(textDelta(0, 'I read two things.'));
          say(done(0.01));
        },
      ],
      { budget: { steps: 2, usd: 2, from: 'cost' } },
    );
    await enqueue(r.ctx.db, r.row.id, 'Go', undefined);
    await r.run.pump();
    const es = await r.until(ended(1));
    expect(asked.map((a) => a?.behavior)).toEqual(['allow', 'allow', 'deny']);
    expect(asked[2]).toMatchObject({ message: expect.stringContaining('This turn reached its limit of 2 steps. Call no more tools in this turn.') });
    expect(es.find((e) => e.kind === 'turn.ended')).toMatchObject({ outcome: 'done', limit: 'steps' });
    expect(es.find((e) => e.kind === 'turn.ended')).not.toHaveProperty('error');
    expect((await r.ctx.db.query<{ limit_hit: string | null }>('select limit_hit from sprout_turns where conversation_id = $1', [r.row.id]))).toEqual([{ limit_hit: 'steps' }]);
    await r.run.close();
    await r.ctx.db.close();
  });

  test("a turn that costs its limit, by the tokens its answers report, has its tools refused; a subagent's answers cost too", async () => {
    const asked: (PermissionResult | null)[] = [];
    const call = (id: string) => ({ id, name: 'mcp__vantage__vantage_find', input: {} });
    const r: Rig = await rig(
      [
        async ({ say, ask }) => {
          // A model with no price counts at the dearest: $10 for a million tokens in.
          say(answer('m1', 40_000, 0, call('c1')));
          await r.until((es) => es.some((e) => e.kind === 'tool.started' && e.call === 'c1'));
          asked.push(await ask('mcp__vantage__vantage_find', 'c1', {}));
          say(answer('s1', 30_000, 0, undefined, 'c1'));
          say(answer('m2', 35_000, 0, call('c2')));
          await r.until((es) => es.some((e) => e.kind === 'tool.started' && e.call === 'c2'));
          asked.push(await ask('mcp__vantage__vantage_find', 'c2', {}));
          say(done(0.9));
        },
      ],
      { budget: { steps: 40, usd: 1, from: 'cost' } },
    );
    await enqueue(r.ctx.db, r.row.id, 'Go', undefined);
    await r.run.pump();
    const es = await r.until(ended(1));
    expect(asked.map((a) => a?.behavior)).toEqual(['allow', 'deny']);
    expect(asked[1]).toMatchObject({ message: expect.stringContaining('This turn reached its cost limit of $1.00.') });
    expect(es.find((e) => e.kind === 'turn.ended')).toMatchObject({ outcome: 'done', limit: 'cost', costUsd: 0.9 });
    await r.run.close();
    await r.ctx.db.close();
  });

  test('a turn that keeps going past its limit is stopped by the hub, and its end says why', async () => {
    const r = await rig(
      [
        async ({ say, stopped }) => {
          // Tools that need no leave never ask, so nothing refuses them.
          for (let i = 1; i <= 6; i++) say(toolCall(`c${i}`, 'Read', {}));
          await stopped;
          say(failed(0.02, ['interrupted']));
        },
      ],
      { budget: { steps: 1, usd: 2, from: 'cost' } },
    );
    await enqueue(r.ctx.db, r.row.id, 'Go', undefined);
    await r.run.pump();
    const es = await r.until(ended(1));
    expect(es.find((e) => e.kind === 'turn.ended')).toMatchObject({
      outcome: 'stopped',
      limit: 'steps',
      error: 'This turn reached its limit of 1 step. Sprout was stopped before it summed up. It made 6 tool calls. Send a message to go on.',
    });
    expect((await ownConversation(r.ctx.db, r.owner, r.row.id)).state).toBe('done');
    await r.run.close();
    await r.ctx.db.close();
  });

  test('a turn that reaches a limit with its last answer, and is refused nothing, is not marked', async () => {
    const r = await rig([async ({ say }) => {
      say(answer('m1', 110_000, 0));
      say(done(1.1));
    }], { budget: { steps: 40, usd: 1, from: 'cost' } });
    await enqueue(r.ctx.db, r.row.id, 'Go', undefined);
    await r.run.pump();
    const es = await r.until(ended(1));
    expect(es.find((e) => e.kind === 'turn.ended')).not.toHaveProperty('limit');
    await r.run.close();
    await r.ctx.db.close();
  });

});
