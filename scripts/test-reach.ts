/**
 * Which test files a change reaches, so a landing runs those and not the
 * whole suite. GitHub runs every test on every push to main.
 *
 * A test is reached by a changed file when:
 *
 * - it is the changed file;
 * - it imports the changed file itself;
 * - it names the changed file in its text, as a test that reads a pin or a
 *   doc from disk does;
 * - `READ_BY` lists its folder as a reader of the changed file.
 *
 * Only a test's own imports count, never what those import in turn. The
 * hub's files import each other in a ring, so through the ring every hub
 * test imports every hub file, and a one-line change would reach them all.
 * Nor does a shared folder count: a folder of a hundred tests would run
 * whole for any change in it. A break no test's own imports reach shows in
 * GitHub's run, before a hub people work from takes the release (VAN-5065).
 * The harness is the one place the walk goes further: a change to a file
 * the harness is built on reaches every test that imports the harness.
 *
 * A witness test (`*.witness.test.ts`) guards a break that is costly to
 * look for and that GitHub's run of every file catches minutes after a
 * push. A landing runs one only when the change edits it or a file it
 * imports itself other than the harness.
 */
import { basename, dirname, join, normalize } from 'node:path';

/** The harness: files that hand a test something whole to drive (`testing.ts`, a `testing/` folder), and what only they are built on. */
const HARNESS = /(^|\/)(testing\.tsx?|testing\/[^/]+|scratch\.ts|db\/test-[a-z-]+\.ts)$/;

/** Changes that reach every test: what every test process is built from. */
const WHOLE = /^(bun\.lock|package\.json|bunfig\.toml|tsconfig\.json|packages\/[^/]+\/package\.json|scripts\/(test|test-[a-z]+|check)\.ts)$/;

