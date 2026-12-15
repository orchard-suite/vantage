/** An eval run judges only the cases a change touches (VAN-5047, VAN-5061). */
import { describe, expect, test } from 'bun:test';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { casesIn, COLD_DIR, HOOK_PARTS, HOOK_SCRIPTS, isInput, pick, skillsOf, SPROUT_DIR, type Case } from './eval-pick.ts';

const SHOP = 'evals/worlds/shop.ts';
const FLOOR = 'evals/worlds/floor.ts';
const cases: Case[] = [
  { name: 'decide-asks-who', dir: 'evals', skills: ['decide'], worlds: [SHOP] },
  { name: 'author-pages', dir: 'evals', skills: ['vantage-author'], worlds: [] },
  { name: 'names-keys-with-titles', dir: 'evals', skills: 'every', worlds: [SHOP] },
  { name: 'orchestrate-catches-up', dir: 'evals', skills: ['orchestrate'], worlds: [FLOOR, SHOP] },
  { name: 'says-cannot', dir: SPROUT_DIR, skills: [], worlds: [] },
  { name: 'send-waits', dir: SPROUT_DIR, skills: [], worlds: [] },
  { name: 'inbox-page', dir: COLD_DIR, skills: [], worlds: [] },
  { name: 'old-who-owns-card', dir: COLD_DIR, skills: [], worlds: [] },
];
const COLD = ['inbox-page', 'old-who-owns-card'];
const names = (changed: string[]): string[] => pick(changed, cases).map((c) => c.name);

