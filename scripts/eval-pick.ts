/**
 * Which eval cases a change touches (VAN-5047). An eval run judges only
 * what moved since the last version that passed: a changed case runs
 * alone, a changed skill runs the cases that load it, a changed world
 * runs the cases seeded from it, and a change to what every case shares
 * runs them all. Nothing changed runs nothing. The scripts the hooks run
 * are plain code, proven by their tests on every landing, and no input
 * (VAN-5061).
 *
 * A case says which skill it loads in its own graders: a `tool_used` grader
 * on the `Skill` tool, whose `input_match` names it. A case with no such
 * grader loads no one skill, so any skill's change runs it. Its `seed.ts`
 * says which worlds it stands on, by what it imports.
 */
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, normalize } from 'node:path';

/** The folder of the cases Claude Code's eval harness runs, each on a hub of its own. */
export const HARNESS_DIR = 'evals';
/** The folder of the worlds those cases seed their hubs from. */
const WORLDS_DIR = `${HARNESS_DIR}/worlds`;
/** The folder of Sprout's own cases, one file each. */
export const SPROUT_DIR = 'packages/hub/src/sprout/evals/cases';
/** Everything Sprout's cases share: their runner, their world, and the pin of Sprout's surface. */
const SPROUT_SHARED = ['packages/hub/src/sprout/evals/', 'scripts/sprout-eval.ts'] as const;
/** The folder of the cold reader's cases, one file each (VAN-0014 points 5 and 10). */
export const COLD_DIR = 'scripts/cold/cases';
/**
 * What the cold reader's cases read: the hub's own words, wherever they
 * are written. A page's words are the hub's code and the app's, so any
 * change to either runs them, the next day main is judged.
 */
const COLD_READS = ['packages/hub/src', 'packages/app/src', 'scripts/cold', 'scripts/cold-eval.ts', 'evals/worlds/shop.ts'] as const;
/** What every agent is told when it connects: every case runs under it. */
export const INSTRUCTIONS = 'packages/mcp/src/instructions.ts';
/** The plugin's manifest: its version belongs to the release, so a version alone is no change. */
export const MANIFEST = '.claude-plugin/plugin.json';
/** The scripts the plugin's hooks run in an agent's session, as `hooks/hooks.json` names them. */
export const HOOK_SCRIPTS = ['scripts/deck-route.sh', 'scripts/eval-reply.sh', 'scripts/key-titles.sh', 'scripts/onboard-check.sh', 'scripts/own-file.sh', 'scripts/session.sh', 'scripts/stack-check.sh', 'scripts/standard-check.sh'] as const;
/** What a hook script reads beside it: the session script's shared part, its spend reader, and the run meter. */
export const HOOK_PARTS = ['scripts/session-lib.sh', 'scripts/spend.sh', 'packages/mcp/src/run-meter.mjs'] as const;
/** The one hook script that is part of the rig: it keeps a run's replies for the graders, and does nothing outside a run. */
const RIG_HOOK = 'scripts/eval-reply.sh';
/**
 * What the evals judge: the plugin an agent loads (its skills, the wiring
 * of its hooks, its manifest and server config), the cases and their
 * worlds, and the rig that gives a run its hub. The hub's own code and the
 * app's are an input of the cold reader's cases alone, which read the words
 * they draw. A path outside these is no eval input: the scripts the hooks
 * run are held by their tests.
 */
export const INPUTS = ['skills', 'hooks', RIG_HOOK, 'evals', 'scripts/eval-hub.ts', 'scripts/eval-reply.ts', 'packages/hub/src/evals', '.claude-plugin', '.mcp.json', INSTRUCTIONS, 'packages/hub/src/sprout/evals', 'scripts/sprout-eval.ts', ...COLD_READS] as const;
/** Paths under the inputs that no case reads: each case's seed scores, and what a run writes. */
const NOT_INPUTS = [/^evals\/baseline\.json$/, /^evals\/results\//, /^evals\/\.port$/, /^packages\/(?:hub|app)\/src\/.*\.test\.tsx?$/];

/**
 * The suites that judge the hub itself, never the plugin agents load:
 * Sprout's cases and the cold reader's. The plugin carries none of what they
 * read, so a case of theirs that stays low files its work and holds nothing
 * agents load (VAN-5047, as its owner ruled on 2026-12-19).
 */
export const HUB_SUITES: readonly string[] = [SPROUT_DIR, COLD_DIR];

/** Whether a case judges what the plugin carries, so a low score holds the version agents load. */
export const judgesPlugin = (c: Pick<Case, 'dir'>): boolean => !HUB_SUITES.includes(c.dir);

/** What only the hub's own suites read: the hub's code and the app's, Sprout's cases and their runner. */
const HUB_READS = [...COLD_READS, 'packages/hub/src/sprout/evals', 'scripts/sprout-eval.ts'] as const;

/** Whether a changed path is read only by the hub's own suites, and so is no change to the plugin agents load. */
export function hubOnly(path: string): boolean {
  const under = (roots: readonly string[]): boolean => roots.some((r) => path === r || path.startsWith(`${r}/`));
  return under(HUB_READS) && !under(INPUTS.filter((i) => !HUB_READS.includes(i as (typeof HUB_READS)[number])));
}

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
  /** The files of the worlds its seed stands on, by path from the tree's root. */
  readonly worlds: readonly string[];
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

/** The files under the worlds folder a file imports, and the ones those import, by path from the tree's root. */
export function worldsOf(tree: string, file: string, seen: Set<string> = new Set()): string[] {
  if (!existsSync(join(tree, file))) return [];
  for (const m of readFileSync(join(tree, file), 'utf8').matchAll(/from\s+'(\.[^']+)'/g)) {
    const path = normalize(join(dirname(file), m[1]!));
    if (!path.startsWith(`${WORLDS_DIR}/`) || seen.has(path)) continue;
    seen.add(path);
    worldsOf(tree, path, seen);
  }
  return [...seen].sort();
}

