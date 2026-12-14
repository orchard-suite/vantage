import { createHash } from 'node:crypto';
import { describe, expect, test } from 'bun:test';
import type { SDKResultMessage } from '@anthropic-ai/claude-agent-sdk';
import { OUTPUT_LIMIT, outputText, TurnReader } from './translate.ts';
import { blockStart, compacted, done, failed, messageStart, taskEnded, taskStarted, textDelta, thinkingDelta, toolCall, toolResult, rateLimit } from './testing.ts';

const result = (m: ReturnType<typeof done>): SDKResultMessage => {
  if (m.type !== 'result') throw new Error('not a result');
  return m;
};

describe("reading Claude Code's turn as events", () => {
  test('tells the usage limits only when they change, with the reset as a time', () => {
    const r = new TurnReader('trn_1', 0);
    expect(r.read(rateLimit('allowed'))).toEqual([{ kind: 'limits', status: 'allowed' }]);
    expect(r.read(rateLimit('allowed'))).toEqual([]);
    expect(r.read(rateLimit('allowed_warning', { utilization: 0.85, resetsAt: 1_800_000_000, rateLimitType: 'five_hour' }))).toEqual([{ kind: 'limits', status: 'allowed_warning', window: 'five_hour', used: 0.85, resetsAt: '2027-01-15T08:00:00.000Z' }]);
  });

  test("numbers the answer's parts across the turn's model calls, and skips empty pieces and a subagent's initiative", () => {
    const r = new TurnReader('trn_1', 0);
    const out = [
      messageStart(),
      blockStart(0, 'thinking'),
      thinkingDelta(0, 'Look'),
      thinkingDelta(0, ''),
      blockStart(1, 'text'),
      textDelta(1, 'Hello'),
      textDelta(1, ''),
      blockStart(2, 'tool_use'),
      textDelta(2, 'not a part'),
      textDelta(1, 'inside', 'c9'),
      messageStart(),
      blockStart(0, 'text'),
      textDelta(0, 'Again'),
    ].flatMap((m) => r.read(m));
    expect(out).toEqual([
      { kind: 'thinking', turn: 'trn_1', block: 0, delta: 'Look' },
      { kind: 'text', turn: 'trn_1', block: 1, delta: 'Hello' },
      { kind: 'text', turn: 'trn_1', block: 2, delta: 'Again' },
    ]);
  });

  test('a turn another copy began numbers its parts on from the ones already written', () => {
    const r = new TurnReader('trn_1', 0, 3);
    const out = [messageStart(), blockStart(0, 'text'), textDelta(0, 'More')].flatMap((m) => r.read(m));
    expect(out).toEqual([{ kind: 'text', turn: 'trn_1', block: 3, delta: 'More' }]);
  });

  test('a tool call starts and ends; asks and their results are not calls; a todo list is its own event', () => {
    const r = new TurnReader('trn_1', 0);
    const out = [
      toolCall('c1', 'mcp__vantage__vantage_find', { q: 'orders' }),
      toolResult('c1', [{ type: 'text', text: 'one' }, { type: 'image' }]),
      toolCall('c2', 'mcp__vantage__vantage_read', { address: 'x' }, 'c0'),
      toolResult('c2', 'denied', true),
      toolCall('a1', 'AskUserQuestion', { questions: [] }),
      toolResult('a1', 'answered'),
      toolCall('p1', 'ExitPlanMode', { plan: 'x' }),
      toolCall('t1', 'TodoWrite', { todos: [{ content: 'Read', status: 'in_progress', activeForm: 'Reading' }, { content: 'bad', status: 'later' }, { content: 'Write', status: 'pending' }] }),
      toolResult('t1', 'ok'),
      toolCall('t2', 'TodoWrite', { todos: [{ content: 'Its own', status: 'pending' }] }, 'c0'),
      toolResult('t2', 'ok'),
    ].flatMap((m) => r.read(m));
    expect(out).toEqual([
      { kind: 'tool.started', turn: 'trn_1', call: 'c1', name: 'mcp__vantage__vantage_find', input: { q: 'orders' } },
      { kind: 'tool.ended', call: 'c1', output: 'one\n[image]', error: false },
      { kind: 'tool.started', turn: 'trn_1', call: 'c2', name: 'mcp__vantage__vantage_read', input: { address: 'x' }, parent: 'c0' },
      { kind: 'tool.ended', call: 'c2', output: 'denied', error: true },
      {
        kind: 'todos',
        turn: 'trn_1',
        todos: [
          { content: 'Read', status: 'in_progress', activeForm: 'Reading' },
          { content: 'Write', status: 'pending', activeForm: 'Write' },
        ],
      },
    ]);
  });

  test('subagents, background tasks, and compaction are events', () => {
    const r = new TurnReader('trn_1', 0);
    expect([taskStarted('k1', 'Look around', 'c3'), taskEnded('k1', 'completed', 'Looked'), compacted('auto', 900, 120)].flatMap((m) => r.read(m))).toEqual([
      { kind: 'task.started', task: 'k1', description: 'Look around', call: 'c3', background: false },
      { kind: 'task.ended', task: 'k1', status: 'completed', summary: 'Looked' },
      { kind: 'compacted', trigger: 'auto', before: 900, after: 120 },
    ]);
  });

  test("a turn's cost is what the session's running total grew by; a stop reads as stopped, an error as failed", () => {
    expect(new TurnReader('trn_2', 0.01).totals(result(done(0.035, 100, 20)))).toEqual({ outcome: 'done', tokens: { input: 100, output: 20, cacheRead: 0, cacheWrite: 0 }, costUsd: 0.025 });
    const stopped = new TurnReader('trn_3', 0);
    stopped.stop();
    expect(stopped.totals(result(failed(0.002, ['aborted']))).outcome).toBe('stopped');
    expect(new TurnReader('trn_4', 0).totals(result(failed(0.001, ['the model said no', 'twice'])))).toMatchObject({ outcome: 'failed', error: 'the model said no; twice', costUsd: 0.001 });
  });

  test("a tool's long output is cut, and says so", () => {
    const long = 'x'.repeat(OUTPUT_LIMIT + 10);
    expect(outputText(long)).toBe(`${'x'.repeat(OUTPUT_LIMIT)}\n[cut at ${OUTPUT_LIMIT} characters]`);
    expect(outputText(undefined)).toBe('');
  });

  test('names the pictures a tool returned on its end, once each, and holds them for the run to keep', () => {
    const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 1, 2, 3]);
    const id = `${createHash('sha256').update(png).digest('hex')}.png`;
    const picture = { type: 'image', source: { type: 'base64', media_type: 'image/png', data: png.toString('base64') } };
    const odd = { type: 'image', source: { type: 'base64', media_type: 'image/tiff', data: 'AAAA' } };
    const r = new TurnReader('trn_1', 0);
    expect(r.read(toolResult('c1', [{ type: 'text', text: 'The dock view' }, picture, picture, odd]))).toEqual([{ kind: 'tool.ended', call: 'c1', output: 'The dock view\n[image]\n[image]\n[image]', error: false, images: [id] }]);
    expect(r.takePictures().map((p) => [p.id, p.type, p.bytes.length])).toEqual([[id, 'image/png', 7], [id, 'image/png', 7]]);
    expect(r.takePictures()).toEqual([]);
    expect(r.read(toolResult('c2', 'no picture'))).toEqual([{ kind: 'tool.ended', call: 'c2', output: 'no picture', error: false }]);
  });
});
