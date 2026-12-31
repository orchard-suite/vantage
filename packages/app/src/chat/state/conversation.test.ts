import { describe, expect, test } from 'bun:test';
import type { EventBody } from '../../../../hub/src/sprout/contract.ts';
import { conversationOf as run, events } from '../testing/stream.ts';
import { canResume, cutAsk, emptyConversation, fold, lastFailure, offeredSuggestion, openTurn, readableError } from './conversation.ts';

const TOKENS = { input: 10, output: 20, cacheRead: 0, cacheWrite: 0 };

describe('a conversation folded from its events', () => {
  test('another model or level is marked over the message it first answers, and the same model by its short name is not', () => {
    const turn = (n: number, model: string): readonly EventBody[] => [
      { kind: 'sent', id: `m${n}`, text: `Ask ${n}` },
      { kind: 'turn.started', turn: `t${n}`, model },
      { kind: 'text', turn: `t${n}`, block: 0, delta: 'Done.' },
      { kind: 'turn.ended', turn: `t${n}`, outcome: 'done', model, tokens: TOKENS, costUsd: 0, ms: 1 },
    ];
    const c = run([
      ...turn(1, 'claude-sonnet-5-6'),
      ...turn(2, 'sonnet'),
      { kind: 'model', model: 'opus' },
      ...turn(3, 'claude-opus-5-6'),
      // A turn whose host named no model says nothing, and is not compared with.
      ...turn(4, ''),
      ...turn(5, 'claude-opus-5-6'),
      { kind: 'effort', effort: 'high' },
      ...turn(6, 'claude-opus-5-6'),
    ]);
    expect(c.entries.flatMap((e) => (e.kind === 'switched' ? [e.line] : e.kind === 'message' ? [e.id] : []))).toEqual(['m1', 'm2', 'Sonnet → Opus 5.6', 'm3', 'm4', 'm5', 'Default thinking → High thinking', 'm6']);
  });

  test('a message, an answer in parts, a tool call, and a message steered into the turn read in the order they happened', () => {
    const c = run([
      { kind: 'sent', id: 'm1', text: 'Draw the shop', page: { href: '/w/shop', title: 'Shop' } },
      { kind: 'state', state: 'working' },
      { kind: 'turn.started', turn: 't1', model: 'harbor-large' },
      { kind: 'thinking', turn: 't1', block: 0, delta: 'The shop has ' },
      { kind: 'thinking', turn: 't1', block: 0, delta: 'three parts.' },
      { kind: 'text', turn: 't1', block: 1, delta: 'I will ' },
      { kind: 'tool.started', turn: 't1', call: 'c1', name: 'vantage_read', input: { addresses: ['shop'] } },
      { kind: 'text', turn: 't1', block: 1, delta: 'draw it.' },
      { kind: 'tool.ended', call: 'c1', output: 'ok', error: false },
      { kind: 'text', turn: 't1', block: 2, delta: 'Done.' },
      // Steered in mid turn: what the agent writes after it reads below it, even in the same block.
      { kind: 'sent', id: 'm2', text: 'Make it blue' },
      { kind: 'text', turn: 't1', block: 2, delta: 'Blue ' },
      { kind: 'text', turn: 't1', block: 2, delta: 'now.' },
    ]);
    expect(c.entries.map((e) => [e.kind, e.id])).toEqual([
      ['message', 'm1'],
      ['thinking', 't1:0'],
      ['text', 't1:1'],
      ['tool', 'c1'],
      ['text', 't1:2'],
      ['message', 'm2'],
      ['text', 't1:2:12'],
    ]);
    expect(c.entries[6]).toMatchObject({ text: 'Blue now.' });
    expect(c.entries[0]).toMatchObject({ text: 'Draw the shop', page: { href: '/w/shop', title: 'Shop' }, seq: 1 });
    expect(c.entries[1]).toMatchObject({ text: 'The shop has three parts.' });
    expect(c.entries[2]).toMatchObject({ text: 'I will draw it.', seq: 6 });
    expect(c.entries[3]).toMatchObject({ name: 'vantage_read', ended: { output: 'ok', error: false } });
    expect(c.state).toBe('working');
    expect(openTurn(c)?.id).toBe('t1');
    expect(c.seq).toBe(13);
  });

  test("a slow call's card and steps reach its row whether the gate tells them before or after the engine starts the call", () => {
    const card = { tool: 'ask-beacon', label: 'Ask Beacon', shows: 'select 1', as: 'sql' as const, limit: 120000, cap: 300000 };
    const c = run([
      { kind: 'turn.started', turn: 't1', model: 'harbor-large' },
      { kind: 'tool.progress', call: 'c1', card },
      { kind: 'tool.progress', call: 'c1', step: { message: 'Guard: allowed', tone: 'ok' } },
      { kind: 'tool.started', turn: 't1', call: 'c1', name: 'mcp__ask-beacon__call', input: {} },
      { kind: 'tool.progress', call: 'c1', step: { message: 'Page 1', rows: 2 } },
    ]);
    const tool = c.entries.find((e) => e.kind === 'tool');
    expect(tool?.kind === 'tool' && tool.live?.card?.label).toBe('Ask Beacon');
    expect(tool?.kind === 'tool' && tool.live?.steps.map((s) => s.message)).toEqual(['Guard: allowed', 'Page 1']);
    expect(c.early).toEqual({});
    // A call that waited in line is timed from when the gate began it, never from when the agent asked.
    const queued = run([{ kind: 'tool.started', turn: 't1', call: 'c2', name: 'mcp__ask-beacon__call', input: {} }, { kind: 'tool.progress', call: 'c2', card }, { kind: 'tool.progress', call: 'c2', step: { message: 'Sent' } }], c);
    const late = queued.entries.find((e) => e.kind === 'tool' && e.id === 'c2');
    expect(late?.kind === 'tool' && late.live?.began).toBe(late?.kind === 'tool' && new Date(Date.parse(late.at) + 1000).toISOString());
  });

  test('a turn that ends carries what it cost, and a failed one says why until the next turn', () => {
    const failed = run([
      { kind: 'turn.started', turn: 't1', model: 'harbor-large' },
      { kind: 'turn.ended', turn: 't1', outcome: 'failed', model: 'harbor-large', tokens: TOKENS, costUsd: 0.02, ms: 900, error: 'the model is out' },
      { kind: 'state', state: 'failed' },
    ]);
    expect(openTurn(failed)).toBeUndefined();
    expect(failed.turns[0]?.ended).toMatchObject({ outcome: 'failed', costUsd: 0.02, ms: 900 });
    expect(lastFailure(failed)).toBe('the model is out');
    const again = run([{ kind: 'turn.started', turn: 't2', model: 'harbor-large' }], failed);
    expect(lastFailure(again)).toBeUndefined();
  });

  test('a turn a limit cut short waits through what comes after it, names its message, and ends its wait when its person goes on with it, puts it away, begins again, or goes back before it', () => {
    const ended = (turn: string, more: object = {}): EventBody => ({ kind: 'turn.ended', turn, outcome: 'done', model: 'harbor-large', tokens: TOKENS, costUsd: 2.1, ms: 900, ...more });
    const cut = run([{ kind: 'sent', id: 'm1', text: 'Count the till' }, { kind: 'turn.started', turn: 't1', model: 'harbor-large' }, ended('t1', { outcome: 'stopped', limit: 'cost', resumable: true }), { kind: 'state', state: 'done' }]);
    expect(cut.cut).toMatchObject({ turn: 't1', limit: 'cost' });
    expect([cutAsk(cut), canResume(cut), lastFailure(cut)]).toEqual([undefined, true, undefined]);
    // Something else said, and answered, leaves it waiting, named by its message; the box's own Resume is for the last turn alone.
    const after = run([{ kind: 'sent', id: 'm2', text: 'What is due today?' }, { kind: 'turn.started', turn: 't2', model: 'harbor-large' }, ended('t2'), { kind: 'state', state: 'done' }], cut);
    expect([after.cut?.turn, cutAsk(after), canResume(after)]).toEqual(['t1', 'Count the till', false]);
    const gone: Record<string, EventBody> = {
      resumed: { kind: 'sent', id: 'm3', text: 'Count the till', resumes: 't1' },
      told: { kind: 'sent', id: 'm3', text: 'Yes, please keep going, and skip the float' },
      cleared: { kind: 'sent', id: 'm3', text: 'Start over', fresh: true },
      dropped: { kind: 'resume.dropped', turn: 't1' },
      back: { kind: 'rewound', message: 'm1', point: null },
    };
    for (const [how, e] of Object.entries(gone)) expect([how, run([e], after).cut]).toEqual([how, undefined]);
    expect(canResume(run([{ kind: 'resume.dropped', turn: 't1' }], cut))).toBe(false);
    // Going back to a message sent after it leaves it waiting, as does a message that only begins like one that goes on.
    expect(run([{ kind: 'rewound', message: 'm2', point: 'p1' }], after).cut?.turn).toBe('t1');
    for (const text of ['Resume review for the harbor', 'Continued below', 'Going on a trip']) expect([text, run([{ kind: 'sent', id: 'm3', text }], after).cut?.turn]).toEqual([text, 't1']);
  });

  test('a message that waits can be edited or dropped, and leaves the queue when it is taken', () => {
    const waiting = run([
      { kind: 'queued', id: 'q1', text: 'And the dock' },
      { kind: 'queued', id: 'q2', text: 'And the quay' },
      { kind: 'queue.edited', id: 'q1', text: 'And the long dock' },
      { kind: 'queue.dropped', id: 'q2' },
    ]);
    expect(waiting.queue.map((q) => [q.id, q.text])).toEqual([['q1', 'And the long dock']]);
    expect(waiting.entries).toEqual([]);
    const taken = run([{ kind: 'sent', id: 'q1', text: 'And the long dock' }], waiting);
    expect(taken.queue).toEqual([]);
    expect(taken.entries.map((e) => e.id)).toEqual(['q1']);
  });

  test('a message sent now goes to the front of those that wait; one already taken changes nothing', () => {
    const waiting = run([
      { kind: 'queued', id: 'q1', text: 'And the dock' },
      { kind: 'queued', id: 'q2', text: 'And the quay' },
      { kind: 'queued', id: 'q3', text: 'No, the yard' },
      { kind: 'queue.ahead', id: 'q3' },
      { kind: 'queue.ahead', id: 'gone' },
    ]);
    expect(waiting.queue.map((q) => q.id)).toEqual(['q3', 'q1', 'q2']);
    expect(waiting.seq).toBe(5);
  });

  test('an ask waits for its answer; todos, tasks, the title, the model, and the mode are the latest said', () => {
    const c = run([
      { kind: 'ask', ask: 'a1', turn: 't1', body: { kind: 'plan', plan: 'Draw three boxes.' } },
      { kind: 'state', state: 'waiting' },
      { kind: 'ask.answered', ask: 'a1', answer: { allow: true } },
      { kind: 'todos', turn: 't1', todos: [{ content: 'Draw', status: 'in_progress', activeForm: 'Drawing' }] },
      { kind: 'task.started', task: 'k1', description: 'Read the shop', call: 'c9', background: false },
      { kind: 'task.ended', task: 'k1', status: 'completed', summary: 'Read.' },
      { kind: 'compacted', trigger: 'auto', before: 9000, after: 1200 },
      { kind: 'turn.moved', turn: 't1', why: 'lost' },
      { kind: 'titled', title: 'The shop' },
      { kind: 'model', model: 'quay-fast' },
    ]);
    expect(c.entries.map((e) => e.kind)).toEqual(['ask', 'compacted', 'moved']);
    // Where the turn moved to another copy of the engine is a row of its turn.
    expect(c.entries[2]).toMatchObject({ turn: 't1', why: 'lost' });
    expect(c.entries[0]).toMatchObject({ body: { kind: 'plan' }, answer: { allow: true } });
    expect(c.entries[1]).toMatchObject({ trigger: 'auto', before: 9000, after: 1200 });
    expect(c.todos).toHaveLength(1);
    expect(c.tasks[0]).toMatchObject({ id: 'k1', call: 'c9', ended: { status: 'completed', summary: 'Read.' } });
    expect([c.title, c.model, c.state]).toEqual(['The shop', 'quay-fast', 'waiting']);
  });

  test("an act held for the person's Send is a row where the turn made it, and carries how it ended once they send or cancel", () => {
    const body = { title: 'Sends a message.', to: ['cy@example.com'], lines: ['POST /me/sendMail'] };
    const held = run([{ kind: 'turn.started', turn: 't1', model: 'harbor-large' }, { kind: 'act.held', act: 'a1', turn: 't1', tool: 'mail.send', body }]);
    expect(held.entries).toMatchObject([{ kind: 'act', id: 'a1', turn: 't1', tool: 'mail.send', body }]);
    expect(held.entries[0]).not.toHaveProperty('settled');
    const sent = run([{ kind: 'act.settled', act: 'a1', outcome: 'sent', text: 'Sent.' }], held);
    expect(sent.entries[0]).toMatchObject({ kind: 'act', id: 'a1', settled: { outcome: 'sent', text: 'Sent.' } });
    // The row it was is left whole.
    expect(held.entries[0]).not.toHaveProperty('settled');
  });

  test('an event at or before the place held changes nothing, and each fold leaves the last value whole', () => {
    const [first, second] = events([
      { kind: 'text', turn: 't1', block: 0, delta: 'One' },
      { kind: 'text', turn: 't1', block: 0, delta: ' two' },
    ]) as [ReturnType<typeof events>[number], ReturnType<typeof events>[number]];
    const one = fold(emptyConversation(), first);
    const two = fold(one, second);
    expect(fold(two, first)).toBe(two);
    expect(fold(two, second)).toBe(two);
    expect(one.entries[0]).toMatchObject({ text: 'One' });
    expect(two.entries[0]).toMatchObject({ text: 'One two' });
  });

  test('a conversation starts from what its summary says', () => {
    expect(emptyConversation({ title: 'The shop', state: 'working', model: 'harbor-large' })).toMatchObject({ seq: 0, title: 'The shop', state: 'working', model: 'harbor-large', entries: [] });
  });
});

