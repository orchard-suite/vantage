import { describe, expect, test } from 'bun:test';
import { parseEvent, trimMessageText, type EventBody } from './contract.ts';

const TOKENS = { input: 1, output: 2, cacheRead: 3, cacheWrite: 4 };

/** One whole event of every kind the stream carries. */
const EVERY: readonly EventBody[] = [
  { kind: 'sent', id: 'msg_1', text: 'hello', page: { href: '/w/shop', title: 'Shop' } },
  { kind: 'queued', id: 'msg_2', text: 'later' },
  { kind: 'queued', id: 'msg_3', text: 'anew', fresh: true },
  { kind: 'sent', id: 'msg_3', text: 'anew', fresh: true },
  { kind: 'sent', id: 'msg_4', text: 'Fix the orders page', resumes: 'trn_1' },
  { kind: 'queue.edited', id: 'msg_2', text: 'sooner' },
  { kind: 'queue.dropped', id: 'msg_2' },
  { kind: 'queue.ahead', id: 'msg_2' },
  { kind: 'queue.waiting', id: 'msg_2', why: 'slots' },
  { kind: 'turn.started', turn: 'trn_1', model: 'claude-test' },
  { kind: 'text', turn: 'trn_1', block: 1, delta: 'Hi' },
  { kind: 'thinking', turn: 'trn_1', block: 0, delta: 'Hmm' },
  { kind: 'tool.started', turn: 'trn_1', call: 'c1', name: 'mcp__vantage__vantage_find', input: { q: 'orders' }, parent: 'c0' },
  { kind: 'tool.ended', call: 'c1', output: 'found', error: false },
  { kind: 'ask', ask: 'a1', turn: 'trn_1', body: { kind: 'question', questions: [{ question: 'Which?', header: 'Pick', options: [{ label: 'One', description: 'the first' }], multiSelect: false }] } },
  { kind: 'ask', ask: 'a2', turn: 'trn_1', body: { kind: 'plan', plan: '1. Do it' } },
  { kind: 'act.held', act: 'act_1', turn: 'trn_1', tool: 'mail.send', body: { title: 'Sends a message.', to: ['cy@example.com'], lines: ['POST /me/sendMail'] } },
  { kind: 'act.settled', act: 'act_1', outcome: 'sent', text: 'Sent.' },
  { kind: 'ask.answered', ask: 'a1', answer: { answers: { 'Which?': 'One' }, note: 'thanks' } },
  { kind: 'todos', turn: 'trn_1', todos: [{ content: 'Read', status: 'in_progress', activeForm: 'Reading' }] },
  { kind: 'turn.grew', turn: 't1', usd: 20, steps: 400, costUsd: 4.1 },
  { kind: 'task.started', task: 't1', description: 'Look around', call: 'c2', background: false },
  { kind: 'task.ended', task: 't1', status: 'completed', summary: 'Looked' },
  { kind: 'compacted', trigger: 'auto', before: 100, after: 10 },
  { kind: 'turn.moved', turn: 'trn_1', why: 'stopping' },
  { kind: 'turn.moved', turn: 'trn_1', why: 'lost' },
  { kind: 'turn.ended', turn: 'trn_1', outcome: 'done', model: 'claude-test', tokens: TOKENS, costUsd: 0.01, ms: 900 },
  { kind: 'resume.set', turn: 'trn_1', until: '2026-01-06T06:00:00.000Z' },
  { kind: 'resume.set', turn: 'trn_1', until: null },
  { kind: 'resume.dropped', turn: 'trn_1' },
  { kind: 'turn.ended', turn: 'trn_3', outcome: 'failed', model: 'claude-test', tokens: TOKENS, costUsd: 0, ms: 900, error: 'Cut.', resumable: true },
  { kind: 'turn.ended', turn: 'trn_2', outcome: 'stopped', model: 'claude-test', tokens: TOKENS, costUsd: 2.1, ms: 900, error: 'Stopped.', limit: 'cost' },
  { kind: 'turn.ended', turn: 'trn_4', outcome: 'done', model: 'claude-test', tokens: TOKENS, costUsd: 0.1, ms: 900, context: { tokens: 120_000, cacheMs: 300_000 }, upkeep: true },
  { kind: 'news', id: 'nws_1', news: [{ what: 'shipped', key: 'SB-1', title: 'Cache the prices' }] },
  { kind: 'state', state: 'waiting' },
  { kind: 'model', model: 'claude-test' },
  { kind: 'titled', title: 'A talk' },
];

