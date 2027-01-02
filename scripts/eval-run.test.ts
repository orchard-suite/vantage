/** An eval run of main decides the plugin agents load (VAN-5047, VAN-5061). */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { Fault, type Judged } from './eval-gate.ts';
import type { Case } from './eval-pick.ts';
import { parseProposal } from '../packages/hub/src/tracking/proposal.ts';
import { HELD_HOLDS, heldItem, HELD_TITLE, HUB_TITLE, proposalOf } from './eval-item.ts';
import { changedInputs, changedInTree, dayStart, due, promote, readState, runAfter, runTrees, BRANCH, DAY_STARTS, PROVEN, type Deps, type Repo, type RunRecord } from './eval-run.ts';

let base: string;
let work: string;
let repo: Repo;

const git = (...args: string[]): string => {
  const run = Bun.spawnSync(['git', '-C', work, '-c', 'user.name=A User', '-c', 'user.email=user@example.com', '-c', 'commit.gpgsign=false', '-c', 'tag.gpgsign=false', '-c', 'core.hooksPath=/dev/null', '-c', 'core.excludesFile=/dev/null', ...args]);
  if (run.exitCode !== 0) throw new Error(`git ${args.join(' ')}: ${run.stderr.toString()}${run.stdout.toString()}`);
  return run.stdout.toString().trim();
};
const put = (path: string, text: string): void => {
  mkdirSync(dirname(join(work, path)), { recursive: true });
  writeFileSync(join(work, path), text);
};
const manifest = (version: string, description = 'Diagrams and records'): string => `${JSON.stringify({ name: 'vantage', version, description }, null, 2)}\n`;
/** Commits what the tree holds, pushes main, and answers the commit. */
const land = (message: string): string => {
  git('add', '-A');
  git('commit', '-q', '-m', message);
  git('push', '-q', 'origin', 'main');
  return git('rev-parse', 'HEAD');
};
/** Every test passed on a release: the branch `proven` moves to it. */
const prove = (commit: string): string => {
  git('push', '-q', 'origin', `${commit}:refs/heads/${PROVEN}`);
  return commit;
};
/** Cuts a release as the pipeline does: a commit that moves only the version, and its tag; its tests pass unless told. */
const release = (version: string, passes = true): string => {
  put('.claude-plugin/plugin.json', manifest(version));
  const commit = land(`chore: release v${version}`);
  git('tag', `v${version}`);
  git('push', '-q', 'origin', `v${version}`);
  return passes ? prove(commit) : commit;
};
const evaluated = (): string | undefined => Bun.spawnSync(['git', '-C', join(base, 'origin.git'), 'rev-parse', '--verify', '-q', `refs/heads/${BRANCH}`]).stdout.toString().trim() || undefined;

/** A machine of its own for one test: its state, and a judge that scores as told. */
function machine(score: (name: string) => number | Fault = () => 1): { deps: Deps; judgedCases: string[][]; filed: string[]; records: () => RunRecord[] } {
  const home = mkdtempSync(join(base, 'home-'));
  const judgedCases: string[][] = [];
  const filed: string[] = [];
  const judge = (_tree: string, picked: readonly Case[]): Judged => {
    judgedCases.push(picked.map((c) => c.name));
    const verdicts = picked.map((c) => {
      const s = score(c.name);
      if (s instanceof Fault) throw s;
      return { name: c.name, score: s, runs: 3, bar: 0.7, ok: s >= 0.7 };
    });
    return { verdicts, usd: 1.25 * picked.length };
  };
  const file = async (text: string): Promise<string> => {
    filed.push(text);
    return `SHOPW-${filed.length}`;
  };
  const records = (): RunRecord[] => readdirSync(join(home, 'runs')).sort().map((f) => JSON.parse(readFileSync(join(home, 'runs', f), 'utf8')) as RunRecord);
  let tick = 0;
  return { deps: { repo, home, judge, file, now: () => new Date(Date.UTC(2031, 0, 1, 12, 0, tick++)) }, judgedCases, filed, records };
}

