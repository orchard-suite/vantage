import { describe, expect, test } from 'bun:test';
import { compare, compareRegistry, parsePins, placeOf, stringsOf, tally, whatMoved, type Commit, type Pin, type Upstream } from './compare.ts';
import { CASE_SKIPS } from './case-skips.ts';
import { FEATURES } from './features.ts';
import { renderReport } from './report.ts';
import { ownStatus } from './own.ts';
import type { Scope } from './scope.ts';

const SCOPE: Scope = {
  repo: 'https://example.com/upstream.git',
  branch: 'main',
  take: ['web/chat/**', 'web/keys.ts'],
  skip: [{ glob: '**/*.test.*', reason: 'tests port with their feature' }],
  features: [
    { id: 'composer.stash', area: 'Composer', name: 'Set a draft aside', evidence: ['**/Stash*', '**/stash-logic*'] },
    { id: 'composer.send', area: 'Composer', name: 'Send a message', evidence: ['**/Send*'] },
    { id: 'thread.keys', area: 'Thread', name: 'Keyboard commands', evidence: ['**/keys.ts'] },
    { id: 'thread.terminal', area: 'Thread', name: 'A terminal', evidence: ['**/*Terminal*'], skip: 'no shell' },
    { id: 'thread.old', area: 'Thread', name: 'A feature upstream dropped', evidence: ['**/Old*'] },
  ],
  registries: [{ name: 'Keys', upstream: 'web/keys.ts', pattern: /"([a-z]+\.[a-z]+)"/g, skip: [{ match: /^terminal\./, reason: 'no shell' }] }],
  strings: [/\bgt`([^`]+)`/g, /<T>([\s\S]*?)<\/T>/g],
};

const OLD = 'a'.repeat(40);
const NEW = 'b'.repeat(40);

const FILES: Record<string, string> = {
  'web/chat/StashMenu.tsx': '',
  'web/chat/StashMenu.test.tsx': '',
  'web/chat/stash-logic.ts': '',
  'web/chat/SendButton.tsx': '',
  'web/chat/ChatTerminalDrawer.tsx': '',
  'web/chat/Minimap.tsx': '',
  'web/keys.ts': '"chat.new" "thread.stop" "terminal.new"',
  'web/settings/Page.tsx': '',
};

/** A stand-in upstream: files at the head, and what happened since the old commit. */
function fake(opts: { files?: Record<string, string>; changes?: Commit[]; before?: Record<string, string>; renames?: Record<string, string> } = {}): Upstream {
  const files = opts.files ?? FILES;
  const changes = opts.changes ?? [];
  return {
    head: NEW,
    headDate: '2026-12-04',
    files: new Set(Object.keys(files)),
    commitsSince: (sha, path) => (sha === OLD ? changes.filter((c) => c.files?.includes(path)).map(({ files: _files, ...c }) => c) : []),
    changesSince: (sha) => (sha === OLD ? changes : []),
    renamedTo: (_sha, path) => opts.renames?.[path],
    read: (path) => files[path] ?? '',
    readAt: (sha, path) => (sha === OLD ? opts.before?.[path] : files[path]),
  };
}

const commit = (n: number, subject: string, files: string[]): Commit => ({ sha: String(n).repeat(40), date: `2026-12-0${n}`, subject, files });
const claim = (file: string, target: string, sha = OLD): Pin => ({ file, target, sha });

describe('parsePins', () => {
  test('reads a feature claim and a ported path near the top', () => {
    const text = `// upstream: t3code composer.stash@${OLD}\n/** upstream: t3code web/chat/stash-logic.ts@${NEW.slice(0, 8)} */\nexport const x = 1;\n`;
    expect(parsePins('packages/app/src/Stash.tsx', text)).toEqual([
      { file: 'packages/app/src/Stash.tsx', target: 'composer.stash', sha: OLD },
      { file: 'packages/app/src/Stash.tsx', target: 'web/chat/stash-logic.ts', sha: NEW.slice(0, 8) },
    ]);
  });

  test('ignores a header past the top of the file', () => {
    expect(parsePins('f.ts', 'x\n'.repeat(50) + `// upstream: t3code composer.stash@${OLD}\n`)).toEqual([]);
  });
});

describe('placeOf', () => {
  test('takes a path in scope and names why it skips one', () => {
    expect(placeOf(SCOPE, 'web/chat/StashMenu.tsx')).toEqual({ taken: true });
    expect(placeOf(SCOPE, 'web/chat/StashMenu.test.tsx')).toEqual({ taken: true, skip: 'tests port with their feature' });
    expect(placeOf(SCOPE, 'web/settings/Page.tsx')).toEqual({ taken: false });
  });
});

