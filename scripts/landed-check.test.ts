import { describe, expect, test } from 'bun:test';
import { join } from 'node:path';

// The landed check is a shell script the plugin ships as a Stop hook; these
// feed it the end of a turn the way the host does. The hub call itself is
// covered beside packages/mcp/src/landed.ts.
const SCRIPT = join(import.meta.dir, 'landed-check.sh');

function stop(input: Record<string, unknown>, cwd: string): { code: number; out: string } {
  const r = Bun.spawnSync(['sh', SCRIPT], { stdin: Buffer.from(JSON.stringify(input, null, 2)), cwd, env: { ...process.env, CLAUDE_PROJECT_DIR: cwd } });
  return { code: r.exitCode, out: r.stdout.toString() };
}

describe('landed check', () => {
  test('passes the second stop, so a turn is stopped at most once', () => {
    expect(stop({ hook_event_name: 'Stop', stop_hook_active: true, transcript_path: '/tmp/none.jsonl' }, import.meta.dir)).toEqual({ code: 0, out: '' });
  });

  test('is silent with no transcript, and outside a repository', () => {
    expect(stop({ hook_event_name: 'Stop', stop_hook_active: false, transcript_path: '/tmp/no-such-transcript.jsonl' }, import.meta.dir)).toEqual({ code: 0, out: '' });
    expect(stop({ hook_event_name: 'Stop', stop_hook_active: false, transcript_path: SCRIPT }, '/')).toEqual({ code: 0, out: '' });
  });
});