const ended = (turn: string, point?: string) => ({ kind: 'turn.ended', turn, outcome: 'done', model: 'harbor-large', tokens: { input: 1, output: 1, cacheRead: 0, cacheWrite: 0 }, costUsd: 0, ms: 1, ...(point ? { point } : {}) }) as const;
const answered = (id: string, turn: string, point?: string) => [{ kind: 'sent', id, text: `Draw the ${id}` }, { kind: 'turn.started', turn, model: 'harbor-large' }, { kind: 'text', turn, block: 0, delta: 'Done.' }, ended(turn, point)] as const;

describe('going back in a conversation', () => {
  test("the person's messages in a session can be gone back to; one after /clear, or after a turn with no point, cannot", () => {
    const c = run([...answered('m1', 't1', 'p1'), ...answered('m2', 't2'), ...answered('m3', 't3', 'p3'), { kind: 'sent', id: 'm4', text: 'Again', fresh: true }]);
    expect(c.entries.filter((e) => e.kind === 'message').map((e) => [e.id, e.kind === 'message' && e.back === true])).toEqual([
      ['m1', true],
      ['m2', true],
      ['m3', false],
      ['m4', false],
    ]);
  });

  test('going back drops the message and all after it, with their turns and plan', () => {
    const c = run([...answered('m1', 't1', 'p1'), ...answered('m2', 't2', 'p2'), { kind: 'todos', turn: 't2', todos: [{ content: 'Draw the dock', activeForm: 'Drawing the dock', status: 'pending' }] }, { kind: 'rewound', message: 'm2', point: 'p1' }]);
    expect(c.entries.map((e) => e.id).every((id) => !id.includes('m2'))).toBe(true);
    expect(c.entries.filter((e) => e.kind === 'message').map((e) => e.id)).toEqual(['m1']);
    expect(c.turns.map((t) => t.id)).toEqual(['t1']);
    expect(c.todos).toEqual([]);
    expect(c.session).toEqual({ point: 'p1' });
  });

  test("a fork marks where it begins; its copied messages, and its first own one, cannot be gone back to", () => {
    const c = run([...answered('m1', 't1'), { kind: 'forked', from: 'c1', title: 'Shop', point: 'p1' }, ...answered('m2', 't2', 'p2'), ...answered('m3', 't3', 'p3')]);
    expect(c.entries.map((e) => e.kind)).toContain('forked');
    expect(c.entries.filter((e) => e.kind === 'message').map((e) => [e.id, e.kind === 'message' && e.back === true])).toEqual([
      ['m1', false],
      ['m2', false],
      ['m3', true],
    ]);
  });
});

