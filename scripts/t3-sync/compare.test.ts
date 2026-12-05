import { describe, expect, test } from 'bun:test';
import { compare, compareRegistry, parsePorts, placeOf, tally, type Commit, type Upstream } from './compare.ts';
import { renderReport } from './report.ts';
import type { Scope } from './scope.ts';

const SCOPE: Scope = {
  repo: 'https://example.com/upstream.git',
  branch: 'main',
  take: ['web/chat/**', 'web/keys.ts'],
  skip: [
    { glob: '**/*.test.*', reason: 'tests port with their file' },
    { glob: '**/*Terminal*', reason: 'no shell' },
  ],
  registries: [{ name: 'Keys', upstream: 'web/keys.ts', pattern: /"([a-z]+\.[a-z]+)"/g, skip: [{ match: /^terminal\./, reason: 'no shell' }] }],
};

const OLD = 'a'.repeat(40);
const NEW = 'b'.repeat(40);

/** A stand-in upstream: files at head, commits per path since the old pin, and what existed then. */
function fake(opts: { files: Record<string, string>; since?: Record<string, Commit[]>; atOld?: string[]; renames?: Record<string, string> }): Upstream {
  return {
    head: NEW,
    headDate: '2026-12-04',
    files: new Set(Object.keys(opts.files)),
    commitsSince: (sha, path) => (sha === OLD ? (opts.since?.[path] ?? []) : []),
    existedAt: (_sha, path) => (opts.atOld ?? []).includes(path),
    renamedTo: (_sha, path) => opts.renames?.[path],
    read: (path) => opts.files[path] ?? '',
  };
}

describe('parsePorts', () => {
  test('reads each upstream header line near the top', () => {
    const text = `// upstream: t3code web/chat/WorkLog.tsx@${OLD}\n/** upstream: t3code web/chat/Row.tsx@${NEW.slice(0, 8)} */\nexport const x = 1;\n`;
    expect(parsePorts('packages/app/src/WorkLog.tsx', text)).toEqual([
      { file: 'packages/app/src/WorkLog.tsx', upstream: 'web/chat/WorkLog.tsx', sha: OLD },
      { file: 'packages/app/src/WorkLog.tsx', upstream: 'web/chat/Row.tsx', sha: NEW.slice(0, 8) },
    ]);
  });

  test('ignores a header past the top of the file', () => {
    const text = 'x\n'.repeat(50) + `// upstream: t3code web/chat/WorkLog.tsx@${OLD}\n`;
    expect(parsePorts('f.ts', text)).toEqual([]);
  });
});

describe('placeOf', () => {
  test('takes a path in scope and names why it skips one', () => {
    expect(placeOf(SCOPE, 'web/chat/WorkLog.tsx')).toEqual({ taken: true });
    expect(placeOf(SCOPE, 'web/chat/ChatTerminalDrawer.tsx')).toEqual({ taken: true, skip: 'no shell' });
    expect(placeOf(SCOPE, 'web/settings/Page.tsx')).toEqual({ taken: false });
  });
});

