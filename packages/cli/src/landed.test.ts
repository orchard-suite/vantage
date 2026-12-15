import { expect, test } from 'bun:test';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { landedCommits } from './landed.ts';

const git = (root: string, ...args: string[]): string => {
  const r = spawnSync('git', ['-C', root, ...args], { encoding: 'utf8' });
  if (r.status !== 0) throw new Error(r.stderr);
  return r.stdout.trim();
};

/** A repository whose main has landed one commit with this subject, made after the session began. */
function landedRepo(subject: string): string {
  const root = mkdtempSync(join(tmpdir(), 'landed-'));
  git(root, 'init', '-q', '-b', 'main');
  git(root, 'config', 'user.email', 'agent@example.com');
  git(root, 'config', 'user.name', 'Agent');
  writeFileSync(join(root, 'prices.ts'), 'export const cache = true;\n');
  git(root, 'add', '.');
  git(root, 'commit', '-q', '-m', `${subject}\n\nWork: SW-12`);
  git(root, 'update-ref', 'refs/remotes/origin/main', 'HEAD');
  return root;
}

const line = (o: unknown): string => JSON.stringify(o);
const began = line({ type: 'user', timestamp: '2000-01-01T00:00:00.000Z', message: { content: 'go' } });
const call = (input: Record<string, unknown>): string => line({ type: 'assistant', message: { content: [{ type: 'tool_use', name: 'Bash', input }] } });
const printed = (text: string): string => line({ type: 'user', message: { content: [{ type: 'tool_result', content: text }] } });

  const subject = 'feat(shop): prices answer from a cache';

test('a session lands a commit it made, however git printed it, and never one it only read about in a log', () => {
  // a commit the session only read about in a log is not its own
  {
    const root = landedRepo(subject);
    const sha = git(root, 'rev-parse', '--short', 'HEAD');
    const transcript = [began, call({ command: 'git log --oneline -5' }), printed(`${sha} ${subject}`)].join('\n');
    expect(landedCommits(root, transcript)).toEqual([]);
  }
  // a commit the session made quietly counts by the subject in its own command
  {
    const root = landedRepo(subject);
    const transcript = [began, call({ command: `git commit -q -m "${subject}"` }), printed('')].join('\n');
    expect(landedCommits(root, transcript).map((c) => c.sha)).toEqual([git(root, 'rev-parse', 'HEAD')]);
  }
  // a commit whose message the session wrote to a file counts
  {
    const root = landedRepo(subject);
    const transcript = [began, line({ type: 'assistant', message: { content: [{ type: 'tool_use', name: 'Write', input: { file_path: '/tmp/msg', content: `${subject}\n\nWork: SW-12` } }] } }), call({ command: 'git commit -q -F /tmp/msg' })].join('\n');
    expect(landedCommits(root, transcript)).toHaveLength(1);
  }
  // a commit git printed making still counts
  {
    const root = landedRepo(subject);
    const sha = git(root, 'rev-parse', '--short', 'HEAD');
    const transcript = [began, call({ command: 'git commit -m "x"' }), printed(`[main ${sha}] ${subject}\n 1 file changed`)].join('\n');
    expect(landedCommits(root, transcript)).toHaveLength(1);
  }
});

