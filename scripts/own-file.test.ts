import { afterAll, describe, expect, test } from 'bun:test';
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

// The own-file guard is a shell script the plugin ships as a PreToolUse
// hook; these feed it calls the way the host does, in a home of their own.
const SCRIPT = join(import.meta.dir, 'own-file.sh');
const home = mkdtempSync(join(tmpdir(), 'own-file-'));
afterAll(() => rmSync(home, { recursive: true, force: true }));

const WHOLE = '<!-- Written whole by the Vantage plugin from https://hub.example at each session start. Change your instructions on your Vantage settings page: an edit here is replaced. -->\n\nBe brief.\n';

function setUp(name: string, text: string, into?: string): { home: string; env: Record<string, string> } {
  const h = join(home, name);
  mkdirSync(join(h, '.claude'), { recursive: true });
  mkdirSync(join(h, '.kit'), { recursive: true });
  if (into) {
    writeFileSync(join(h, into), text);
    symlinkSync(join(h, into), join(h, '.claude', 'AGENTS.md'));
    return { home: h, env: { HOME: h, PATH: process.env['PATH'] ?? '', VANTAGE_STACK_INTO: `~/${into}` } };
  }
  writeFileSync(join(h, '.claude', 'CLAUDE.md'), text);
  return { home: h, env: { HOME: h, PATH: process.env['PATH'] ?? '' } };
}

function guard(env: Record<string, string>, call: object): string {
  const r = Bun.spawnSync(['sh', SCRIPT], { env, stdin: Buffer.from(JSON.stringify(call, null, 2)) });
  expect(r.exitCode).toBe(0);
  return r.stdout.toString();
}

const own = setUp('own', WHOLE);
const named = setUp('named', WHOLE, '.kit/AGENTS.md');
const theirs = setUp('theirs', 'My own words, not yet the hub\'s.\n');

describe('own-file guard', () => {
  test('refuses a write or an edit to the file the plugin writes whole, and says where to change it', () => {
    const out = guard(own.env, { tool_name: 'Edit', tool_input: { file_path: join(own.home, '.claude', 'CLAUDE.md'), old_string: 'a', new_string: 'b' } });
    const answer = JSON.parse(out) as { hookSpecificOutput: { permissionDecision: string; permissionDecisionReason: string } };
    expect(answer.hookSpecificOutput.permissionDecision).toBe('deny');
    expect(answer.hookSpecificOutput.permissionDecisionReason).toContain('https://hub.example/settings/preferences');
    expect(guard(own.env, { tool_name: 'Write', tool_input: { file_path: '~/.claude/CLAUDE.md', content: 'x' } })).toContain('"deny"');
  });

  test('refuses a write through a name that points to the file', () => {
    expect(guard(named.env, { tool_name: 'Write', tool_input: { file_path: join(named.home, '.claude', 'AGENTS.md'), content: 'x' } })).toContain('"deny"');
    expect(guard(named.env, { tool_name: 'MultiEdit', tool_input: { file_path: join(named.home, '.kit', 'AGENTS.md'), edits: [] } })).toContain('"deny"');
  });

  test('refuses a shell command that writes the file', () => {
    for (const command of [
      'echo hi >> ~/.claude/AGENTS.md',
      `printf x > "${named.home}/.kit/AGENTS.md"`,
      'echo x | tee -a ~/.kit/AGENTS.md',
      "sed -i '' 's/a/b/' ~/.claude/AGENTS.md",
      'chmod u+w ~/.kit/AGENTS.md && echo x >> ~/.kit/AGENTS.md',
      'rm ~/.claude/AGENTS.md',
      'cp /tmp/mine.md ~/.kit/AGENTS.md',
    ]) expect(guard(named.env, { tool_name: 'Bash', tool_input: { command } })).toContain('"deny"');
  });

  test('passes a shell command that only reads the file', () => {
    for (const command of [
      'cat ~/.claude/AGENTS.md 2>/dev/null | head -20',
      'grep -n Talk ~/.kit/AGENTS.md > /tmp/found.txt',
      'cp ~/.kit/AGENTS.md /tmp/copy.md',
      'wc -c ~/.claude/AGENTS.md',
    ]) expect(guard(named.env, { tool_name: 'Bash', tool_input: { command } })).toBe('');
  });

  test('passes every other file, and a file the plugin does not write whole', () => {
    expect(guard(own.env, { tool_name: 'Write', tool_input: { file_path: join(own.home, 'notes.md'), content: 'x' } })).toBe('');
    expect(guard(own.env, { tool_name: 'Read', tool_input: { file_path: join(own.home, '.claude', 'CLAUDE.md') } })).toBe('');
    expect(guard(theirs.env, { tool_name: 'Write', tool_input: { file_path: join(theirs.home, '.claude', 'CLAUDE.md'), content: 'x' } })).toBe('');
    expect(guard(theirs.env, { tool_name: 'Bash', tool_input: { command: 'echo x >> ~/.claude/CLAUDE.md' } })).toBe('');
  });

  test('where the hub hands the session its stack, refuses writing the runtime\'s instruction files, even ones not there yet', () => {
    const h = join(home, 'handed');
    mkdirSync(join(h, '.claude'), { recursive: true });
    mkdirSync(join(h, 'conv'), { recursive: true });
    const env = { HOME: h, PATH: process.env['PATH'] ?? '', CLAUDE_CONFIG_DIR: join(h, 'conv'), VANTAGE_STACK_HANDED: 'https://hub.example' };
    const out = guard(env, { tool_name: 'Write', tool_input: { file_path: join(h, 'conv', 'CLAUDE.md'), content: 'x' } });
    expect(out).toContain('"deny"');
    expect(out).toContain('https://hub.example/settings/preferences');
    expect(guard(env, { tool_name: 'Write', tool_input: { file_path: '~/.claude/AGENTS.md', content: 'x' } })).toContain('"deny"');
    expect(guard(env, { tool_name: 'Bash', tool_input: { command: `echo x > ${join(h, 'conv', 'AGENTS.md')}` } })).toContain('"deny"');
    expect(guard(env, { tool_name: 'Write', tool_input: { file_path: join(h, 'work', 'CLAUDE.md'), content: 'x' } })).toBe('');
    expect(guard({ HOME: h, PATH: process.env['PATH'] ?? '' }, { tool_name: 'Write', tool_input: { file_path: '~/.claude/AGENTS.md', content: 'x' } })).toBe('');
  });
});
