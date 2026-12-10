/**
 * Which eval cases a change touches (VAN-5047). An eval run judges only
 * what moved since the last version that passed: a changed case runs
 * alone, a changed skill runs the cases that load it, and a change to what
 * every case shares runs them all. Nothing changed runs nothing.
 *
 * A case says which skill it loads in its own graders: a `tool_used` grader
 * on the `Skill` tool, whose `input_match` names it. A case with no such
 * grader loads no one skill, so any skill's change runs it.
 */
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

/** The folders of the cases Claude Code's eval harness runs. */
export const HARNESS_DIRS = ['evals', 'evals-hub'] as const;
/** The folder of Sprout's own cases, one file each. */
export const SPROUT_DIR = 'packages/hub/src/sprout/evals/cases';
/** Everything Sprout's cases share: their runner, their world, and the pin of Sprout's surface. */
const SPROUT_SHARED = ['packages/hub/src/sprout/evals/', 'scripts/sprout-eval.ts'] as const;
/** The plugin's manifest: its version belongs to the release, so a version alone is no change. */
export const MANIFEST = '.claude-plugin/plugin.json';
/** What the evals judge: a path outside these is no eval input. */
export const INPUTS = ['skills', 'evals', 'evals-hub', 'scripts/eval-hub.ts', '.claude-plugin', '.mcp.json', 'packages/hub/src/sprout/evals', 'scripts/sprout-eval.ts'] as const;
/** Paths under the inputs that no case reads: each case's seed scores, and what a run writes. */
const NOT_INPUTS = [/^evals\/baseline\.json$/, /^evals(-hub)?\/results\//, /^evals-hub\/\.port$/];

/** Whether a path is one the evals judge. */
export function isInput(path: string): boolean {
  return INPUTS.some((i) => path === i || path.startsWith(`${i}/`)) && !NOT_INPUTS.some((r) => r.test(path));
}

/** One eval case: its name, the folder of its suite, and the skills it loads. */
export interface Case {
  readonly name: string;
  readonly dir: string;
  /** The skills whose change runs it; `every` for a case that names none. Sprout's cases load no skill. */
  readonly skills: readonly string[] | 'every';
}

const isDir = (path: string): boolean => existsSync(path) && statSync(path).isDirectory();

/** Every file under a folder, as text. */
function texts(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? texts(join(dir, e.name)) : [readFileSync(join(dir, e.name), 'utf8')]));
}

/** The skills a case's graders say it loads, among the skills there are. */
export function skillsOf(graderTexts: readonly string[], skills: readonly string[]): readonly string[] | 'every' {
  const patterns = graderTexts.flatMap((t) => [...t.matchAll(/tool:\s*Skill\s*\n\s*input_match:\s*["']?([^"'\n]+)["']?/g)].map((m) => new RegExp(m[1]!.trim())));
  if (!patterns.length) return 'every';
  return skills.filter((s) => patterns.some((p) => p.test(s)));
}

/** Every case in a tree: the harness's, one folder each, and Sprout's, one file each. */
export function casesIn(tree: string): Case[] {
  const skills = isDir(join(tree, 'skills')) ? readdirSync(join(tree, 'skills')).filter((s) => isDir(join(tree, 'skills', s))) : [];
  const cases: Case[] = [];
  for (const dir of HARNESS_DIRS) {
    if (!isDir(join(tree, dir))) continue;
    for (const name of readdirSync(join(tree, dir)).sort()) {
      const folder = join(tree, dir, name);
      if (!isDir(folder) || !(existsSync(join(folder, 'prompt.md')) || existsSync(join(folder, 'case.yaml')))) continue;
      const graders = [...(isDir(join(folder, 'graders')) ? texts(join(folder, 'graders')) : []), ...(existsSync(join(folder, 'case.yaml')) ? [readFileSync(join(folder, 'case.yaml'), 'utf8')] : [])];
      cases.push({ name, dir, skills: skillsOf(graders, skills) });
    }
  }
  if (isDir(join(tree, SPROUT_DIR)))
    for (const file of readdirSync(join(tree, SPROUT_DIR)).sort()) {
      if (file.endsWith('.ts') && file !== 'index.ts' && !file.endsWith('.test.ts')) cases.push({ name: file.slice(0, -3), dir: SPROUT_DIR, skills: [] });
    }
  return cases;
}

/** The cases a set of changed paths touches, in the order the cases came. */
export function pick(changed: readonly string[], cases: readonly Case[]): Case[] {
  const picked = new Set<Case>();
  const harness = cases.filter((c) => c.dir !== SPROUT_DIR);
  const sprout = cases.filter((c) => c.dir === SPROUT_DIR);
  for (const path of changed) {
    if (!isInput(path)) continue;
    const skill = /^skills\/([^/]+)\//.exec(path)?.[1];
    const m = /^(evals|evals-hub)\/([^/]+)\//.exec(path);
    const inSuite = m ? { dir: m[1]!, name: m[2]! } : undefined;
    if (skill) {
      for (const c of harness) if (c.skills === 'every' || c.skills.includes(skill)) picked.add(c);
    } else if (path.startsWith(`${SPROUT_DIR}/`) && path !== `${SPROUT_DIR}/index.ts`) {
      // A case's own file runs it alone; a file there that is no case now (one taken away) runs nothing.
      const own = sprout.find((c) => path === `${SPROUT_DIR}/${c.name}.ts`);
      if (own) picked.add(own);
    } else if (SPROUT_SHARED.some((s) => path === s || path.startsWith(s))) {
      for (const c of sprout) picked.add(c);
    } else if (inSuite && harness.some((c) => c.dir === inSuite.dir && c.name === inSuite.name)) {
      picked.add(harness.find((c) => c.dir === inSuite.dir && c.name === inSuite.name)!);
    } else if (inSuite && !['mocks', 'worlds'].includes(inSuite.name)) {
      // A folder there that is no case now (a case taken away) runs nothing.
    } else {
      // What every harness case shares: the worlds and stand-ins, the eval hub, the plugin's manifest and server config.
      for (const c of harness) picked.add(c);
    }
  }
  return cases.filter((c) => picked.has(c));
}
