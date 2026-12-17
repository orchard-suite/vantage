/** What a session spent, read from its transcripts as totals (VAN-3065), with a shell and awk alone. */
import { describe, expect, test } from 'bun:test';
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const said = (id: string, at: string, model: string, u: Record<string, unknown>, sidechain = false, content: unknown[] = [{ type: 'text', text: 'words that never leave' }]): string =>
  JSON.stringify({ type: 'assistant', timestamp: at, isSidechain: sidechain, message: { id, model, role: 'assistant', content, usage: u } });

const usage = (input: number, read: number, write: number, output: number, hour = 0) => ({ input_tokens: input, cache_read_input_tokens: read, cache_creation_input_tokens: write, output_tokens: output, cache_creation: { ephemeral_1h_input_tokens: hour, ephemeral_5m_input_tokens: write - hour } });

const OPUS = { model: 'claude-opus-5-5', input: 15, cacheWrite: 600, cacheWrite1h: 500, cacheRead: 5000, output: 70 };

const main = [
  JSON.stringify({ type: 'user', timestamp: '2026-12-01T10:00:00.000Z', message: { role: 'user', content: 'Cache the prices' } }),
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

function spend(since = '', withHelper = false): { body: unknown; through: string } {
  const dir = mkdtempSync(join(tmpdir(), 'spend-'));
  const file = join(dir, 'abc.jsonl');
  writeFileSync(file, main);
  if (withHelper) {
    mkdirSync(join(dir, 'abc', 'subagents'), { recursive: true });
    writeFileSync(join(dir, 'abc', 'subagents', 'agent-1.jsonl'), helper);
  }
  const out = Bun.spawnSync(['sh', join(import.meta.dir, 'spend.sh'), file, since]).stdout.toString().split('\n');
  return { body: JSON.parse(out[0]!), through: out[1]! };
}

describe('what a session spent', () => {
  test("sums each model's messages once, its own and its helpers' beside it, and never a tool's words", () => {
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
});