/** Every case in a tree: the harness's, one folder each, and Sprout's and the cold reader's, one file each. */
export function casesIn(tree: string): Case[] {
  const skills = isDir(join(tree, 'skills')) ? readdirSync(join(tree, 'skills')).filter((s) => isDir(join(tree, 'skills', s))) : [];
  const cases: Case[] = [];
  if (isDir(join(tree, HARNESS_DIR)))
    for (const name of readdirSync(join(tree, HARNESS_DIR)).sort()) {
      const folder = join(tree, HARNESS_DIR, name);
      if (!isDir(folder) || !(existsSync(join(folder, 'prompt.md')) || existsSync(join(folder, 'case.yaml')))) continue;
      const graders = [...(isDir(join(folder, 'graders')) ? texts(join(folder, 'graders')) : []), ...(existsSync(join(folder, 'case.yaml')) ? [readFileSync(join(folder, 'case.yaml'), 'utf8')] : [])];
      cases.push({ name, dir: HARNESS_DIR, skills: skillsOf(graders, skills), worlds: worldsOf(tree, join(HARNESS_DIR, name, 'seed.ts')) });
    }
  if (isDir(join(tree, SPROUT_DIR)))
    for (const file of readdirSync(join(tree, SPROUT_DIR)).sort()) {
      if (file.endsWith('.ts') && file !== 'index.ts' && !file.endsWith('.test.ts')) cases.push({ name: file.slice(0, -3), dir: SPROUT_DIR, skills: [], worlds: [] });
    }
  if (isDir(join(tree, COLD_DIR)))
    for (const file of readdirSync(join(tree, COLD_DIR)).sort()) {
      if (file.endsWith('.ts') && file !== 'index.ts' && !file.endsWith('.test.ts')) cases.push({ name: file.slice(0, -3), dir: COLD_DIR, skills: [], worlds: [] });
    }
  return cases;
}

/** The cases a set of changed paths touches, in the order the cases came. */
export function pick(changed: readonly string[], cases: readonly Case[]): Case[] {
  const picked = new Set<Case>();
  const harness = cases.filter((c) => c.dir !== SPROUT_DIR && c.dir !== COLD_DIR);
  const cold = cases.filter((c) => c.dir === COLD_DIR);
  const under = (path: string, roots: readonly string[]): boolean => roots.some((r) => path === r || path.startsWith(`${r}/`));
  /** A path that only the cold reader's cases read: the hub's code and the app's, outside what the other suites read. */
  const coldOnly = (path: string): boolean => under(path, COLD_READS) && !under(path, INPUTS.filter((i) => !COLD_READS.includes(i as (typeof COLD_READS)[number])));
  const sprout = cases.filter((c) => c.dir === SPROUT_DIR);
  for (const path of changed) {
    if (!isInput(path)) continue;
    // Sprout's own cases draw no word of a page.
    if (under(path, COLD_READS) && !under(path, ['packages/hub/src/sprout/evals'])) {
      // A case's own file runs it alone; any other word the hub draws runs them all.
      const own = cold.find((c) => path === `${COLD_DIR}/${c.name}.ts`);
      for (const c of own ? [own] : path.startsWith(`${COLD_DIR}/`) && path !== `${COLD_DIR}/index.ts` ? [] : cold) picked.add(c);
      if (coldOnly(path)) continue;
    }
    const skill = /^skills\/([^/]+)\//.exec(path)?.[1];
    const inSuite = new RegExp(`^${HARNESS_DIR}/([^/]+)/`).exec(path)?.[1];
    if (skill) {
      for (const c of harness) if (c.skills === 'every' || c.skills.includes(skill)) picked.add(c);
    } else if (path.startsWith(`${SPROUT_DIR}/`) && path !== `${SPROUT_DIR}/index.ts`) {
      // A case's own file runs it alone; a file there that is no case now (one taken away) runs nothing.
      const own = sprout.find((c) => path === `${SPROUT_DIR}/${c.name}.ts`);
      if (own) picked.add(own);
    } else if (SPROUT_SHARED.some((s) => path === s || path.startsWith(s))) {
      for (const c of sprout) picked.add(c);
    } else if (inSuite && harness.some((c) => c.name === inSuite)) {
      picked.add(harness.find((c) => c.name === inSuite)!);
    } else if (path.startsWith(`${WORLDS_DIR}/`)) {
      // A world runs the cases seeded from it; a file there that no seed reads runs nothing.
      for (const c of harness) if (c.worlds.includes(path)) picked.add(c);
    } else if (inSuite) {
      // A folder there that is no case now (a case taken away) runs nothing.
    } else {
      // What every harness case shares: the rig that gives a run its hub, the wiring of the plugin's hooks, its manifest and server config.
      for (const c of harness) picked.add(c);
    }
  }
  return cases.filter((c) => picked.has(c));
}