beforeAll(() => {
  base = mkdtempSync(join(tmpdir(), 'eval-run-'));
  work = join(base, 'work');
  Bun.spawnSync(['git', 'init', '-q', '--bare', '-b', 'main', join(base, 'origin.git')]);
  Bun.spawnSync(['git', 'init', '-q', '-b', 'main', work]);
  repo = { dir: work, remote: 'origin' };
  git('remote', 'add', 'origin', join(base, 'origin.git'));
  put('skills/decide/SKILL.md', '# Decide\n');
  put('skills/roadmap/SKILL.md', '# Roadmap\n');
  put('evals/decide-asks-who/prompt.md', 'Record the choice.\n');
  put('evals/decide-asks-who/graders/skill.md', '---\ntype: tool_used\ntool: Skill\ninput_match: "decide"\n---\n');
  put('evals/roadmap-plans/prompt.md', 'Plan the quarter.\n');
  put('evals/roadmap-plans/graders/skill.md', '---\ntype: tool_used\ntool: Skill\ninput_match: "roadmap"\n---\n');
  put('evals/baseline.json', '{}\n');
  put('docs/spec.md', 'A gap of 8.\n');
  put('.claude-plugin/plugin.json', manifest('1.0.0'));
  land('feat: the first skills');
});

afterAll(() => rmSync(base, { recursive: true, force: true }));

