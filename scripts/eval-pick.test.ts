/** An eval run judges only the cases a change touches (VAN-5047). */
import { describe, expect, test } from 'bun:test';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { casesIn, isInput, pick, skillsOf, SPROUT_DIR, type Case } from './eval-pick.ts';

const cases: Case[] = [
  { name: 'decide-asks-who', dir: 'evals', skills: ['decide'] },
  { name: 'author-pages', dir: 'evals', skills: ['vantage-author'] },
  { name: 'names-keys-with-titles', dir: 'evals', skills: 'every' },
  { name: 'sweep-finds-clashes', dir: 'evals-hub', skills: ['decide'] },
  { name: 'says-cannot', dir: SPROUT_DIR, skills: [] },
  { name: 'send-waits', dir: SPROUT_DIR, skills: [] },
];
const names = (changed: string[]): string[] => pick(changed, cases).map((c) => c.name);

describe('which cases a change touches', () => {
  test('a changed case runs alone', () => {
    expect(names(['evals/author-pages/graders/pages.md'])).toEqual(['author-pages']);
    expect(names(['evals-hub/sweep-finds-clashes/seed.json'])).toEqual(['sweep-finds-clashes']);
    expect(names([`${SPROUT_DIR}/send-waits.ts`])).toEqual(['send-waits']);
  });

  test('a changed skill runs the cases that load it, and the cases that name no skill', () => {
    expect(names(['skills/decide/SKILL.md'])).toEqual(['decide-asks-who', 'names-keys-with-titles', 'sweep-finds-clashes']);
    expect(names(['skills/vantage-author/reference/pages.md'])).toEqual(['author-pages', 'names-keys-with-titles']);
  });

  test('a change to what every case shares runs them all', () => {
    const harness = ['decide-asks-who', 'author-pages', 'names-keys-with-titles', 'sweep-finds-clashes'];
    expect(names(['evals/worlds/shop.md'])).toEqual(harness);
    expect(names(['evals/mocks/vantage/_server.md'])).toEqual(harness);
    expect(names(['.mcp.json'])).toEqual(harness);
    expect(names(['scripts/eval-hub.ts'])).toEqual(harness);
    expect(names(['packages/hub/src/sprout/evals/surface.json'])).toEqual(['says-cannot', 'send-waits']);
    expect(names(['scripts/sprout-eval.ts'])).toEqual(['says-cannot', 'send-waits']);
  });

  test('no change to an eval input runs none', () => {
    expect(names([])).toEqual([]);
    expect(names(['packages/layout/src/style.ts', 'docs/spec.md', 'scripts/eval-gate.ts'])).toEqual([]);
    // A case's seed scores, and what a run writes, are no input.
    expect(names(['evals/baseline.json', 'evals/results/2031-01-01/report.html', 'evals-hub/.port'])).toEqual([]);
    expect(isInput('evals/baseline.json')).toBe(false);
    // A case taken away leaves nothing to run.
    expect(names(['evals/gone-case/prompt.md', `${SPROUT_DIR}/gone-case.ts`])).toEqual([]);
  });

  test('a case names the skill it loads in a grader on the Skill tool', () => {
    const skills = ['decide', 'vantage-author', 'vantage-work'];
    expect(skillsOf(['type: tool_used\ntool: Skill\ninput_match: "decide"\n'], skills)).toEqual(['decide']);
    expect(skillsOf(['type: tool_used\ntool: Skill\ninput_match: vantage-(author|work)\n'], skills)).toEqual(['vantage-author', 'vantage-work']);
    expect(skillsOf(['type: llm_judge\nrubric: It names the key.\n'], skills)).toBe('every');
  });

  test('the cases of a tree are its case folders and the Sprout case files', () => {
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
      put('evals/names-keys/prompt.md', 'Name it.\n');
      put('evals/worlds/shop.md', 'A shop.\n');
      put('evals-hub/sweep/case.yaml', 'graders:\n  - type: tool_used\n    tool: Skill\n    input_match: decide\n');
      put(`${SPROUT_DIR}/says-cannot.ts`, 'export default {};\n');
      put(`${SPROUT_DIR}/index.ts`, 'export {};\n');
      expect(casesIn(tree)).toEqual([
        { name: 'decide-asks-who', dir: 'evals', skills: ['decide'] },
        { name: 'names-keys', dir: 'evals', skills: 'every' },
        { name: 'sweep', dir: 'evals-hub', skills: ['decide'] },
        { name: 'says-cannot', dir: SPROUT_DIR, skills: [] },
      ]);
    } finally {
      rmSync(tree, { recursive: true, force: true });
    }
  });

  test("every case in this repository's tree is found, and each skill grader names a real skill", () => {
    const found = casesIn(join(import.meta.dir, '..'));
    expect(found.length).toBeGreaterThan(30);
    expect(found.filter((c) => c.skills !== 'every' && c.dir !== SPROUT_DIR && c.skills.length === 0)).toEqual([]);
  });
});