describe('compare', () => {
  test('a feature is missing, started by a ported file, here by a claim, or skipped', () => {
    const c = compare(SCOPE, fake(), [claim('p/Send.tsx', 'composer.send'), claim('p/stash-logic.ts', 'web/chat/stash-logic.ts')], () => '');
    expect(Object.fromEntries(c.features.map((f) => [f.id, f.state]))).toEqual({
      'composer.stash': 'started',
      'composer.send': 'have',
      'thread.keys': 'missing',
      'thread.terminal': 'skipped',
      'thread.old': 'missing',
    });
    expect(c.features[0]?.files).toEqual(['web/chat/StashMenu.tsx', 'web/chat/stash-logic.ts']);
    expect(tally(c.features)).toEqual({ have: 1, started: 1, missing: 2, skipped: 1, coders: 0, toJudge: 0 });
  });

  test('a feature we have lists every upstream commit to its evidence since the claim', () => {
    const changes = [
      commit(3, 'fix: stash keeps the cursor', ['web/chat/StashMenu.tsx', 'web/chat/StashMenu.test.tsx', 'web/settings/Page.tsx']),
      commit(2, 'feat: stash badge', ['web/chat/StashBadge.tsx']),
      commit(1, 'chore: settings', ['web/settings/Page.tsx']),
    ];
    const c = compare(SCOPE, fake({ changes }), [claim('p/Stash.tsx', 'composer.stash')], () => '');
    const stash = c.features[0];
    expect(stash).toMatchObject({ state: 'have', matched: OLD });
    // A file upstream deleted since still counts; a test and a file outside the chat do not.
    expect(stash?.changes.map((x) => [x.subject, x.files])).toEqual([
      ['fix: stash keeps the cursor', ['web/chat/StashMenu.tsx']],
      ['feat: stash badge', ['web/chat/StashBadge.tsx']],
    ]);
    expect(tally(c.features).toJudge).toBe(1);
  });

  test('a ported file answers from its own commit, and the claim for the rest', () => {
    const changes = [commit(2, 'fix: logic', ['web/chat/stash-logic.ts']), commit(1, 'fix: menu', ['web/chat/StashMenu.tsx'])];
    const pins = [claim('p/Stash.tsx', 'composer.stash'), claim('p/stash-logic.ts', 'web/chat/stash-logic.ts', NEW)];
    const c = compare(SCOPE, fake({ changes }), pins, () => '');
    expect(c.features[0]?.changes.map((x) => x.subject)).toEqual(['fix: menu']);
    expect(c.ports).toEqual([{ kind: 'current', upstream: 'web/chat/stash-logic.ts', ours: [pins[1]!] }]);
  });

  test('a ported file is behind, or gone with where it went', () => {
    const changes = [commit(1, 'fix: logic', ['web/chat/stash-logic.ts'])];
    const pins = [claim('p/stash-logic.ts', 'web/chat/stash-logic.ts'), claim('p/Gone.ts', 'web/chat/StashGone.ts')];
    const c = compare(SCOPE, fake({ changes, renames: { 'web/chat/StashGone.ts': 'web/chat/StashMoved.ts' } }), pins, () => '');
    expect(c.ports.map((f) => f.kind)).toEqual(['behind', 'gone']);
    expect(c.ports[1]).toMatchObject({ renamedTo: 'web/chat/StashMoved.ts' });
  });

  test('says where the feature list is out of step with upstream', () => {
    const pins = [claim('p/A.tsx', 'composer.nope'), claim('p/B.tsx', 'thread.terminal'), claim('p/C.tsx', 'web/settings/Page.tsx')];
    const c = compare(SCOPE, fake(), pins, () => '');
    expect(c.unclaimed).toEqual(['web/chat/Minimap.tsx']);
    expect(c.empty).toEqual(['thread.old']);
    expect(c.strays.map((s) => [s.pin.file, s.why])).toEqual([
      ['p/A.tsx', 'the feature list has no feature with this id'],
      ['p/B.tsx', 'the feature list skips this feature'],
      ['p/C.tsx', 'the scope does not take this upstream path'],
    ]);
  });
});

describe('compareRegistry', () => {
  test('names what we lack, what only we have, and what we skip', () => {
    const r = compareRegistry(SCOPE.registries[0]!, FILES['web/keys.ts']!, [{ file: 'p/keys.ts', text: '"chat.new" "sprout.dock"' }]);
    expect(r).toEqual({ name: 'Keys', upstream: 'web/keys.ts', portedIn: ['p/keys.ts'], missing: ['thread.stop'], extra: ['sprout.dock'], skipped: [{ id: 'terminal.new', reason: 'no shell' }] });
  });

  test('a list written anew here is read in its own words', () => {
    const registry = { ...SCOPE.registries[0]!, ours: { files: ['p/keys.ts'], pattern: /key: '([a-z.]+)'/g } };
    const r = compareRegistry(registry, FILES['web/keys.ts']!, [{ file: 'p/keys.ts', text: "key: 'chat.new' \"thread.stop\"" }]);
    expect(r).toMatchObject({ portedIn: ['p/keys.ts'], missing: ['thread.stop'], extra: [] });
  });
});