/** Files no test names one by one, and the folders whose tests read them. An entry marked `code` holds code its readers run or read and never import: the tools a pin test lists from a running hub, or the source a test reads one file after another, for the app's look, its words, or what it imports. */
const READ_BY: readonly (readonly [RegExp, readonly string[], 'code'?])[] = [
  [/^packages\/hub\/migrations\//, ['packages/hub/src/db/', 'packages/hub/src/catalog/coverage.test.ts']],
  [/^examples\//, ['packages/layout/', 'packages/cli/', 'scripts/']],
  [/^guide\//, ['scripts/guide.test.ts', 'scripts/plain-words.test.ts']],
  [/^(docs|skills|evals|hooks)\/|^[^/]+\.md$/, ['scripts/']],
  [
    /^packages\/[^/]+\/src\//,
    ['packages/app/src/kit/one-look.test.ts', 'packages/app/src/purity.test.ts', 'packages/hub/src/tracking/feed-teller.test.ts', 'packages/hub/src/web/look.test.ts', 'packages/mcp/src/topics.test.ts', 'packages/render/src/viewport.test.ts', 'scripts/motion.test.ts', 'scripts/one-home.test.ts', 'scripts/plain-words.test.ts', 'scripts/words.test.ts'],
    'code',
  ],
  [/^packages\/mcp\/src\//, ['packages/hub/src/mcp/client-schema.test.ts', 'packages/hub/src/sprout/surface.test.ts'], 'code'],
  [/^packages\/(app|viewer)\/(src\/|page-tops\.json)|^packages\/hub\/src\/web\/|^scripts\/preview-/, ['packages/app/src/page-tops.test.ts'], 'code'],
];

/** Code the scanner reads. A declaration file holds no code, and the scanner refuses one. */
const CODE = /(?<!\.d)\.(tsx?|mts|mjs|cjs|js)$/;
const TEST = /\.test\.tsx?$/;
/** A witness test: GitHub's run of every file holds it, and a landing only when its own code changed. */
export const WITNESS = /\.witness\.test\.tsx?$/;

/** Every file's imports, as paths from the repository's root. */
export type Imports = ReadonlyMap<string, readonly string[]>;

export interface Reach {
  /** Each test file picked, with the reason for the first change that reached it. */
  readonly picked: ReadonlyMap<string, string>;
  /** Set when a change reaches every test: the change, and why. */
  readonly whole?: string;
}

/** What `reach` reads of the tree. */
export interface Tree {
  /** Every test file. */
  readonly tests: readonly string[];
  /** Every code file's own imports. */
  readonly imports: Imports;
  /** Each test file's text, for the files it names. */
  readonly text: ReadonlyMap<string, string>;
  /** The files every test process loads before its tests. */
  readonly preloads: readonly string[];
}

/** The tests `changed` reaches. */
export function reach(changed: readonly string[], tree: Tree): Reach {
  const { tests } = tree;
  const everything = changed.find((f) => WHOLE.test(f) || tree.preloads.includes(f));
  if (everything !== undefined) return { picked: new Map(tests.map((t) => [t, `${everything} builds every test process`])), whole: everything };
  const picked = new Map<string, string>();
  /** `own` is a change to the test or to a file it imports itself, other than the harness: the only changes that reach a witness test. */
  const pick = (test: string, why: string, own = false): void => {
    if (WITNESS.test(test) && !own) return;
    if (!picked.has(test)) picked.set(test, why);
  };
  const importers = reversed(tree.imports);
  for (const file of changed) {
    if (TEST.test(file)) {
      if (tests.includes(file)) pick(file, 'changed', true);
      continue;
    }
    const direct = importers.get(file) ?? [];
    for (const t of users(file, importers)) if (TEST.test(t)) pick(t, `imports ${file}`, direct.includes(t) && !HARNESS.test(file));
    for (const [files, readers, runs] of READ_BY) {
      if (!files.test(file) || (!runs && CODE.test(file))) continue;
      for (const folder of readers) for (const t of tests) if (t.startsWith(folder)) pick(t, `${folder} reads ${file}`);
    }
    if (CODE.test(file)) continue;
    const name = basename(file);
    for (const t of tests) if (tree.text.get(t)?.includes(name)) pick(t, `names ${file}`);
  }
  return { picked };
}

/** The files that import `file` themselves. From a harness file the walk goes on up through the harness, so its tests are found. */
function users(file: string, importers: ReadonlyMap<string, readonly string[]>): Set<string> {
  const seen = new Set<string>();
  const queue = [file];
  for (let at = queue.shift(); at !== undefined; at = queue.shift()) {
    for (const up of importers.get(at) ?? []) {
      if (seen.has(up)) continue;
      seen.add(up);
      if (HARNESS.test(at) && HARNESS.test(up)) queue.push(up);
    }
  }
  return seen;
}

function reversed(imports: Imports): Map<string, string[]> {
  const out = new Map<string, string[]>();
  for (const [from, tos] of imports) {
    for (const to of tos) {
      const list = out.get(to);
      if (list) list.push(from);
      else out.set(to, [from]);
    }
  }
  return out;
}

/** Reads what `reach` needs of the tree at `root`. */
export async function readTree(root: string): Promise<Tree> {
  const files = (await treeFiles(root)).filter((f) => !f.split('/').includes('node_modules'));
  const present = (await Promise.all(files.map(async (f) => ((await Bun.file(join(root, f)).exists()) ? f : undefined)))).filter((f): f is string => f !== undefined);
  const tests = present.filter((f) => TEST.test(f));
  const text = new Map(await Promise.all(tests.map(async (t) => [t, await Bun.file(join(root, t)).text()] as const)));
  const bunfig = Bun.file(join(root, 'bunfig.toml'));
  return { tests, imports: await readImports(root, present, await packageExports(root, present)), text, preloads: (await bunfig.exists()) ? preloadsOf(await bunfig.text()) : [] };
}

/** Reads every code file's imports. `exports` maps a workspace package's import names to files, as `packageExports` reads them. */
async function readImports(root: string, files: readonly string[], exports: ReadonlyMap<string, string>): Promise<Map<string, string[]>> {
  const known = new Set(files);
  const scanners = { ts: new Bun.Transpiler({ loader: 'ts' }), tsx: new Bun.Transpiler({ loader: 'tsx' }) };
  const out = new Map<string, string[]>();
  await Promise.all(
    files.filter((f) => CODE.test(f)).map(async (file) => {
      // A script's first line may name its interpreter, which the scanner does not read.
      const code = (await Bun.file(join(root, file)).text()).replace(/^#![^\n]*/, '');
      const found = (file.endsWith('x') ? scanners.tsx : scanners.ts).scanImports(code);
      const tos = new Set<string>();
      for (const { path } of found) {
        const to = path.startsWith('.') ? normalize(join(dirname(file), path)) : exports.get(path);
        if (to !== undefined && known.has(to)) tos.add(to);
      }
      out.set(file, [...tos]);
    }),
  );
  return out;
}

/** Each workspace package's import names and the files they are: `@shop/model` and `@shop/model/keys`. */
async function packageExports(root: string, files: readonly string[]): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  for (const manifest of files.filter((f) => /^packages\/[^/]+\/package\.json$/.test(f))) {
    const pkg = (await Bun.file(join(root, manifest)).json()) as { name?: string; exports?: Record<string, unknown> };
    if (!pkg.name) continue;
    for (const [sub, target] of Object.entries(pkg.exports ?? {})) {
      if (typeof target === 'string') out.set(normalize(join(pkg.name, sub)), normalize(join(dirname(manifest), target)));
    }
  }
  return out;
}

/** The files `bunfig.toml` has every test process load first. */
function preloadsOf(bunfig: string): string[] {
  const list = /^\s*preload\s*=\s*\[([^\]]*)\]/m.exec(bunfig)?.[1] ?? '';
  return [...list.matchAll(/"([^"]+)"/g)].map((m) => normalize(m[1]!));
}

/** What changed in this tree since it left `base`, with what is not committed yet; undefined when git cannot say. */
export async function changedSince(root: string, base: string): Promise<string[] | undefined> {
  const git = async (...args: string[]): Promise<string | undefined> => {
    const p = Bun.spawn(['git', ...args], { cwd: root, stdout: 'pipe', stderr: 'ignore' });
    const [out, code] = await Promise.all([new Response(p.stdout).text(), p.exited]);
    return code === 0 ? out : undefined;
  };
  const from = (await git('merge-base', 'HEAD', base))?.trim();
  if (!from) return undefined;
  const [tracked, loose] = await Promise.all([git('diff', '--name-only', '-z', from), git('ls-files', '--others', '--exclude-standard', '-z')]);
  if (tracked === undefined || loose === undefined) return undefined;
  return [...new Set(`${tracked}${loose}`.split('\0').filter(Boolean))];
}

/** Every file in the tree that git tracks or would, tests and all. */
async function treeFiles(root: string): Promise<string[]> {
  const p = Bun.spawn(['git', 'ls-files', '--cached', '--others', '--exclude-standard', '-z'], { cwd: root, stdout: 'pipe', stderr: 'ignore' });
  const out = await new Response(p.stdout).text();
  await p.exited;
  return out.split('\0').filter(Boolean);
}
