import { describe, expect, test } from 'bun:test';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { changedSince, reach, readTree, type Tree } from './test-reach.ts';

/** A shop's tree: a till and a basket in one folder, a ledger in another, and a harness that imports the whole app. */
const TREE: Tree = {
  tests: ['packages/shop/src/till/till.test.ts', 'packages/shop/src/till/basket.test.ts', 'packages/shop/src/ledger/ledger.test.ts', 'packages/shop/src/db/migrate.test.ts', 'scripts/prose.test.ts'],
  imports: new Map([
    ['packages/shop/src/till/till.test.ts', ['packages/shop/src/till/till.ts', 'packages/shop/src/testing.ts']],
    ['packages/shop/src/till/basket.test.ts', ['packages/shop/src/till/basket.ts']],
    ['packages/shop/src/ledger/ledger.test.ts', ['packages/shop/src/ledger/ledger.ts', 'packages/shop/src/testing.ts']],
    ['packages/shop/src/db/migrate.test.ts', ['packages/shop/src/db/migrate.ts']],
    ['packages/shop/src/testing.ts', ['packages/shop/src/app.ts', 'packages/shop/src/db/test-pool.ts']],
    ['packages/shop/src/app.ts', ['packages/shop/src/till/till.ts', 'packages/shop/src/ledger/ledger.ts']],
    ['packages/shop/src/ledger/ledger.ts', ['packages/shop/src/till/prices.ts']],
    ['packages/shop/src/till/till.ts', ['packages/shop/src/till/prices.ts']],
  ]),
  text: new Map([['packages/shop/src/ledger/ledger.test.ts', "readFileSync('rates.json')"], ['scripts/prose.test.ts', 'every doc']]),
  preloads: ['packages/shop/src/db/test-hooks.ts'],
};
const picked = (...changed: string[]): string[] => [...reach(changed, TREE).picked.keys()].sort();

describe('the tests a change reaches', () => {
  test('a changed file reaches the tests that import it, never the rest of its folder or the tests of what imports it', () => {
    expect(picked('packages/shop/src/till/prices.ts')).toEqual([]);
    expect(picked('packages/shop/src/till/till.ts')).toEqual(['packages/shop/src/till/till.test.ts']);
    expect(picked('packages/shop/src/ledger/ledger.ts')).toEqual(['packages/shop/src/ledger/ledger.test.ts']);
    expect(reach(['packages/shop/src/ledger/ledger.ts'], TREE).picked.get('packages/shop/src/ledger/ledger.test.ts')).toBe('imports packages/shop/src/ledger/ledger.ts');
  });

  test('a witness test is run only when it or a file it imports itself changed, never through its folder, the harness, or a doc', () => {
    const witness: Tree = { ...TREE, tests: [...TREE.tests, 'scripts/seeds.witness.test.ts'], imports: new Map([...TREE.imports, ['scripts/seeds.witness.test.ts', ['scripts/seeds.ts', 'packages/shop/src/testing.ts']]]) };
    const of = (...changed: string[]): boolean => reach(changed, witness).picked.has('scripts/seeds.witness.test.ts');
    expect([of('scripts/seeds.witness.test.ts'), of('scripts/seeds.ts')]).toEqual([true, true]);
    expect([of('scripts/prose.ts'), of('packages/shop/src/testing.ts'), of('packages/shop/src/db/test-pool.ts'), of('docs/guide.md')]).toEqual([false, false, false, false]);
  });

  test('a changed test is run, and one that is gone is not', () => {
    expect(picked('packages/shop/src/db/migrate.test.ts', 'packages/shop/src/db/gone.test.ts')).toEqual(['packages/shop/src/db/migrate.test.ts']);
  });

  test('a change to the harness, or to what it is built on, reaches every test that imports the harness', () => {
    const through = ['packages/shop/src/ledger/ledger.test.ts', 'packages/shop/src/till/till.test.ts'];
    expect(picked('packages/shop/src/testing.ts')).toEqual(through);
    expect(picked('packages/shop/src/db/test-pool.ts')).toEqual(through);
    expect(picked('packages/shop/src/app.ts')).toEqual([]);
  });

  test('a file no import names reaches the tests that name it and the folders listed as its readers', () => {
    expect(picked('packages/shop/data/rates.json')).toEqual(['packages/shop/src/ledger/ledger.test.ts']);
    expect(picked('docs/guide.md')).toEqual(['scripts/prose.test.ts']);
    // The words test reads every page's code, and imports none of it.
    expect([...reach(['packages/shop/src/till/prices.ts'], { ...TREE, tests: [...TREE.tests, 'scripts/words.test.ts'] }).picked.keys()]).toEqual(['scripts/words.test.ts']);
    expect(picked('packages/hub/migrations/0001_first.sql')).toEqual([]);
  });

  test('what builds every test process reaches every test, and says so', () => {
    for (const file of ['bun.lock', 'packages/shop/package.json', 'packages/shop/src/db/test-hooks.ts', 'scripts/test-reach.ts']) {
      const found = reach([file], TREE);
      expect(found.whole).toBe(file);
      expect(found.picked.size).toBe(TREE.tests.length);
    }
  });
});

describe('reading a tree', () => {
  test('finds each import by path and by package name, the tests, the preloads, and what changed since a commit', async () => {
    const root = mkdtempSync(join(tmpdir(), 'reach-'));
    const put = (path: string, text: string): void => {
      mkdirSync(dirname(join(root, path)), { recursive: true });
      writeFileSync(join(root, path), text);
    };
    const git = (...args: string[]): void => void Bun.spawnSync(['git', '-c', 'user.name=t', '-c', 'user.email=t@example.com', ...args], { cwd: root });
    try {
      // A machine's own ignore list may hide a folder named packages.
      put('.gitignore', '!packages/\n!packages/*\n');
      put('bunfig.toml', '[test]\npreload = ["./packages/till/src/hooks.ts"]\n');
      put('packages/model/package.json', JSON.stringify({ name: '@shop/model', exports: { '.': './src/index.ts', './keys': './src/keys.ts' } }));
      put('packages/model/src/index.ts', 'export const a = 1;\n');
      put('packages/model/src/keys.ts', 'export const k = 1;\n');
      put('packages/till/src/till.ts', "#!/usr/bin/env bun\nimport { k } from '@shop/model/keys';\nimport { a } from '@shop/model';\nimport fs from 'node:fs';\nexport const t = [k, a, fs];\n");
      put('packages/till/src/till.test.ts', "import { t } from './till.ts';\nexport const x = t;\n");
      put('packages/till/src/types.d.ts', 'export declare const LIMIT: number;\n');
      git('init', '-q');
      git('add', '.');
      git('commit', '-q', '-m', 'first');
      put('packages/model/src/keys.ts', 'export const k = 2;\n');
      put('packages/till/src/new.ts', 'export const n = 1;\n');

      const tree = await readTree(root);
      expect(tree.tests).toEqual(['packages/till/src/till.test.ts']);
      expect(tree.preloads).toEqual(['packages/till/src/hooks.ts']);
      expect([...(tree.imports.get('packages/till/src/till.ts') ?? [])].sort()).toEqual(['packages/model/src/index.ts', 'packages/model/src/keys.ts']);
      expect(tree.imports.get('packages/till/src/till.test.ts')).toEqual(['packages/till/src/till.ts']);
      expect((await changedSince(root, 'HEAD'))?.sort()).toEqual(['packages/model/src/keys.ts', 'packages/till/src/new.ts']);
      expect(await changedSince(root, 'no-such-branch')).toBeUndefined();
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});
