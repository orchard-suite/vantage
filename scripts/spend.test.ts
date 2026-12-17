/** What a session spent, read from its transcripts as totals (VAN-3065), with a shell and awk alone. */
import { describe, expect, test } from 'bun:test';
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const said = (id: string, at: string, model: string, u: Record<string, unknown>, sidechain = false, content: unknown[] = [{ type: 'text', text: 'words that never leave' }], session = 'abc'): string =>
  JSON.stringify({ isSidechain: sidechain, sessionId: session, message: { id, model, role: 'assistant', content, usage: u }, type: 'assistant', timestamp: at });

const usage = (input: number, read: number, write: number, output: number, hour = 0) => ({ input_tokens: input, cache_read_input_tokens: read, cache_creation_input_tokens: write, output_tokens: output, cache_creation: { ephemeral_1h_input_tokens: hour, ephemeral_5m_input_tokens: write - hour } });

const OPUS = { model: 'claude-opus-5-5', input: 15, cacheWrite: 600, cacheWrite1h: 500, cacheRead: 5000, output: 70 };

const main = [
  JSON.stringify({ type: 'user', timestamp: '2026-12-01T10:00:00.000Z', message: { role: 'user', content: 'Cache the prices' } }),
  // A resumed session's transcript starts with the turns before it, stamped with the session that ran them and counted there.
  said('old', '2026-11-30T10:00:00.000Z', 'claude-opus-5-5', usage(999, 999_999, 0, 999), false, undefined, 'earlier'),
  // A forked session's copies carry its own session, and the session they came from.
  said('old', '2026-11-30T10:00:00.000Z', 'claude-opus-5-5', usage(999, 999_999, 0, 999)).replace(/}$/, ',"forkedFrom":{"sessionId":"earlier","messageUuid":"u1"}}'),
  // One message written over two lines carries its usage on each: counted once.
  said('m1', '2026-12-01T10:01:00.000Z', 'claude-opus-5-5', usage(10, 1000, 500, 50, 500)),
  said('m1', '2026-12-01T10:01:01.000Z', 'claude-opus-5-5', usage(10, 1000, 500, 50, 500)),
  // A tool's input names a model and a usage of its own; only the message's count.
  said('m2', '2026-12-01T10:05:00.000Z', 'claude-opus-5-5', usage(5, 4000, 100, 20), false, [{ type: 'tool_use', name: 'Agent', input: { model: 'haiku', usage: { input_tokens: 999_999 } } }]),
  said('s1', '2026-12-01T10:06:00.000Z', '<synthetic>', usage(0, 0, 0, 0)),
  // A tool's answer that carries a usage is the person's line, never a model's message.
  JSON.stringify({ type: 'user', timestamp: '2026-12-01T10:07:00.000Z', message: { role: 'user', content: [{ type: 'tool_result', content: '"role":"assistant","model":"x","usage":{"input_tokens":7}' }] }, toolUseResult: { usage: { input_tokens: 888_888 } } }),
  'not json',
].join('\n');
const helper = said('h1', '2026-12-01T10:03:00.000Z', 'claude-haiku-5-5', usage(100, 90_000, 0, 10), true);

function spend(since = '', withHelper = false, more: Record<string, string> = {}): { body: unknown; through: string } {
  const dir = mkdtempSync(join(tmpdir(), 'spend-'));
  const file = join(dir, 'abc.jsonl');
  writeFileSync(file, main);
  if (withHelper) {
    mkdirSync(join(dir, 'abc', 'subagents'), { recursive: true });
    writeFileSync(join(dir, 'abc', 'subagents', 'agent-1.jsonl'), helper);
  }
  const files = [file, ...Object.entries(more).map(([name, text]) => (writeFileSync(join(dir, `${name}.jsonl`), text), join(dir, `${name}.jsonl`)))];
  const out = Bun.spawnSync(['sh', join(import.meta.dir, 'spend.sh'), since, ...files]).stdout.toString().split('\n');
  return { body: JSON.parse(out[0]!), through: out[1]! };
}

describe('what a session spent', () => {
  test("sums each model's messages once, its own and its helpers' beside it, never a tool's words or a turn a session before it ran, resumed or forked", () => {
    expect(spend('', true)).toEqual({
      body: { usage: [{ model: 'claude-haiku-5-5', input: 100, cacheWrite: 0, cacheWrite1h: 0, cacheRead: 90_000, output: 10 }, OPUS], peak: 4105 },
      // The peak is the session's own context, never a helper's.
      through: '2026-12-01T10:05:00.000Z',
    });
  });

  test('the peak counts only turns after the report before', () => {
    expect(spend('2026-12-01T10:02:00.000Z').body).toEqual({ usage: [OPUS], peak: 4105 });
    expect(spend('2026-12-01T10:05:00.000Z').body).toEqual({ usage: [OPUS] });
  });

  test("a run that went on in a cleared conversation counts every session's own turns", () => {
    const next = [said('abc-copy', '2026-12-01T10:01:00.000Z', 'claude-opus-5-5', usage(10, 1000, 500, 50, 500)), said('n1', '2026-12-01T11:00:00.000Z', 'claude-opus-5-5', usage(1, 0, 0, 1), false, undefined, 'next')].join('\n');
    expect(spend('', false, { next })).toEqual({ body: { usage: [{ ...OPUS, input: 16, output: 71 }], peak: 4105 }, through: '2026-12-01T11:00:00.000Z' });
  });
});