describe('compare', () => {
  const commit: Commit = { sha: 'c'.repeat(40), date: '2026-12-03', subject: 'fold tool calls by turn' };

  test('sorts every in-scope file into current, behind, gone, to port, and skipped', () => {
    const up = fake({
      files: { 'web/chat/A.tsx': '', 'web/chat/B.tsx': '', 'web/chat/C.tsx': '', 'web/chat/New.tsx': '', 'web/chat/A.test.tsx': '', 'web/keys.ts': '', 'web/other.ts': '' },
      since: { 'web/chat/B.tsx': [commit] },
      atOld: ['web/chat/A.tsx', 'web/chat/B.tsx', 'web/chat/C.tsx', 'web/keys.ts', 'web/chat/Gone.tsx'],
      renames: { 'web/chat/Gone.tsx': 'web/chat/Moved.tsx' },
    });
    const ports = [
      { file: 'p/A.tsx', upstream: 'web/chat/A.tsx', sha: OLD },
      { file: 'p/B.tsx', upstream: 'web/chat/B.tsx', sha: OLD },
      { file: 'p/Gone.tsx', upstream: 'web/chat/Gone.tsx', sha: OLD },
      { file: 'p/Elsewhere.tsx', upstream: 'web/other.ts', sha: OLD },
    ];
    const c = compare(SCOPE, up, ports, () => '');
    const kinds = Object.fromEntries(c.files.map((f) => [f.upstream, f.kind]));
    expect(kinds).toEqual({
      'web/chat/A.test.tsx': 'skipped',
      'web/chat/A.tsx': 'current',
      'web/chat/B.tsx': 'behind',
      'web/chat/C.tsx': 'todo',
      'web/chat/New.tsx': 'todo',
      'web/keys.ts': 'todo',
      'web/chat/Gone.tsx': 'gone',
    });
    const todo = c.files.filter((f) => f.kind === 'todo').map((f) => [f.upstream, f.kind === 'todo' && f.added]);
    expect(todo).toEqual([['web/chat/C.tsx', false], ['web/chat/New.tsx', true], ['web/keys.ts', false]]);
    expect(c.files.find((f) => f.kind === 'gone')).toMatchObject({ renamedTo: 'web/chat/Moved.tsx' });
    expect(c.strays.map((p) => p.file)).toEqual(['p/Elsewhere.tsx']);
    expect(tally(c.files)).toEqual({ current: 1, behind: 1, gone: 1, todo: 3, skipped: 1, parity: 1 / 6 });
  });

  test('a file two ports share is as far behind as the older one', () => {
    const up = fake({ files: { 'web/chat/A.tsx': '' }, since: { 'web/chat/A.tsx': [commit] } });
    const c = compare(SCOPE, up, [
      { file: 'p/One.tsx', upstream: 'web/chat/A.tsx', sha: NEW },
      { file: 'p/Two.tsx', upstream: 'web/chat/A.tsx', sha: OLD },
    ], () => '');
    expect(c.files[0]).toMatchObject({ kind: 'behind', commits: [commit] });
  });
});

describe('compareRegistry', () => {
  test('names what the clone lacks, what only it has, and what it skips', () => {
    const r = compareRegistry(SCOPE.registries[0]!, '"chat.new" "thread.stop" "terminal.new"', [{ file: 'p/keys.ts', text: '"chat.new" "sprout.dock"' }]);
    expect(r).toEqual({
      name: 'Keys',
      upstream: 'web/keys.ts',
      portedIn: ['p/keys.ts'],
      missing: ['thread.stop'],
      extra: ['sprout.dock'],
      skipped: [{ id: 'terminal.new', reason: 'no shell' }],
    });
  });
});

describe('renderReport', () => {
  test('leads with parity and lists what moved since the last review', () => {
    const up = fake({ files: { 'web/chat/A.tsx': '', 'web/keys.ts': '"chat.new"' } });
    const comparison = compare(SCOPE, up, [{ file: 'p/A.tsx', upstream: 'web/chat/A.tsx', sha: OLD }], () => '');
    const md = renderReport({ comparison, since: { from: OLD, commits: [{ sha: NEW, date: '2026-12-04', subject: 'add a | pipe', files: ['web/chat/A.tsx'] }] } });
    expect(md).toContain('Parity 50%: 1 current, 0 behind, 0 gone, 1 to port, 0 skipped.');
    expect(md).toContain('1 commits touched the chat since `aaaaaaaa`.');
    expect(md).toContain('add a \\| pipe');
    expect(md).toContain('Missing 1, extra 0, skipped 0.');
  });

  test('shows the newest thirty upstream commits and folds the rest', () => {
    const comparison = compare(SCOPE, fake({ files: {} }), [], () => '');
    const commits = Array.from({ length: 32 }, (_, i) => ({ sha: String(i).padStart(40, '0'), date: '2026-12-04', subject: `change ${i}`, files: ['web/chat/A.tsx'] }));
    const md = renderReport({ comparison, since: { from: OLD, commits } });
    expect(md).toContain('<summary>Older (2)</summary>');
    expect(md.indexOf('change 29')).toBeLessThan(md.indexOf('Older (2)'));
    expect(md.indexOf('change 30')).toBeGreaterThan(md.indexOf('Older (2)'));
  });
});