describe('whatMoved', () => {
  test('lists the chat commits by feature, the new files, and the new text a person reads', () => {
    const files = { ...FILES, 'web/chat/StashMenu.tsx': 'gt`Stash` gt`Bring back`', 'web/chat/Minimap.tsx': '<T>\n  Jump to   a turn\n</T>' };
    const changes = [commit(2, 'feat: bring a stash back', ['web/chat/StashMenu.tsx', 'web/chat/Minimap.tsx']), commit(1, 'chore: settings', ['web/settings/Page.tsx'])];
    const moved = whatMoved(SCOPE, fake({ files, changes, before: { 'web/chat/StashMenu.tsx': 'gt`Stash`' } }), OLD);
    expect(moved.commits.map((c) => [c.subject, c.features])).toEqual([['feat: bring a stash back', ['composer.stash']]]);
    expect(moved.added).toEqual(['web/chat/Minimap.tsx']);
    expect(moved.strings).toEqual([
      { file: 'web/chat/Minimap.tsx', text: 'Jump to a turn' },
      { file: 'web/chat/StashMenu.tsx', text: 'Bring back' },
    ]);
  });

  test('stringsOf reads each pattern and folds white space', () => {
    expect([...stringsOf(SCOPE, 'gt`One`  <T>Two\n   lines</T>')]).toEqual(['One', 'Two lines']);
  });
});

describe('renderReport', () => {
  test('sorts what upstream changed three ways and holds Sprout to no score', () => {
    const changes = [commit(1, 'fix: a | pipe', ['web/chat/StashMenu.tsx'])];
    const up = fake({ changes });
    const comparison = compare(SCOPE, up, [claim('p/Stash.tsx', 'composer.stash')], () => '');
    const md = renderReport({ comparison, moved: whatMoved(SCOPE, up, OLD) });
    expect(md).toContain('1 features here, 0 started, 3 not built, 1 skipped, 0 for people who write code. 1 upstream changes to judge: 1 fixes, 0 for every user, 0 not ours.');
    expect(md).not.toMatch(/Parity\b|parity \d/);
    expect(md).toContain('### A fix or a security fix to a feature Sprout has (1)');
    expect(md).toContain('## Where chat interfaces are going');
    expect(md).toContain('fix: a \\| pipe');
    expect(md).toContain('1 commits touched the chat since `aaaaaaaa`.');
    expect(md).toContain('`composer.stash` (have)');
    expect(md).toContain('### Upstream files no feature claims (1)');
    expect(md).toContain('- A terminal (`thread.terminal`, 1 files)');
    expect(md).toContain('Missing 2, extra 0, skipped 1.');
  });

  test("reports Sprout's own features beside the rest, each with its record, and a path that is gone as care", () => {
    const comparison = compare(SCOPE, fake({ changes: [] }), [], () => '');
    const own = ownStatus(
      [
        { id: 'own.send-card', name: 'An act waits on a Send card', record: 'ORC-0068', ours: ['p/held.tsx', 'p/old.tsx'] },
        { id: 'own.starters', name: 'Prompts to start from', undecided: 'No record decides it yet', ours: [] },
      ],
      (p) => p !== 'p/old.tsx',
    );
    const md = renderReport({ comparison, own });
    expect(md).toContain("2 of Sprout's own, with no upstream: 1 here, 0 not built, 1 waiting on a record.");
    expect(md).toContain("### Sprout's own");
    expect(md).toContain('| An act waits on a Send card | `own.send-card` | ORC-0068 | have | `held.tsx` |');
    expect(md).toContain('| Prompts to start from | `own.starters` | none yet | waits on a record: No record decides it yet |  |');
    expect(md).toContain('- `own.send-card`: `p/old.tsx`');
    expect(md.indexOf("### Sprout's own")).toBeLessThan(md.indexOf('## Lists by name'));
  });

  test('shows the newest thirty upstream commits and folds the rest', () => {
    const changes = Array.from({ length: 32 }, (_, i) => ({ sha: String(i).padStart(40, '0'), date: '2026-12-04', subject: `change ${i}`, files: ['web/chat/SendButton.tsx'] }));
    const up = fake({ changes });
    const md = renderReport({ comparison: compare(SCOPE, up, [], () => ''), moved: whatMoved(SCOPE, up, OLD) });
    expect(md).toContain('<summary>Older (2)</summary>');
    expect(md.indexOf('change 29')).toBeLessThan(md.indexOf('Older (2)'));
    expect(md.indexOf('change 30')).toBeGreaterThan(md.indexOf('Older (2)'));
  });
});

test('every upstream case skipped on purpose names a feature the list has, and says why', () => {
  const ids = new Set(FEATURES.map((f) => f.id));
  for (const s of CASE_SKIPS) {
    expect(ids.has(s.feature)).toBe(true);
    expect(s.why.length).toBeGreaterThan(10);
  }
});
