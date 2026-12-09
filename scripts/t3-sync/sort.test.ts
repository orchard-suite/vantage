import { describe, expect, test } from 'bun:test';
import type { Comparison, FeatureStatus } from './compare.ts';
import { FEATURES } from './features.ts';
import { JUDGED } from './judged.ts';
import { changesOf, guessSort, judgmentOf } from './sort.ts';

const feature = (id: string, state: FeatureStatus['state'], more: Partial<FeatureStatus> = {}): FeatureStatus => ({ id, area: 'Composer', name: id, state, files: [], ours: [], changes: [], ...more });
const HAVE = feature('composer.stash', 'have');
const MISSING = feature('timeline.read-aloud', 'missing');
const SKIPPED = feature('thread.terminal', 'skipped', { reason: 'no shell' });
const CODERS = feature('composer.code-blocks', 'have', { coders: 'only people who write code' });

describe('guessSort', () => {
  test('a fix or a security fix to a feature Sprout has is a fix', () => {
    expect(guessSort('fix(web): stash keeps the cursor (#1)', [HAVE])).toBe('fix');
    expect(guessSort('perf(web): scrolling a long chat no longer restyles', [HAVE])).toBe('fix');
    expect(guessSort('feat(web): sanitize pasted HTML in the composer', [HAVE])).toBe('fix');
  });

  test('a new thing, or a fix to a feature Sprout lacks, helps every user', () => {
    expect(guessSort('feat(web): bring a stash back', [HAVE])).toBe('every-user');
    expect(guessSort('fix(web): read aloud highlights the right word', [MISSING])).toBe('every-user');
  });

  test('what only T3 needs is not ours', () => {
    expect(guessSort('fix(web): terminal keeps its scroll', [SKIPPED])).toBe('not-ours');
    expect(guessSort('fix(web): code block language keeps its case', [CODERS])).toBe('not-ours');
    expect(guessSort('feat(labs): pop threads into their own windows', [HAVE])).toBe('not-ours');
    expect(guessSort('chore(web): bump a dependency', [HAVE])).toBe('not-ours');
  });

  test('a commit that touches one feature for every person is not lost behind a skipped one', () => {
    expect(guessSort('fix(web): stash and terminal share a key', [SKIPPED, HAVE])).toBe('fix');
  });
});

describe('changesOf', () => {
  test('lists each commit once with every feature it touched, and a judgment overrules the guess', () => {
    const fix = { sha: '1'.repeat(40), date: '2026-12-08', subject: 'fix(web): stash keeps the cursor', files: ['a'] };
    const idea = { sha: '2'.repeat(40), date: '2026-12-09', subject: 'fix(web): stash badge', files: ['b'] };
    const c = {
      features: [{ ...HAVE, files: ['web/Stash.tsx'], changes: [fix, idea] }, feature('composer.send', 'have', { changes: [fix] })],
      ports: [{ kind: 'behind', upstream: 'web/Stash.tsx', ours: [], commits: [fix] }],
    } as unknown as Comparison;
    const judged = [{ sha: '22222222', sort: 'not-ours' as const, why: 'A badge Sprout does not draw' }];
    const out = changesOf(c, judged);
    expect(out.map((x) => [x.commit.subject, x.features.map((f) => f.id), x.sort])).toEqual([
      ['fix(web): stash badge', ['composer.stash'], 'not-ours'],
      ['fix(web): stash keeps the cursor', ['composer.stash', 'composer.send'], 'fix'],
    ]);
    expect(out[0]?.judged?.why).toBe('A badge Sprout does not draw');
  });
});

test('every judgment names a commit once, says why, and a fix names its work', () => {
  const shas = JUDGED.map((j) => j.sha);
  expect(new Set(shas).size).toBe(shas.length);
  for (const j of JUDGED) {
    expect(j.sha.length).toBeGreaterThanOrEqual(8);
    expect(j.why.length).toBeGreaterThan(5);
    if (j.sort === 'fix') expect(j.work).toMatch(/^[A-Z]+-\d+/);
    expect(judgmentOf(j.sha + '0'.repeat(40 - j.sha.length))).toBe(j);
  }
});

test('every feature kept for people who write code is one the list has and does not skip', () => {
  for (const f of FEATURES.filter((x) => x.coders)) expect(f.skip).toBeUndefined();
  expect(FEATURES.some((f) => f.coders)).toBe(true);
});
