/** What a session spent, read from its transcripts as totals (VAN-3065). */
import { describe, expect, test } from 'bun:test';
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spendOf, transcriptsOf } from './spend.mjs';

const said = (id: string, at: string, model: string, u: Record<string, unknown>, sidechain = false): string =>
  JSON.stringify({ type: 'assistant', timestamp: at, isSidechain: sidechain, message: { id, model, role: 'assistant', content: [{ type: 'text', text: 'words that never leave' }], usage: u } });

const usage = (input: number, read: number, write: number, output: number, hour = 0) => ({ input_tokens: input, cache_read_input_tokens: read, cache_creation_input_tokens: write, output_tokens: output, cache_creation: { ephemeral_1h_input_tokens: hour, ephemeral_5m_input_tokens: write - hour } });

describe('what a session spent', () => {
  const main = [
    JSON.stringify({ type: 'user', timestamp: '2026-12-01T10:00:00.000Z', message: { role: 'user', content: 'Cache the prices' } }),
    // One message written over two lines carries its usage on each: counted once.
    said('m1', '2026-12-01T10:01:00.000Z', 'claude-opus-5-5', usage(10, 1000, 500, 50, 500)),
    said('m1', '2026-12-01T10:01:01.000Z', 'claude-opus-5-5', usage(10, 1000, 500, 50, 500)),
    said('m2', '2026-12-01T10:05:00.000Z', 'claude-opus-5-5', usage(5, 4000, 100, 20)),
    said('s1', '2026-12-01T10:06:00.000Z', '<synthetic>', usage(0, 0, 0, 0)),
    'not json',
  ].join('\n');
  const helper = said('h1', '2026-12-01T10:03:00.000Z', 'claude-haiku-5-5', usage(100, 90_000, 0, 10), true);

  test('sums each model once, its own and its helpers', () => {
    expect(spendOf([main, helper])).toEqual({
      usage: [
        { model: 'claude-haiku-5-5', input: 100, cacheWrite: 0, cacheWrite1h: 0, cacheRead: 90_000, output: 10 },
        { model: 'claude-opus-5-5', input: 15, cacheWrite: 600, cacheWrite1h: 500, cacheRead: 5000, output: 70 },
      ],
      // The peak is the session's own context, never a helper's.
      peak: 4105,
      through: '2026-12-01T10:05:00.000Z',
    });
  });

  test('the peak counts only turns after the report before', () => {
    expect(spendOf([main], '2026-12-01T10:02:00.000Z').peak).toBe(4105);
    expect(spendOf([main], '2026-12-01T10:05:00.000Z').peak).toBe(0);
  });

  test("a session's helper agents sit beside its transcript", () => {
    const dir = mkdtempSync(join(tmpdir(), 'spend-'));
    const file = join(dir, 'abc.jsonl');
    writeFileSync(file, main);
    mkdirSync(join(dir, 'abc', 'subagents'), { recursive: true });
    writeFileSync(join(dir, 'abc', 'subagents', 'agent-1.jsonl'), helper);
    expect(transcriptsOf(file)).toEqual([main, helper]);
  });

  test('run as a program, it prints the report and the newest message, with bun and with node', () => {
    const dir = mkdtempSync(join(tmpdir(), 'spend-'));
    const file = join(dir, 'abc.jsonl');
    writeFileSync(file, main);
    for (const js of ['bun', 'node']) {
      if (!Bun.which(js)) continue;
      const out = Bun.spawnSync([js, join(import.meta.dir, 'spend.mjs'), file, '']).stdout.toString().split('\n');
      expect(JSON.parse(out[0]!)).toEqual({ usage: [{ model: 'claude-opus-5-5', input: 15, cacheWrite: 600, cacheWrite1h: 500, cacheRead: 5000, output: 70 }], peak: 4105 });
      expect(out[1]).toBe('2026-12-01T10:05:00.000Z');
    }
  });
});
