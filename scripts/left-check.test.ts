import { describe, expect, test } from 'bun:test';
import { existsSync, mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

// The left check is a shell script the plugin ships as a Stop hook; these
// feed it the end of a turn the way the host does. The hub's answer is
// covered beside packages/hub/src/tracking/left.ts, and the reason beside
// packages/mcp/src/left.ts.
const SCRIPT = join(import.meta.dir, 'left-check.sh');

function stop(input: Record<string, unknown>, config: string): { code: number; out: string } {
  const r = Bun.spawnSync(['sh', SCRIPT], { stdin: Buffer.from(JSON.stringify(input, null, 2)), env: { ...process.env, XDG_CONFIG_HOME: config } });
  return { code: r.exitCode, out: r.stdout.toString() };
}

describe('left check', () => {
  const nowhere = mkdtempSync(join(tmpdir(), 'left-check-'));

  test('is silent when the host names no session', () => {
    expect(stop({ hook_event_name: 'Stop', stop_hook_active: false }, nowhere)).toEqual({ code: 0, out: '' });
  });

  test('runs at every stop, the second too, and is silent on a machine signed in to no hub', () => {
    expect(stop({ hook_event_name: 'Stop', session_id: 'session-9', stop_hook_active: true }, nowhere)).toEqual({ code: 0, out: '' });
  });

});

const TURN = join(import.meta.dir, 'turn.sh');

describe('turn hook (VANW-1354)', () => {
  const tmp = mkdtempSync(join(tmpdir(), 'turn-'));
  const send = (input: Record<string, unknown>) => Bun.spawnSync(['sh', TURN], { stdin: Buffer.from(JSON.stringify(input)), env: { ...process.env, TMPDIR: tmp, XDG_CONFIG_HOME: tmp } });

  test('is silent when the host names no session', () => {
    expect(send({ hook_event_name: 'UserPromptSubmit' }).exitCode).toBe(0);
    expect(existsSync(join(tmp, 'vantage-turn'))).toBe(false);
  });

  test("keeps the agent's turn once per change, and the left check hands it to the person", () => {
    expect(send({ hook_event_name: 'PreToolUse', session_id: 'session-7' }).exitCode).toBe(0);
    expect(readFileSync(join(tmp, 'vantage-turn', 'session-7'), 'utf8')).toBe('agent');
    Bun.spawnSync(['sh', SCRIPT], { stdin: Buffer.from(JSON.stringify({ hook_event_name: 'Stop', session_id: 'session-7' })), env: { ...process.env, TMPDIR: tmp, XDG_CONFIG_HOME: tmp } });
    expect(readFileSync(join(tmp, 'vantage-turn', 'session-7'), 'utf8')).toBe('person');
    send({ hook_event_name: 'UserPromptSubmit', session_id: 'session-7' });
    expect(readFileSync(join(tmp, 'vantage-turn', 'session-7'), 'utf8')).toBe('agent');
  });
});
