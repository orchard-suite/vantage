import { describe, expect, test } from 'bun:test';
import { join } from 'node:path';

// The paused check reads a Stop hook's input the way the host sends it.
const SCRIPT = join(import.meta.dir, 'paused.sh');

const paused = (input: Record<string, unknown>): boolean => Bun.spawnSync(['sh', SCRIPT], { stdin: Buffer.from(JSON.stringify(input, null, 2)) }).exitCode === 0;

const stop = { hook_event_name: 'Stop', session_id: 'session-9', stop_hook_active: false };

describe('paused check', () => {
  test('a session with background work in flight is paused', () => {
    expect(paused({ ...stop, background_tasks: [{ id: 'b1', type: 'shell', status: 'running', description: 'eval runs' }] })).toBe(true);
  });

  test('a session with a wake-up scheduled is paused', () => {
    expect(paused({ ...stop, background_tasks: [], session_crons: [{ id: 'c1' }] })).toBe(true);
  });

  test('a session with neither is ending, and so is one whose host names neither', () => {
    expect(paused({ ...stop, background_tasks: [], session_crons: [] })).toBe(false);
    expect(paused(stop)).toBe(false);
  });

  test('a description that merely names the fields does not count', () => {
    expect(paused({ ...stop, last_assistant_message: 'the "background_tasks": [{ list', background_tasks: [] })).toBe(false);
  });
});
