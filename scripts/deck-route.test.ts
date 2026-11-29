import { describe, expect, test } from 'bun:test';
import { join } from 'node:path';

// The deck route is a shell script the plugin ships as a PreToolUse hook;
// these feed it calls the way the host does.
const SCRIPT = join(import.meta.dir, 'deck-route.sh');

function route(call: object): string {
  const r = Bun.spawnSync(['sh', SCRIPT], { stdin: Buffer.from(JSON.stringify(call, null, 2)) });
  expect(r.exitCode).toBe(0);
  return r.stdout.toString();
}

describe('deck route', () => {
  test('refuses a host slide artifact and names the Vantage skill', () => {
    const out = route({ tool_name: 'Artifact', tool_input: { action: 'quickstart', intent: 'slides' } });
    const answer = JSON.parse(out) as { hookSpecificOutput: { permissionDecision: string; permissionDecisionReason: string } };
    expect(answer.hookSpecificOutput.permissionDecision).toBe('deny');
    expect(answer.hookSpecificOutput.permissionDecisionReason).toContain('vantage:vantage-author');
  });

  test('refuses a PowerPoint skill', () => {
    expect(route({ tool_name: 'Skill', tool_input: { skill: 'document-skills:pptx' } })).toContain('"deny"');
    expect(route({ tool_name: 'Skill', tool_input: { skill: 'PowerPoint' } })).toContain('"deny"');
  });

  test('passes every other artifact and skill', () => {
    expect(route({ tool_name: 'Artifact', tool_input: { action: 'quickstart', intent: 'document' } })).toBe('');
    expect(route({ tool_name: 'Artifact', tool_input: { action: 'publish', file_path: '/tmp/slides.html' } })).toBe('');
    expect(route({ tool_name: 'Skill', tool_input: { skill: 'vantage:vantage-author', args: 'a pptx import' } })).toBe('');
    expect(route({ tool_name: 'Bash', tool_input: { command: 'echo "intent": "slides"' } })).toBe('');
  });
});
