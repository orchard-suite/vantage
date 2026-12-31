/**
 * Takes every film and picture of the guide again, on main as it stands,
 * and lands the ones whose screen really changed (VAN-5098). A builder
 * takes the pictures of the screens its own change is about; this finds
 * the rest: a screen that moved with no page in mind, and a task that no
 * longer works. It calls no model.
 *
 *   bun scripts/picture-run.ts           take them, when main moved since the last run
 *   bun scripts/picture-run.ts --force   take them whether it moved or not
 *
 * What changed is taken a second time, on a fresh hub, and one that differs
 * from the kept one no more than its two takings differ from each other
 * keeps its file (picture-wobble.ts): the repository holds every new file
 * for good.
 *
 * It works in a tree of its own, on a branch of its own, and lands through
 * the landing line as any change does. What could not be taken keeps its
 * last picture, marks its page, and becomes one proposed work item, once.
 */
import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, join } from 'node:path';
import { fileItem } from './eval-item.ts';
import { backToKept } from './picture-wobble.ts';
import { checkoutOf } from './schedule.ts';

export const HOME = join(homedir(), '.cache', 'vantage', 'picture-run');
const BRANCH = 'guide-pictures-daily';

interface State {
  /** The commit of main the last run took them on. */
  readonly commit?: string;
  /** What could not be taken and has its work item, by its file, until it can be taken again. */
  readonly filed?: readonly string[];
}

/** What could not be taken, and why, by its file. */
export function stopped(looks: Readonly<Record<string, { readonly broke?: string }>>): Map<string, string> {
  return new Map(Object.entries(looks).flatMap(([file, l]) => (l.broke ? [[file, l.broke] as const] : [])));
}

const nameOf = (file: string): string => basename(file).replace(/\.\w+$/, '');

/** The work item for what could not be taken. */
export function stoppedItem(all: ReadonlyMap<string, string>): string {
  return [
    '---',
    'title: "Every picture in the Vantage guide shows the screen as it is today"',
    'labels:',
    '  size: S',
    `  short: ${all.size === 1 ? 'A guide picture' : `${all.size} guide pictures`} could not be taken`,
    '---',
    `The daily run could not take ${all.size === 1 ? 'one picture or film' : `${all.size} pictures or films`} of the guide. Readers still see the last good one, which may show an old screen.`,
    '',
    '## Why',
    '',
    'Either the screen changed and the list beside the guide still names what was there, or the task itself no longer works. Each one says where it stopped:',
    '',
    ...[...all].map(([file, why]) => `- \`${nameOf(file)}\`: ${why.replace(/\s+/g, ' ').slice(0, 200)}`),
    '',
    '## Done when',
    '',
    '- Each one named above is taken again.',
    '- The words beside it on its page are true of the new picture.',
    '',
    '## For the agent',
    '',
    `- \`make films ONLY="${[...all.keys()].map(nameOf).join(' ')}"\` takes only these. The screen each stopped at is beside it, as \`<name>.stopped.png\`.`,
    '',
  ].join('\n');
}

function run(cwd: string, cmd: string, ...args: string[]): number {
  console.log(`$ ${cmd} ${args.join(' ')}`);
  return spawnSync(cmd, args, { cwd, stdio: 'inherit' }).status ?? 1;
}
function must(cwd: string, cmd: string, ...args: string[]): void {
  const code = run(cwd, cmd, ...args);
  if (code !== 0) throw new Error(`${cmd} ${args.join(' ')} ended with ${code}`);
}
const said = (cwd: string, ...args: string[]): string => {
  const r = Bun.spawnSync(['git', ...args], { cwd });
  if (r.exitCode !== 0) throw new Error(`git ${args.join(' ')}: ${r.stderr.toString().trim()}`);
  return r.stdout.toString().trim();
};

async function main(force: boolean): Promise<void> {
  mkdirSync(HOME, { recursive: true });
  const book = join(HOME, 'state.json');
  const state = existsSync(book) ? (JSON.parse(readFileSync(book, 'utf8')) as State) : {};
  const repo = checkoutOf(join(import.meta.dir, '..'));
  must(repo, 'git', 'fetch', '--quiet', 'origin', '+refs/heads/main:refs/remotes/origin/main');
  const commit = said(repo, 'rev-parse', 'refs/remotes/origin/main');
  console.log(`guide pictures: ${new Date().toString()}, main is ${commit.slice(0, 8)}`);
  if (commit === state.commit && !force) return console.log('guide pictures: main has not moved since the last run');
  // The machine stays awake for as long as this process lives.
  Bun.spawn(['caffeinate', '-i', '-w', String(process.pid)]).unref();
  const tree = join(HOME, 'tree');
  // A run that died left its tree; what it took, this one takes again.
  const clear = (): void => {
    rmSync(tree, { recursive: true, force: true });
    said(repo, 'worktree', 'prune');
  };
  clear();
  must(repo, 'git', 'worktree', 'add', '--quiet', '-B', BRANCH, tree, commit);
  try {
    must(tree, 'bun', 'install', '--frozen-lockfile');
    must(tree, 'bun', 'run', 'build');
    const guide = join(tree, 'guide');
    const [was, first] = [join(HOME, 'was'), join(HOME, 'first')];
    const copy = (to: string): void => {
      rmSync(to, { recursive: true, force: true });
      for (const d of ['films', 'pictures']) cpSync(join(guide, d), join(to, d), { recursive: true });
    };
    copy(was);
    let code = run(tree, 'make', 'films');
    if (said(tree, 'status', '--porcelain', 'guide/pictures')) {
      copy(first);
      code = run(tree, 'make', 'films');
      const back = await backToKept(guide, was, first);
      console.log(`guide pictures: ${back.length} differ no more than their two takings do${back.length ? `: ${back.join(', ')}` : ''}`);
    }
    const looks = JSON.parse(readFileSync(join(tree, 'guide/films/looks.json'), 'utf8')) as Record<string, { broke?: string }>;
    const broke = stopped(looks);
    // Make ends with 2 for any error of its script, so a run that ended badly with nothing stopped is a fault of the machinery.
    if (code !== 0 && !broke.size) throw new Error('the films and pictures were not made, so nothing lands');
    must(tree, 'git', 'add', 'guide/films', 'guide/pictures');
    const files = said(tree, 'diff', '--cached', '--name-only').split('\n').filter((f) => f && !f.endsWith('looks.json'));
    if (said(tree, 'diff', '--cached', '--name-only')) {
      must(tree, 'git', 'commit', '--quiet', '-m', 'docs(vantage): take the guide pictures again', '-m', `${files.length} files show a screen that changed.\n\nFeature: guide`);
      must(tree, 'make', 'land', `BRANCH=${BRANCH}`);
    }
    console.log(`guide pictures: ${files.length} files changed, ${broke.size} could not be taken`);
    const filed = (state.filed ?? []).filter((f) => broke.has(f));
    const fresh = new Map([...broke].filter(([f]) => !filed.includes(f)));
    const kept = fresh.size > 0 && (await fileItem(tree, stoppedItem(fresh), 'guide pictures')) !== undefined;
    writeFileSync(book, `${JSON.stringify({ commit: said(tree, 'rev-parse', 'refs/remotes/origin/main'), filed: kept ? [...broke.keys()] : filed } satisfies State, null, 2)}\n`);
  } finally {
    clear();
    if (said(repo, 'branch', '--list', BRANCH)) said(repo, 'branch', '--quiet', '-D', BRANCH);
  }
}

if (import.meta.main) await main(process.argv.includes('--force'));