describe('which cases a change touches', () => {
  test('a changed case runs alone', () => {
    expect(names(['evals/author-pages/graders/pages.md'])).toEqual(['author-pages']);
    expect(names(['evals/orchestrate-catches-up/seed.ts'])).toEqual(['orchestrate-catches-up']);
    expect(names([`${SPROUT_DIR}/send-waits.ts`])).toEqual(['send-waits']);
  });

  test('a changed skill runs the cases that load it, and the cases that name no skill', () => {
    expect(names(['skills/decide/SKILL.md'])).toEqual(['decide-asks-who', 'names-keys-with-titles']);
    expect(names(['skills/vantage-author/reference/pages.md'])).toEqual(['author-pages', 'names-keys-with-titles']);
  });

  test('a changed world runs the cases seeded from it, and one no seed reads runs none', () => {
    expect(names([SHOP])).toEqual(['decide-asks-who', 'names-keys-with-titles', 'orchestrate-catches-up', ...COLD]);
    expect(names([FLOOR])).toEqual(['orchestrate-catches-up']);
    expect(names(['evals/worlds/unused.ts'])).toEqual([]);
  });

  test('a change to what every case shares runs them all', () => {
    const harness = ['decide-asks-who', 'author-pages', 'names-keys-with-titles', 'orchestrate-catches-up'];
    expect(names(['evals/scaffold.sh'])).toEqual(harness);
    expect(names(['.mcp.json'])).toEqual(harness);
    expect(names(['hooks/hooks.json'])).toEqual(harness);
    expect(names(['scripts/eval-reply.sh'])).toEqual(harness);
    expect(names(['scripts/eval-hub.ts'])).toEqual(harness);
    expect(names(['packages/hub/src/evals/case-hub.ts'])).toEqual([...harness, ...COLD]);
    expect(names(['packages/hub/src/sprout/evals/surface.json'])).toEqual(['says-cannot', 'send-waits']);
    expect(names(['scripts/sprout-eval.ts'])).toEqual(['says-cannot', 'send-waits']);
  });

  test('the hook scripts that count are the ones the plugin\'s hooks name', () => {
    const named = [...readFileSync(join(import.meta.dir, '..', 'hooks', 'hooks.json'), 'utf8').matchAll(/scripts\/[a-z0-9-]+\.sh/g)].map((m) => m[0]);
    expect([...new Set(named)].sort()).toEqual([...HOOK_SCRIPTS]);
  });

  test('a hook script is proven by its tests, so its change alone runs no case (VAN-5061)', () => {
    const plain = [...HOOK_SCRIPTS, ...HOOK_PARTS].filter((p) => p !== 'scripts/eval-reply.sh');
    expect(plain.length).toBeGreaterThan(0);
    expect(names(plain)).toEqual([]);
  });

  test('every script a hook runs, and every part one reads, is run by a test', () => {
    const tests = Bun.spawnSync(['git', 'ls-files', '*.test.ts'], { cwd: join(import.meta.dir, '..') }).stdout.toString().split('\n').filter((t) => t && !t.endsWith('eval-pick.test.ts'));
    const said = tests.map((t) => readFileSync(join(import.meta.dir, '..', t), 'utf8')).join('\n');
    const untested = [...HOOK_SCRIPTS, ...HOOK_PARTS].filter((p) => !said.includes(basename(p)));
    expect(untested).toEqual([]);
  });

  test('no change to an eval input runs none', () => {
    expect(names([])).toEqual([]);
    // Code that draws no word of the hub's, a test, and the docs are no input.
    expect(names(['packages/layout/src/style.ts', 'docs/spec.md', 'scripts/eval-gate.ts', 'packages/hub/src/tracking/write.test.ts', 'packages/app/src/views/today.test.tsx', 'docs/agent-guide.md'])).toEqual([]);
    // A case's seed scores, and what a run writes, are no input.
    expect(names(['evals/baseline.json', 'evals/results/2031-01-01/report.html', 'evals/.port'])).toEqual([]);
    expect(isInput('evals/baseline.json')).toBe(false);
    // A case taken away leaves nothing to run.
    expect(names(['evals/gone-case/prompt.md', `${SPROUT_DIR}/gone-case.ts`])).toEqual([]);
  });

  test("the hub's own words run the cold reader's cases, and only them (VAN-0014 point 10)", () => {
    expect(names(['packages/hub/src/tracking/write.ts'])).toEqual(COLD);
    expect(names(['packages/app/src/views/today.tsx'])).toEqual(COLD);
    expect(names(['packages/hub/src/desk/cold-reader.md'])).toEqual(COLD);
    expect(names(['scripts/cold/world.ts', 'scripts/cold-eval.ts'])).toEqual(COLD);
    // A case's own file runs it alone; one taken away runs nothing.
    expect(names([`${COLD_DIR}/inbox-page.ts`])).toEqual(['inbox-page']);
    expect(names([`${COLD_DIR}/gone-case.ts`])).toEqual([]);
  });

  test('a case names the skill it loads in a grader on the Skill tool', () => {
    const skills = ['decide', 'vantage-author', 'vantage-work'];
    expect(skillsOf(['type: tool_used\ntool: Skill\ninput_match: "decide"\n'], skills)).toEqual(['decide']);
    expect(skillsOf(['type: tool_used\ntool: Skill\ninput_match: vantage-(author|work)\n'], skills)).toEqual(['vantage-author', 'vantage-work']);
    expect(skillsOf(['type: llm_judge\nrubric: It names the key.\n'], skills)).toBe('every');
  });

  test("the cases of a tree are its case folders, the Sprout case files, and the cold reader's", () => {
    const tree = mkdtempSync(join(tmpdir(), 'eval-pick-'));
    const put = (path: string, text: string): void => {
      mkdirSync(dirname(join(tree, path)), { recursive: true });
      writeFileSync(join(tree, path), text);
    };
    try {
      put('skills/decide/SKILL.md', '# Decide\n');
      put('skills/roadmap/SKILL.md', '# Roadmap\n');
      put('evals/decide-asks-who/prompt.md', 'Record it.\n');
      put('evals/decide-asks-who/graders/skill.md', '---\ntype: tool_used\ntool: Skill\ninput_match: "decide"\n---\n');
      put('evals/decide-asks-who/seed.ts', "import { floor } from '../worlds/floor.ts';\nexport default {};\n");
      put('evals/names-keys/prompt.md', 'Name it.\n');
      put('evals/worlds/floor.ts', "import { item } from './shop.ts';\nimport { put } from '../../packages/hub/src/tracking/write.ts';\n");
      put('evals/worlds/shop.ts', 'export const item = 1;\n');
      put('evals/sweep/case.yaml', 'graders:\n  - type: tool_used\n    tool: Skill\n    input_match: decide\n');
      put(`${SPROUT_DIR}/says-cannot.ts`, 'export default {};\n');
      put(`${SPROUT_DIR}/index.ts`, 'export {};\n');
      put(`${COLD_DIR}/inbox-page.ts`, 'export default {};\n');
      put(`${COLD_DIR}/index.ts`, 'export {};\n');
      expect(casesIn(tree)).toEqual([
        { name: 'decide-asks-who', dir: 'evals', skills: ['decide'], worlds: ['evals/worlds/floor.ts', 'evals/worlds/shop.ts'] },
        { name: 'names-keys', dir: 'evals', skills: 'every', worlds: [] },
        { name: 'sweep', dir: 'evals', skills: ['decide'], worlds: [] },
        { name: 'says-cannot', dir: SPROUT_DIR, skills: [], worlds: [] },
        { name: 'inbox-page', dir: COLD_DIR, skills: [], worlds: [] },
      ]);
    } finally {
      rmSync(tree, { recursive: true, force: true });
    }
  });

  test("every case in this repository's tree is found, and each skill grader names a real skill", () => {
    const found = casesIn(join(import.meta.dir, '..'));
    expect(found.length).toBeGreaterThan(30);
    expect(found.filter((c) => c.skills !== 'every' && c.dir === 'evals' && c.skills.length === 0)).toEqual([]);
  });
});