const wire = (body: Record<string, unknown>, seq = 1): string => JSON.stringify({ ...body, seq, at: '2026-11-02T10:00:00.000Z' });

describe('the initiative contract', () => {
  test('reads back every kind of event whole, with its place and time', () => {
    for (const [i, body] of EVERY.entries()) expect(parseEvent(wire({ ...body }, i + 1))).toEqual({ ...body, seq: i + 1, at: '2026-11-02T10:00:00.000Z' });
  });

  test('refuses what is not an event: bad JSON, no place, an unknown kind, or a field missing or of the wrong type', () => {
    expect(parseEvent('not json')).toBeUndefined();
    expect(parseEvent('[]')).toBeUndefined();
    expect(parseEvent(JSON.stringify({ kind: 'state', state: 'done' }))).toBeUndefined();
    expect(parseEvent(wire({ kind: 'shout', text: 'hi' }))).toBeUndefined();
    // A plan mode event from before Sprout dropped it (VAN-5092) stays in its history, and the chat reads it as nothing.
    expect(parseEvent(wire({ kind: 'mode', mode: 'plan' }))).toBeUndefined();
    expect(parseEvent(wire({ kind: 'text', turn: 'trn_1', delta: 'Hi' }))).toBeUndefined();
    expect(parseEvent(wire({ kind: 'text', turn: 'trn_1', block: '1', delta: 'Hi' }))).toBeUndefined();
    expect(parseEvent(wire({ kind: 'state', state: 'asleep' }))).toBeUndefined();
    expect(parseEvent(wire({ kind: 'queue.waiting', id: 'm', why: 'mood' }))).toBeUndefined();
    expect(parseEvent(wire({ kind: 'turn.moved', turn: 'trn_1', why: 'bored' }))).toBeUndefined();
    expect(parseEvent(wire({ kind: 'turn.moved', why: 'lost' }))).toBeUndefined();
    expect(parseEvent(wire({ kind: 'turn.ended', turn: 'trn_1', outcome: 'done', model: 'm', tokens: { input: 1 }, costUsd: 0, ms: 1 }))).toBeUndefined();
    expect(parseEvent(wire({ kind: 'turn.ended', turn: 'trn_1', outcome: 'done', model: 'm', tokens: TOKENS, costUsd: 0, ms: 1, limit: 'patience' }))).toBeUndefined();
    expect(parseEvent(wire({ kind: 'ask', ask: 'a', turn: 't', body: { kind: 'question', questions: [{ question: 'Q' }] } }))).toBeUndefined();
    expect(parseEvent(wire({ kind: 'ask.answered', ask: 'a', answer: { answers: { Q: 1 } } }))).toBeUndefined();
    expect(parseEvent(wire({ kind: 'act.held', act: 'a', turn: 't', tool: 'x', body: { title: 'T', to: 'cy@example.com', lines: [] } }))).toBeUndefined();
    expect(parseEvent(wire({ kind: 'act.settled', act: 'a', outcome: 'maybe', text: '' }))).toBeUndefined();
    expect(parseEvent(wire({ kind: 'todos', turn: 't', todos: [{ content: 'x', status: 'later', activeForm: 'x' }] }))).toBeUndefined();
    expect(parseEvent(wire({ kind: 'sent', id: 'm', text: 'hi', page: { href: '/' } }))).toBeUndefined();
    expect(parseEvent(wire({ kind: 'sent', id: 'm', text: 'hi', fresh: false }))).toBeUndefined();
    expect(parseEvent(wire({ kind: 'sent', id: 'm', text: 'hi', resumes: 3 }))).toBeUndefined();
    expect(parseEvent(wire({ kind: 'turn.ended', turn: 't', outcome: 'failed', model: 'm', tokens: TOKENS, costUsd: 0, ms: 1, resumable: false }))).toBeUndefined();
  });
});

describe('the words a message sends', () => {
  test('a message keeps the shape of code it carries: one line is trimmed, several keep the first indent, a command loses its own', () => {
    expect(trimMessageText('  Draw the shop  \n')).toBe('Draw the shop');
    expect(trimMessageText('\n    if ready:\n        print("go")\n')).toBe('    if ready:\n        print("go")');
    expect(trimMessageText('  /plan the till\n  and the dock')).toBe('/plan the till\n  and the dock');
  });
});