describe('the suggested next message', () => {
  const ended = (outcome: 'done' | 'failed') => ({ kind: 'turn.ended' as const, turn: 't1', outcome, model: 'harbor-large', tokens: TOKENS, costUsd: 0, ms: 10, ...(outcome === 'failed' ? { error: 'No.' } : {}) });
  const base = [{ kind: 'sent' as const, id: 'm1', text: 'Draw the shop' }, { kind: 'turn.started' as const, turn: 't1', model: 'harbor-large' }];

  test('is offered after a turn that ended well, until the person writes again', () => {
    const c = run([...base, ended('done'), { kind: 'suggestion', turn: 't1', text: 'Now draw the till' }]);
    expect(offeredSuggestion(c)).toEqual({ turn: 't1', text: 'Now draw the till' });
    expect(offeredSuggestion(run([...base, ended('done'), { kind: 'suggestion', turn: 't1', text: 'Now draw the till' }, { kind: 'sent', id: 'm2', text: 'Something else' }]))).toBeUndefined();
    expect(offeredSuggestion(run([...base, ended('done'), { kind: 'suggestion', turn: 't1', text: 'x' }, { kind: 'queued', id: 'm2', text: 'Next' }]))).toBeUndefined();
  });

  test('is never offered after a failed turn, or once a newer turn starts', () => {
    expect(offeredSuggestion(run([...base, ended('failed'), { kind: 'suggestion', turn: 't1', text: 'x' }]))).toBeUndefined();
    expect(offeredSuggestion(run([...base, ended('done'), { kind: 'suggestion', turn: 't1', text: 'x' }, { kind: 'turn.started', turn: 't2', model: 'harbor-large' }]))).toBeUndefined();
  });
});

// upstream: t3code apps/web/src/components/chat/ThreadErrorBanner.test.tsx (getThreadErrorBannerMessage)
describe('a failure in the model\'s words', () => {
  test('extracts a readable nested message without trimming its whitespace', () => {
    const message = '  This model is not supported with this account.\nChoose another model.  ';
    const error = ` \n${JSON.stringify({ error: { message, code: 'unsupported_model' } })}\t `;
    expect(readableError(error)).toBe(message);
  });

  test('keeps words that are not a JSON error body as they came', () => {
    expect(readableError('the model is out')).toBe('the model is out');
    expect(readableError('{"error":{"message":"  "}}')).toBe('{"error":{"message":"  "}}');
    expect(readableError('{"status":500}')).toBe('{"status":500}');
  });
});