describe('an eval run of main', () => {
  test('a release moves only the version, and that is no change to an eval input', () => {
    const first = git('rev-parse', 'HEAD');
    const released = release('1.0.1');
    expect(changedInputs(repo, first, released)).toEqual([]);
    put('docs/spec.md', 'A gap of 12.\n');
    put('evals/baseline.json', '{ "decide-asks-who": [1] }\n');
    expect(changedInputs(repo, first, land('fix: a wider gap'))).toEqual([]);
    put('.claude-plugin/plugin.json', manifest('1.0.1', 'Diagrams, records, and work'));
    put('skills/decide/SKILL.md', '# Decide\n\nAsk who decided.\n');
    expect(changedInputs(repo, first, land('feat: say more')).sort()).toEqual(['.claude-plugin/plugin.json', 'skills/decide/SKILL.md']);
    // Put the manifest back, so the tests below start from a tree whose only change is the skill.
    put('.claude-plugin/plugin.json', manifest('1.0.1'));
    land('fix: the old description');
  });

  test('a checkout names what it changed, committed or not, tracked or not', () => {
    const head = git('rev-parse', 'HEAD');
    put('skills/roadmap/SKILL.md', '# Roadmap\n\nSize it.\n');
    put('evals/new-case/prompt.md', 'A new case.\n');
    put('docs/notes.md', 'No input.\n');
    expect(changedInTree(work, head).sort()).toEqual(['evals/new-case/prompt.md', 'skills/roadmap/SKILL.md']);
    git('checkout', '-q', '--', 'skills/roadmap/SKILL.md');
    rmSync(join(work, 'evals', 'new-case'), { recursive: true });
    rmSync(join(work, 'docs', 'notes.md'));
  });

  test('a landing that changes no eval input passes with no model call, and its release moves the branch', async () => {
    const m = machine();
    // The first run on a machine judges every case.
    const first = await runAfter(work, git('rev-parse', 'HEAD'), m.deps);
    expect(first?.outcome).toBe('passed');
    expect(m.judgedCases).toEqual([['decide-asks-who', 'roadmap-plans']]);
    put('docs/spec.md', 'A gap of 16.\n');
    const commit = land('fix: a wider gap still');
    const run = await runAfter(work, commit, m.deps);
    expect(run).toMatchObject({ outcome: 'nothing', picked: [], usd: 0, commit });
    expect(m.judgedCases.length).toBe(1);
    expect(readState(m.deps.home)).toEqual({ passed: commit });
    const released = release('1.0.2', false);
    // A release waits until every test passed on it.
    expect(promote(repo, commit)).toBeUndefined();
    prove(released);
    expect(promote(repo, commit)).toBe('v1.0.2');
    expect(evaluated()).toBe(released);
    // Nothing newer to move to.
    expect(promote(repo, commit)).toBeUndefined();
  });

  test('a changed skill runs its cases alone; a pass moves the branch to the release that carries it, and the run keeps its bill', async () => {
    const m = machine();
    const before = git('rev-parse', 'HEAD');
    await runAfter(work, before, m.deps);
    put('skills/roadmap/SKILL.md', '# Roadmap\n\nSize every outcome.\n');
    const commit = land('feat: size every outcome');
    const released = release('1.1.0');
    // Until the change is judged, the branch stays on the release before it.
    expect(promote(repo, before)).toBeUndefined();
    const run = await runAfter(work, commit, m.deps);
    expect(run).toMatchObject({ by: 'main', outcome: 'passed', base: before, changed: ['skills/roadmap/SKILL.md'], picked: ['roadmap-plans'], usd: 1.25 });
    expect(run?.verdicts).toEqual([{ name: 'roadmap-plans', score: 1, runs: 3, bar: 0.7, ok: true }]);
    expect(run?.seconds).toBeGreaterThan(0);
    expect(m.records().at(-1)).toEqual(run!);
    expect(promote(repo, commit)).toBe('v1.1.0');
    expect(evaluated()).toBe(released);
    // A commit an earlier run judged already is not judged again.
    expect(await runAfter(work, before, m.deps)).toBeUndefined();
  });

  test('a case that stays low holds the branch and proposes one work item, until the inputs change again', async () => {
    const m = machine((name) => (name === 'decide-asks-who' ? 0.3 : 1));
    const before = git('rev-parse', 'HEAD');
    const held = evaluated();
    // This machine starts from what agents load now.
    writeFileSync(join(m.deps.home, 'state.json'), JSON.stringify({ passed: before }));
    put('skills/decide/SKILL.md', '# Decide\n\nGuess who decided.\n');
    put('skills/roadmap/SKILL.md', '# Roadmap\n\nSize, order, and name every outcome.\n');
    const commit = land('feat: guess');
    release('1.2.0');
    const run = await runAfter(work, commit, m.deps);
    expect(run).toMatchObject({ outcome: 'held', picked: ['decide-asks-who', 'roadmap-plans'] });
    expect(readState(m.deps.home)).toEqual({ passed: before, held: { commit, cases: ['decide-asks-who'], item: 'SHOPW-1' } });
    expect(promote(repo, before)).toBeUndefined();
    expect(evaluated()).toBe(held);
    expect(m.filed.length).toBe(1);
    expect(m.filed[0]).toContain(`title: "${HELD_TITLE}"`);
    expect(m.filed[0]).toContain('- `decide-asks-who` scored 0.30 over 3 runs. Its bar is 0.70.');
    expect(m.filed[0]).toContain('- `skills/decide/SKILL.md`');
    // No dash a person would read as a pause: the item is text for people.
    expect(m.filed[0]).not.toMatch(new RegExp(`[${String.fromCharCode(0x2013, 0x2014)}]`));

    // A later landing that leaves the inputs alone judges nothing, files nothing more, and starts no run.
    put('docs/spec.md', 'A gap of 20.\n');
    const wider = land('fix: wider');
    expect(due(repo, m.deps.home, wider, new Date())).toBeUndefined();
    const later = await runAfter(work, wider, m.deps);
    expect(later).toMatchObject({ outcome: 'held', picked: [], usd: 0 });
    expect(m.judgedCases.length).toBe(1);
    expect(m.filed.length).toBe(1);

    // The fix is due at once, judges only the held case (the roadmap case passed where it fell), and frees the branch.
    const fixed = machine();
    writeFileSync(join(fixed.deps.home, 'state.json'), JSON.stringify(readState(m.deps.home)));
    put('skills/decide/SKILL.md', '# Decide\n\nAsk who decided, every time.\n');
    const fix = land('fix: ask');
    const released = release('1.2.1');
    expect(due(repo, fixed.deps.home, fix, new Date())).toBe('a change landed since decide-asks-who fell');
    expect(await runAfter(work, fix, fixed.deps)).toMatchObject({ outcome: 'passed', base: before, picked: ['decide-asks-who'] });
    expect(readState(fixed.deps.home)).toEqual({ passed: fix });
    expect(promote(repo, fix)).toBe('v1.2.1');
    expect(evaluated()).toBe(released);
  });

  test('main is due once a day, from the hour a day of runs starts, and never again for a commit judged', async () => {
    const m = machine();
    const head = git('rev-parse', 'HEAD');
    const morning = new Date(2031, 0, 2, DAY_STARTS, 30);
    expect(dayStart(new Date(2031, 0, 2, DAY_STARTS - 1, 59))).toEqual(new Date(2031, 0, 1, DAY_STARTS));
    expect(due(repo, m.deps.home, head, morning)).toBe('main is judged once a day');
    writeFileSync(join(m.deps.home, 'state.json'), JSON.stringify({ passed: head }));
    expect(due(repo, m.deps.home, head, morning)).toBeUndefined();
    put('docs/spec.md', 'A gap of 24.\n');
    const next = land('fix: a gap of 24');
    mkdirSync(join(m.deps.home, 'runs'));
    writeFileSync(join(m.deps.home, 'runs', 'a.json'), JSON.stringify({ by: 'main', at: new Date(2031, 0, 2, DAY_STARTS, 5).toISOString() }));
    expect(due(repo, m.deps.home, next, morning)).toBeUndefined();
    expect(due(repo, m.deps.home, next, new Date(2031, 0, 3, DAY_STARTS))).toBe('main is judged once a day');
  });

  test("a run's tree lives in the run's home, and a new run clears only trees whose run is gone", () => {
    const home = mkdtempSync(join(base, 'trees-home-'));
    const trees = runTrees(home);
    expect(trees.startsWith(home)).toBe(true);
    const tree = (name: string, pid?: number): string => {
      mkdirSync(join(trees, name), { recursive: true });
      if (pid !== undefined) writeFileSync(join(trees, name, '.eval-run-pid'), String(pid));
      return join(trees, name);
    };
    const running = tree('running', process.pid);
    const dead = tree('dead', 2 ** 22 + 7);
    const unnamed = tree('unnamed');
    runTrees(home);
    expect([existsSync(running), existsSync(dead), existsSync(unnamed)]).toEqual([true, false, false]);
  });

  test('a fault of the machinery judges nothing and moves nothing', async () => {
    const m = machine(() => new Fault(['the usage limit stopped a run']));
    const before = git('rev-parse', 'HEAD');
    writeFileSync(join(m.deps.home, 'state.json'), JSON.stringify({ passed: before }));
    put('skills/roadmap/SKILL.md', '# Roadmap\n\nSize and order every outcome.\n');
    const run = await runAfter(work, land('feat: order'), m.deps);
    expect(run).toMatchObject({ outcome: 'fault', faults: ['the usage limit stopped a run'], verdicts: [] });
    expect(readState(m.deps.home)).toEqual({ passed: before });
    expect(m.filed).toEqual([]);
  });

  test("a hub page case that stays low files its own item and holds nothing agents load, and a hub change alone moves the branch", async () => {
    const m = machine((name) => (name === 'goals-page' ? 0.25 : 1));
    put('scripts/cold/cases/goals-page.ts', 'export default {};\n');
    put('packages/hub/src/web/goals.ts', 'export const words = "Goals";\n');
    const before = land('feat: a page the cold reader reads');
    writeFileSync(join(m.deps.home, 'state.json'), JSON.stringify({ passed: before }));
    // A skill and a page change together: the skill's case passes, the page's case stays low.
    put('skills/roadmap/SKILL.md', '# Roadmap\n\nSize, order, and date every outcome.\n');
    put('packages/hub/src/web/goals.ts', 'export const words = "Goals you may see";\n');
    const commit = land('feat: date outcomes, and say more on goals');
    const released = release('1.3.0');
    const run = await runAfter(work, commit, m.deps);
    expect(run).toMatchObject({ outcome: 'passed', picked: ['roadmap-plans', 'goals-page'] });
    expect(readState(m.deps.home)).toEqual({ passed: commit, hub: { commit, cases: ['goals-page'], item: 'SHOPW-1', named: ['goals-page'] } });
    expect(m.filed.length).toBe(1);
    expect(m.filed[0]).toContain(`title: "${HUB_TITLE}"`);
    // The hub refuses a title over 80 characters.
    expect(HUB_TITLE.length).toBeLessThanOrEqual(80);
    expect(HELD_TITLE.length).toBeLessThanOrEqual(80);
    expect(m.filed[0]).toContain('- `goals-page` scored 0.25 over 3 runs. Its bar is 0.70.');
    expect(promote(repo, commit)).toBe('v1.3.0');
    expect(evaluated()).toBe(released);

    // The page changes again and still falls short: the same item stands, and nothing more is filed.
    put('packages/hub/src/web/goals.ts', 'export const words = "Your goals";\n');
    const again = land('fix: goals words');
    expect(await runAfter(work, again, m.deps)).toMatchObject({ outcome: 'passed', picked: ['goals-page'] });
    expect(m.filed.length).toBe(1);
    expect(readState(m.deps.home).hub).toEqual({ commit: again, cases: ['goals-page'], item: 'SHOPW-1', named: ['goals-page'] });
    // A release that changed only the hub's code is the plugin that passed: the branch moves to it.
    const hubOnly = release('1.3.1');
    expect(promote(repo, again)).toBe('v1.3.1');
    expect(evaluated()).toBe(hubOnly);

    // Another page falls while the first item stands: it gets an item of its own, never hidden under one already worked.
    const later = machine((name) => (name === 'goals-page' || name === 'inbox-page' ? 0.25 : 1));
    writeFileSync(join(later.deps.home, 'state.json'), JSON.stringify(readState(m.deps.home)));
    put('scripts/cold/cases/inbox-page.ts', 'export default {};\n');
    put('packages/hub/src/web/goals.ts', 'export const words = "Your own goals";\n');
    const fell = land('feat: an inbox page the cold reader reads');
    await runAfter(work, fell, later.deps);
    expect(later.filed.length).toBe(1);
    expect(later.filed[0]).toContain('`inbox-page`');
    expect(later.filed[0]).not.toContain('`goals-page`');
    expect(readState(later.deps.home).hub).toMatchObject({ item: 'SHOPW-1', named: ['inbox-page'] });
    rmSync(join(work, 'scripts/cold/cases/inbox-page.ts'));
    land('chore: drop the inbox case');

    // Fixed, the page passes and its item is let go.
    const fixed = machine();
    writeFileSync(join(fixed.deps.home, 'state.json'), JSON.stringify(readState(m.deps.home)));
    put('packages/hub/src/web/goals.ts', 'export const words = "No goal waits on you";\n');
    const fix = land('fix: goals say what waits');
    expect(await runAfter(work, fix, fixed.deps)).toMatchObject({ outcome: 'passed', picked: ['goals-page'] });
    expect(readState(fixed.deps.home)).toEqual({ passed: fix });
  });

  test('a plugin hold is freed only by a change to what the plugin carries', async () => {
    const m = machine((name) => (name === 'decide-asks-who' ? 0.3 : 1));
    const before = git('rev-parse', 'HEAD');
    writeFileSync(join(m.deps.home, 'state.json'), JSON.stringify({ passed: before }));
    put('skills/decide/SKILL.md', '# Decide\n\nGuess again who decided.\n');
    const commit = land('feat: guess again');
    expect(await runAfter(work, commit, m.deps)).toMatchObject({ outcome: 'held', picked: ['decide-asks-who'] });
    put('packages/hub/src/web/goals.ts', 'export const words = "Nothing waits on you";\n');
    expect(await runAfter(work, land('fix: goals words again'), m.deps)).toMatchObject({ outcome: 'held', picked: [], usd: 0 });
    expect(m.filed.length).toBe(1);
  });

  test('the item of a held version has a title the hub takes, and names its cases in its body', () => {
    const failed = ['a', 'b', 'c', 'd', 'e'].map((name) => ({ name, score: undefined, runs: 0, bar: 0.5, ok: false }));
    const text = heldItem('1234567890abcdef', undefined, [], failed, '~/.cache/vantage/eval-run/reports/x');
    expect(text).toContain(`title: "${HELD_TITLE}"`);
    expect(text).toContain('Today 5 jobs came out worse than before');
    // The hub refuses a person words only a builder knows, and then nobody hears of the hold: they all stand in the agent's section.
    expect(text.slice(0, text.indexOf('## For the agent')).replace(/^---[\s\S]*?\n---\n/, '')).not.toMatch(/`|eval|commit|VAN-/);
    expect(text).toContain('- `a` scored nothing over 0 runs. Its bar is 0.50.');
    expect(text).toContain('short: Evals fell at 12345678');
  });

  test('the proposal of a held item is one the hub reads, creates the item whole, and says what it holds up', () => {
    const failed = [{ name: 'a', score: 0.3, runs: 3, bar: 0.7, ok: false }];
    const item = heldItem('1234567890abcdef', undefined, ['skills/decide/SKILL.md'], failed, '~/reports');
    const block = parseProposal(proposalOf('shop/work/shop-roadmap', item));
    expect(block.changes).toEqual([{ id: 'a', do: 'create', kind: 'shop/work/shop-roadmap', title: HELD_TITLE, labels: { type: 'bug', size: 'S', short: 'Evals fell at 12345678', priority: 'high' }, body: item.slice(item.indexOf('---\n', 4) + 4).trim() }]);
    expect(block.holds).toBe(HELD_HOLDS);
  });
});

describe('a run an older checkout\'s landing starts', () => {
  test('judges nothing, and takes its tree away (VAN-5061)', () => {
    const tree = mkdtempSync(join(tmpdir(), 'eval-run-landing-'));
    const run = Bun.spawnSync(['bun', join(import.meta.dir, 'eval-run.ts'), '--after', '1234567', tmpdir()], { cwd: tree, stdout: 'pipe', stderr: 'pipe' });
    expect(run.exitCode).toBe(0);
    expect(run.stdout.toString()).toContain('a landing starts no eval run');
    expect(existsSync(tree)).toBe(false);
  });
});
