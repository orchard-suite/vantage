/**
 * An eval run (VAN-5047, VAN-5061). The evals judge the plugin agents load,
 * once a day on main, and never as part of a landing.
 *
 *   bun scripts/eval-run.ts --main              start a run of main as it stands, and return at once; the daily schedule runs this
 *   bun scripts/eval-run.ts --after <commit> <git dir>   that run, in a tree of the commit it judges
 *   bun scripts/eval-run.ts [--all] [case ...]  by hand: judge what this tree changed; it moves nothing
 *
 * A run judges main with main's own code: the checkout that starts it only
 * exports the tree and starts the run in it. Whoever landed, and however,
 * the next run judges all that landed since the last pass, once
 * (eval-schedule.ts installs the schedule). The run waits
 * for its turn (one judge works on a machine at a time), reads which eval
 * inputs changed since the last commit that passed, and picks the cases
 * that change touches (eval-pick.ts). Nothing picked passes with no model
 * call. A pass moves `passed`. A case of the plugin that stays low holds
 * it, and
 * proposes one work item to the roadmap vantage.yaml names: the run works
 * by itself, so the hub takes its work only as a proposal (VAN-3201). A fault of the machinery
 * changes nothing: the run exits 75, and the next run judges the same
 * change. A case of the hub's own (its pages, Sprout) that stays low holds
 * nothing agents load, since the plugin carries none of it: it proposes
 * one work item of its own, kept while it stays low, and `passed` moves.
 *
 * Agents load the branch `evaluated`. After a run it moves, forward only,
 * to the newest release whose plugin inputs are the ones that passed. The
 * release that carries a landing is cut after the landing, so a run that
 * passed waits a while for it.
 *
 * What a machine knows lives outside every tree, in
 * ~/.cache/vantage/eval-run: state.json (the commit that passed, and what
 * holds), runs/ (one record a run: its cases, scores, time, and cost),
 * logs/, and reports/.
 */
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, openSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { build, Fault, FAULT_EXIT, historyOf, judged, keepReports, oneAtATime, ownScores, recorded, SCORES, suiteIn, table, treeCopy, type Baseline, type Judged, type Take, type Verdict } from './eval-gate.ts';
import { casesIn, hubOnly, isInput, judgesPlugin, pick, INPUTS, MANIFEST, type Case } from './eval-pick.ts';

/** What a run of main passes its tree, so a run an older checkout's landing starts is told apart and judges nothing (VAN-5061). */
export const OF_MAIN = 'of-main';
/** The branch agents load the plugin from. */
export const BRANCH = 'evaluated';
/** How long a run that passed waits for the release that carries it, and how often it looks. */
const RELEASE_WAIT_MS = 15 * 60_000;
const RELEASE_POLL_MS = 30_000;

/** A git store, and the remote the plugin's branches live on. */
export interface Repo {
  readonly dir: string;
  readonly remote: string;
}

/** Runs git in the store itself: a run outlives the tree it started in. */
const spawnGit = (repo: Repo, args: readonly string[]) => Bun.spawnSync(['git', ...args], { cwd: repo.dir, stdout: 'pipe', stderr: 'pipe' });

function git(repo: Repo, ...args: string[]): string {
  const run = spawnGit(repo, args);
  if (run.exitCode !== 0) throw new Error(`git ${args.join(' ')} failed: ${run.stderr.toString().trim()}`);
  return run.stdout.toString().trim();
}

const lines = (text: string): string[] => text.split('\n').filter(Boolean);
const short = (commit: string): string => commit.slice(0, 8);

/** A file as a commit holds it, when it does. */
function shown(repo: Repo, commit: string, path: string): string | undefined {
  const run = spawnGit(repo, ['show', `${commit}:${path}`]);
  return run.exitCode === 0 ? run.stdout.toString() : undefined;
}

/** The manifest with its version left out: the version is the release's, and no eval input. */
const unversioned = (text: string | undefined): string | undefined => text?.replace(/"version":\s*"[^"]*"/, '');

/** The eval inputs that differ between two commits. */
export function changedInputs(repo: Repo, from: string, to: string): string[] {
  const names = lines(git(repo, 'diff', '--name-only', from, to, '--', ...INPUTS)).filter(isInput);
  return names.filter((n) => n !== MANIFEST || unversioned(shown(repo, from, n)) !== unversioned(shown(repo, to, n)));
}

/** The eval inputs between two commits that the plugin carries: a change only the hub's own suites read is none of the plugin's. */
export const pluginInputs = (repo: Repo, from: string, to: string): string[] => changedInputs(repo, from, to).filter((p) => !hubOnly(p));

/** The eval inputs a checkout changed since a commit: what it committed, what it has not, and files git does not track yet. */
export function changedInTree(root: string, base: string): string[] {
  const repo = { dir: root, remote: 'origin' };
  const names = new Set([...lines(git(repo, 'diff', '--name-only', base, '--', ...INPUTS)), ...lines(git(repo, 'ls-files', '--others', '--exclude-standard', '--', ...INPUTS))]);
  const manifest = existsSync(join(root, MANIFEST)) ? readFileSync(join(root, MANIFEST), 'utf8') : undefined;
  return [...names].filter(isInput).filter((n) => n !== MANIFEST || unversioned(shown(repo, base, n)) !== unversioned(manifest));
}

/** What holds the branch: the commit a case fell at, the cases, and the proposal sent for it. */
export interface Held {
  readonly commit: string;
  readonly cases: readonly string[];
  readonly item?: string;
}

/** What a machine knows between runs: the newest commit whose eval inputs passed, what holds, and the hub's own cases that stay low. */
export interface State {
  readonly passed?: string;
  readonly held?: Held;
  /** The hub's own cases that stayed low, and the item proposed for them: they hold nothing agents load. */
  readonly hub?: Omit<Held, 'commit'> & { readonly commit: string };
}

/** One run's bill: what it judged, how each case scored, and what it took. */
export interface RunRecord {
  readonly at: string;
  /** `main`: a run of main, as the daily schedule starts one. */
  readonly by: 'main' | 'hand';
  readonly commit: string;
  /** The commit the change was read against; none on a machine's first run, which judges every case. */
  readonly base?: string;
  readonly changed: readonly string[];
  readonly picked: readonly string[];
  readonly verdicts: readonly Verdict[];
  /** `nothing`: no case to judge. `held`: a case stayed low, now or at an earlier run whose change still stands. */
  readonly outcome: 'nothing' | 'passed' | 'held' | 'fault';
  readonly faults?: readonly string[];
  readonly seconds: number;
  /** What the model calls cost at list price. */
  readonly usd: number;
}

export const HOME = process.env['VANTAGE_EVAL_RUN_HOME'] ?? join(homedir(), '.cache', 'vantage', 'eval-run');

/** A time as a file name. */
const stamp = (at: Date): string => at.toISOString().replace(/[:.]/g, '-');

export function readState(home: string): State {
  try {
    return JSON.parse(readFileSync(join(home, 'state.json'), 'utf8')) as State;
  } catch {
    return {};
  }
}

function writeState(home: string, state: State): void {
  mkdirSync(home, { recursive: true });
  writeFileSync(join(home, 'state.json'), `${JSON.stringify(state, null, 2)}\n`);
}

function keepRecord(home: string, record: RunRecord): void {
  mkdirSync(join(home, 'runs'), { recursive: true });
  writeFileSync(join(home, 'runs', `${stamp(new Date(record.at))}.json`), `${JSON.stringify(record, null, 2)}\n`);
}

/** Where a run's reports are kept. */
const reportsOf = (home: string, at: Date): string => join(home, 'reports', stamp(at));

/** What a run needs from outside itself. */
export interface Deps {
  readonly repo: Repo;
  readonly home: string;
  /** Runs the picked cases in the tree, judges each, and keeps the reports in a folder; throws a Fault when the machinery stopped it. */
  readonly judge: (tree: string, picked: readonly Case[], reports: string) => Judged;
  /** Proposes the work item of a held version, and answers the proposal's address where a hub took it. */
  readonly file: (text: string) => Promise<string | undefined>;
  readonly now?: () => Date;
}

/**
 * The held item's title: what is true when it is done, and for whom, in
 * words a person new to the program reads at once. The cases' names and
 * scores are in its body: a title made of them is refused by the hub.
 */
export const HELD_TITLE = 'People using Vantage in Claude Code get its newest version again';

/** The title of the item the hub's own low cases file: what is true for people when it is done. */
export const HUB_TITLE = 'Every Vantage page tells a person back from a month away what waits on them';

/** The work item the hub's own low cases file: what fell, and what done looks like. It holds no plugin version. */
export function hubItem(commit: string, failed: readonly Verdict[], reports: string): string {
  return [
    '---',
    `title: "${HUB_TITLE}"`,
    'labels:',
    '  size: S',
    `  short: Hub cases fell at ${short(commit)}`,
    '  horizon: next',
    '---',
    `An eval run of main found ${failed.length === 1 ? 'a case' : `${failed.length} cases`} of the hub's own below ${failed.length === 1 ? 'its' : 'their'} bar. The plugin agents load carries none of what ${failed.length === 1 ? 'it reads' : 'they read'}, so ${failed.length === 1 ? 'it holds' : 'they hold'} no version: the hub's pages or Sprout fall short of VAN-0014 until this is fixed.`,
    '',
    '## Why',
    '',
    `The run judged commit \`${short(commit)}\`. Each case here stayed low after a second look:`,
    '',
    ...failed.map((v) => `- \`${v.name}\` scored ${v.score === undefined ? 'nothing' : v.score.toFixed(2)} over ${v.runs} ${v.runs === 1 ? 'run' : 'runs'}. Its bar is ${v.bar.toFixed(2)}.`),
    '',
    `The reports of the run are on the machine that ran it, in \`${reports}\`.`,
    '',
    '## Done when',
    '',
    '- Each case named above scores at or over its bar on an eval run.',
    '',
    '## For the agent',
    '',
    '- VAN-0014 says what a page owes its reader; VAN-5047 says a hub case holds no plugin version.',
    '- `bun scripts/eval-run.ts <case>` judges one case by hand.',
    '',
  ].join('\n');
}

/** The work item a held version files: what fell, at which change, and what done looks like. */
export function heldItem(commit: string, base: string | undefined, changed: readonly string[], failed: readonly Verdict[], reports: string): string {
  const names = failed.map((v) => v.name);
  const title = HELD_TITLE;
  const listed = changed.slice(0, 20).map((p) => `- \`${p}\``);
  return [
    '---',
    `title: "${title}"`,
    'labels:',
    '  size: S',
    `  short: Evals fell at ${short(commit)}`,
    '  horizon: next',
    '---',
    `An eval run of main found ${names.length === 1 ? 'a case' : `${names.length} cases`} below ${names.length === 1 ? 'its' : 'their'} own recent scores. Agents stay on the last plugin version that passed until this is fixed.`,
    '',
    '## Why',
    '',
    `The run judged commit \`${short(commit)}\`${base ? ` against \`${short(base)}\`, the last commit that passed` : ''}. Each case here stayed low after a second look:`,
    '',
    ...failed.map((v) => `- \`${v.name}\` scored ${v.score === undefined ? 'nothing' : v.score.toFixed(2)} over ${v.runs} ${v.runs === 1 ? 'run' : 'runs'}. Its bar is ${v.bar.toFixed(2)}.`),
    '',
    'The eval inputs that changed:',
    '',
    ...(listed.length ? listed : ['- Every input: this was the first run on its machine.']),
    ...(changed.length > listed.length ? [`- And ${changed.length - listed.length} more.`] : []),
    '',
    `The reports of the run are on the machine that ran it, in \`${reports}\`.`,
    '',
    '## Done when',
    '',
    '- Each case named above scores at or over its bar on an eval run.',
    `- The branch \`${BRANCH}\` moves past \`${short(commit)}\`.`,
    '',
    '## For the agent',
    '',
    '- VAN-5047 and VAN-5061 say how an eval run holds a version; VAN-5014 says how a case is judged.',
    '- `bun scripts/eval-run.ts <case>` judges one case by hand.',
    '',
  ].join('\n');
}

/** Whether one commit is another, or came before it. */
function within(repo: Repo, commit: string, later: string | undefined): boolean {
  return later !== undefined && spawnGit(repo, ['merge-base', '--is-ancestor', commit, later]).exitCode === 0;
}

/**
 * Judges one commit of main in its own tree, and moves what the machine
 * knows: a pass moves `passed`, a low case holds. Answers the run's record,
 * or nothing when an earlier run judged this commit already.
 */
export async function runAfter(tree: string, commit: string, deps: Deps): Promise<RunRecord | undefined> {
  const { repo, home } = deps;
  const now = deps.now ?? (() => new Date());
  const state = readState(home);
  if (within(repo, commit, state.passed) || within(repo, commit, state.held?.commit)) return undefined;
  const started = now();
  const changed = state.passed ? changedInputs(repo, state.passed, commit) : [];
  const all = casesIn(tree);
  const record = (rest: Pick<RunRecord, 'picked' | 'verdicts' | 'outcome' | 'usd'> & { readonly faults?: readonly string[] }): RunRecord => {
    const kept: RunRecord = { at: started.toISOString(), by: 'main', commit, ...(state.passed ? { base: state.passed } : {}), changed, ...rest, seconds: Math.round((now().getTime() - started.getTime()) / 1000) };
    keepRecord(home, kept);
    return kept;
  };
  // What held still holds while the inputs stand as they did when the case fell: no run judges the same change twice.
  // Only a change to what the plugin carries can free it: a change the hub's own suites alone read waits until it is.
  if (state.held && !pluginInputs(repo, state.held.commit, commit).length) return record({ picked: [], verdicts: [], outcome: 'held', usd: 0 });
  const picked = state.passed ? pick(changed, all) : all;
  const hubKept = state.hub ? { hub: state.hub } : {};
  if (!picked.length) {
    writeState(home, { passed: commit, ...hubKept });
    return record({ picked: [], verdicts: [], outcome: 'nothing', usd: 0 });
  }
  const names = picked.map((c) => c.name);
  let result: Judged;
  try {
    result = deps.judge(tree, picked, reportsOf(home, started));
  } catch (e) {
    if (!(e instanceof Fault)) throw e;
    return record({ picked: names, verdicts: [], outcome: 'fault', faults: e.faults, usd: 0 });
  }
  const ofHub = new Set(picked.filter((c) => !judgesPlugin(c)).map((c) => c.name));
  const low = result.verdicts.filter((v) => !v.ok);
  const failed = low.filter((v) => !ofHub.has(v.name));
  const hubLow = low.filter((v) => ofHub.has(v.name));
  // A hub case still low keeps its item; one judged again and passed leaves it; one not judged this time stays as it was.
  const stillLow = [...new Set([...(state.hub?.cases ?? []).filter((n) => !ofHub.has(n)), ...hubLow.map((v) => v.name)])];
  const hubItemAt = hubLow.length ? (state.hub?.item ?? (await deps.file(hubItem(commit, hubLow, reportsOf(home, started).replace(homedir(), '~'))))) : state.hub?.item;
  const hub = stillLow.length ? { hub: { commit: hubLow.length ? commit : state.hub!.commit, cases: stillLow, ...(hubItemAt ? { item: hubItemAt } : {}) } } : {};
  if (!failed.length) {
    writeState(home, { passed: commit, ...hub });
    return record({ picked: names, verdicts: result.verdicts, outcome: 'passed', usd: result.usd });
  }
  const item = state.held?.item ?? (await deps.file(heldItem(commit, state.passed, changed, failed, reportsOf(home, started).replace(homedir(), '~'))));
  writeState(home, { ...(state.passed ? { passed: state.passed } : {}), held: { commit, cases: failed.map((v) => v.name), ...(item ? { item } : {}) }, ...hub });
  return record({ picked: names, verdicts: result.verdicts, outcome: 'held', usd: result.usd });
}

/** The commit a branch of the remote points at, read from the remote itself. */
function remoteBranch(repo: Repo, branch: string): string | undefined {
  return git(repo, 'ls-remote', repo.remote, `refs/heads/${branch}`).split(/\s+/)[0] || undefined;
}

/**
 * Moves the branch agents load to the newest release whose plugin inputs
 * are the ones that passed, forward only, and answers the release it moved
 * to. A release that changed no eval input of the plugin's since the pass
 * moves it with no run: the hub's own code is no part of what agents load.
 */
export function promote(repo: Repo, passed: string): string | undefined {
  const at = remoteBranch(repo, BRANCH);
  const newer = lines(git(repo, 'tag', '--list', 'v*', '--sort=-version:refname', '--merged', `refs/remotes/${repo.remote}/main`, ...(at ? ['--no-merged', at] : []))).slice(0, 30);
  const tag = newer.find((t) => !pluginInputs(repo, t, passed).length);
  if (!tag) return undefined;
  git(repo, 'push', '--quiet', repo.remote, `${tag}^{commit}:refs/heads/${BRANCH}`);
  return tag;
}

/** Brings the remote's main and its release tags into the store. */
function fetch(repo: Repo): void {
  git(repo, 'fetch', '--quiet', '--tags', repo.remote, `+refs/heads/main:refs/remotes/${repo.remote}/main`);
}

const mainOf = (repo: Repo): string => git(repo, 'rev-parse', `refs/remotes/${repo.remote}/main`);

/** The file in a run's tree that names the process the tree is for. */
const RUN_PID = '.eval-run-pid';

/** Whether a process is running. */
function alive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return (e as NodeJS.ErrnoException).code === 'EPERM';
  }
}

/**
 * Where runs keep their trees: under the run's home, never the system's
 * temporary folder. macOS empties that folder of files more than three
 * days old each night at 3:35, and a tree's packages, cloned from bun's
 * cache, keep their old dates, so a run of 3:00 lost them midway. A run
 * removes its own tree as it ends; a tree whose process is gone is one a
 * run left as it died, and goes as the next run starts.
 */
export function runTrees(home: string): string {
  const trees = join(home, 'trees');
  mkdirSync(trees, { recursive: true });
  for (const name of readdirSync(trees)) {
    const pid = Number(existsSync(join(trees, name, RUN_PID)) ? readFileSync(join(trees, name, RUN_PID), 'utf8') : NaN);
    if (!alive(pid)) rmSync(join(trees, name), { recursive: true, force: true });
  }
  return trees;
}

/** Starts a run of one commit of main in a tree of its own, apart from this process, and answers its log. */
export function start(repo: Repo, commit: string, home: string): string {
  const tree = mkdtempSync(join(runTrees(home), 'run-'));
  // Held for this process until the run's own takes it, so no other start takes the tree for one left behind.
  writeFileSync(join(tree, RUN_PID), String(process.pid));
  const exported = Bun.spawnSync(['sh', '-c', 'git -C "$0" archive "$1" | tar -x -C "$2"', repo.dir, commit, tree]);
  if (exported.exitCode !== 0) throw new Error(`could not export ${short(commit)}: ${exported.stderr.toString().trim()}`);
  const log = join(home, 'logs', `${stamp(new Date())}-${short(commit)}.log`);
  mkdirSync(dirname(log), { recursive: true });
  const out = openSync(log, 'a');
  // The tree is bare: it gets its packages before the run's own code loads.
  const run = spawn('sh', ['-c', 'bun install --frozen-lockfile && exec bun scripts/eval-run.ts --after "$0" "$1" "$2"', commit, repo.dir, OF_MAIN], { cwd: tree, detached: true, stdio: ['ignore', out, out] });
  // The shell becomes the run (exec), so its process is the run's for as long as the tree is in use.
  if (run.pid) writeFileSync(join(tree, RUN_PID), String(run.pid));
  run.unref();
  return log;
}

/** The cases a run takes of each suite: every case of a suite when all of them were picked. */
function takesOf(picked: readonly Case[], all: readonly Case[]): Take[] {
  return [...new Set(picked.map((c) => c.dir))].map((dir) => {
    const mine = picked.filter((c) => c.dir === dir).map((c) => c.name);
    return mine.length === all.filter((c) => c.dir === dir).length ? { suite: suiteIn(dir) } : { suite: suiteIn(dir), cases: mine };
  });
}

/** Judges the picked cases in a built tree against this machine's scores, keeps the reports, and on a pass keeps the scores. */
function judgeTree(tree: string, picked: readonly Case[], reports: string): Judged {
  const baseline = historyOf(JSON.parse(readFileSync(join(tree, 'evals', 'baseline.json'), 'utf8')) as Baseline, ownScores());
  try {
    const result = judged(tree, takesOf(picked, casesIn(tree)), baseline);
    console.log(`\n${table(result.verdicts)}\n`);
    // The plugin passed when every case of its own did; a hub case that stayed low keeps no score, and holds nothing.
    const ofHub = new Set(picked.filter((c) => !judgesPlugin(c)).map((c) => c.name));
    if (result.verdicts.every((v) => v.ok || ofHub.has(v.name))) {
      mkdirSync(dirname(SCORES), { recursive: true });
      writeFileSync(SCORES, `${JSON.stringify(recorded(baseline, result.verdicts.filter((v) => v.ok)), null, 2)}\n`);
    }
    return result;
  } finally {
    keepReports(tree, reports);
  }
}

/**
 * The proposal that carries an item to a roadmap: one change that creates
 * it, with the item's title, labels, and body, which the roadmap's owner
 * accepts in one press (guide#delegations-and-proposals).
 */
export function proposalOf(roadmap: string, item: string): string {
  const m = /^---\n([\s\S]*?)\n---\n([\s\S]*)$/.exec(item);
  if (!m) throw new Error('a held item opens with its front matter');
  const head = Bun.YAML.parse(m[1]!) as { title: string; labels: Record<string, string> };
  const body = m[2]!.trim();
  const reason = body.split('\n\n')[0]!;
  // JSON is YAML, and holds a body of many lines with nothing to escape by hand.
  const block = JSON.stringify({ reason, changes: [{ id: 'a', do: 'create', kind: roadmap, title: head.title, labels: head.labels, body }] }, null, 2);
  return ['---', `title: ${JSON.stringify(head.title)}`, '---', reason, '', '```proposal', block, '```', ''].join('\n');
}

/** Proposes a work item to the roadmap the tree's vantage.yaml names, in its space's proposals, through the hub this machine is signed in to. */
async function fileItem(tree: string, text: string): Promise<string | undefined> {
  const { readHubLink } = await import('../packages/mcp/src/hub.ts');
  const { restOf, textApiOf } = await import('../packages/mcp/src/hub-http.ts');
  const { RUN_HEADER } = await import('../packages/mcp/src/bridge.ts');
  const roadmap = /^roadmap:\s*(\S+)/m.exec(readFileSync(join(tree, 'vantage.yaml'), 'utf8'))?.[1];
  const link = readHubLink();
  if (!roadmap || !link) {
    console.log('eval run: no hub is linked here, so no work item was proposed');
    return undefined;
  }
  const address = `${roadmap.split("/")[0]}/work/proposals`;
  // A run of its own: with none, every script on this machine's sign-in shares one run, and carries whatever mark another left on it.
  const run = { [RUN_HEADER]: `eval-run:${Date.now()}` };
  const [result] = await textApiOf(restOf(link, globalThis.fetch, run)).write({ writes: [{ address, text: proposalOf(roadmap, text) }] });
  console.log(`eval run: ${result?.status ?? 'no answer'} ${result?.address ?? ''} ${result?.message ?? ''}`);
  return result?.status === 'created' || result?.status === 'saved' ? result.address : undefined;
}

const say = (record: RunRecord): string =>
  ({
    nothing: `no eval input a case reads changed; ${short(record.commit)} passes with no run`,
    passed: `${record.picked.length} ${record.picked.length === 1 ? 'case' : 'cases'} judged at ${short(record.commit)} in ${record.seconds} s, for $${record.usd.toFixed(2)}; the plugin passed${record.verdicts.some((v) => !v.ok) ? `, and the hub's ${record.verdicts.filter((v) => !v.ok).map((v) => v.name).join(', ')} stayed low` : ''}`,
    held: record.picked.length ? `${record.verdicts.filter((v) => !v.ok).map((v) => v.name).join(', ')} stayed low at ${short(record.commit)}; the branch ${BRANCH} holds` : `the branch ${BRANCH} still holds: the eval inputs stand as they did when a case fell`,
    fault: `the machinery stopped the run, and nothing was judged: ${(record.faults ?? []).join('; ')}`,
  })[record.outcome];

/** A run of main: waits for its turn, judges its commit, then moves the branch agents load. */
async function after(commit: string, gitDir: string): Promise<number> {
  const repo: Repo = { dir: gitDir, remote: 'origin' };
  const tree = process.cwd();
  let record: RunRecord | undefined;
  try {
    record = await oneAtATime(async () => {
      fetch(repo);
      const state = readState(HOME);
      // On a machine that never ran one, what agents load now is what passed.
      if (!state.passed && !state.held) {
        const at = remoteBranch(repo, BRANCH);
        if (at) writeState(HOME, { passed: at });
      }
      const head = mainOf(repo);
      if (head !== commit && changedInputs(repo, commit, head).length) {
        // A waiting run covers all that landed since: main's own run judges this commit too.
        console.log(`eval run: main moved its eval inputs past ${short(commit)}; a run of ${short(head)} judges both. Its log is ${start(repo, head, HOME)}`);
        return undefined;
      }
      const judgedMain = await runAfter(tree, commit, {
        repo,
        home: HOME,
        judge: (t, picked, reports) => {
          build(t);
          return judgeTree(t, picked, reports);
        },
        file: (text) => fileItem(tree, text),
      });
      // The day's cards from agents are read on the same turn (VAN-0014 point 5); a fault there is never the run's.
      await (await import('./cold-cards.ts')).readDayCards().catch((e: unknown) => console.log(`eval run: the day's cards were not read: ${e instanceof Error ? e.message : String(e)}`));
      return judgedMain;
    });
  } finally {
    // What is left to do needs no tree, and nothing may run from a folder that is gone.
    process.chdir(gitDir);
    rmSync(tree, { recursive: true, force: true });
  }
  console.log(record ? `eval run: ${say(record)}` : `eval run: nothing to do for ${short(commit)}`);
  const moved = (): void => {
    const passed = readState(HOME).passed;
    const tag = passed ? promote(repo, passed) : undefined;
    if (tag) console.log(`eval run: the branch ${BRANCH} moved to ${tag}`);
  };
  moved();
  // The release that carries a commit is cut after it lands: a commit that just passed waits for its tag.
  const released = (): boolean => git(repo, 'tag', '--list', 'v*', '--contains', commit) !== '';
  if (record && (record.outcome === 'passed' || record.outcome === 'nothing')) {
    for (const until = Date.now() + RELEASE_WAIT_MS; !released() && Date.now() < until; ) {
      await Bun.sleep(RELEASE_POLL_MS);
      fetch(repo);
      if (released()) moved();
    }
  }
  return record?.outcome === 'fault' ? FAULT_EXIT : record?.outcome === 'held' ? 1 : 0;
}

/** A run an older checkout's landing started: a landing starts no eval run, and the daily run judges what it landed. */
function fromLanding(gitDir: string): number {
  // The run's tree is where it started; nothing may run from a folder that is gone.
  const tree = process.cwd();
  process.chdir(gitDir);
  rmSync(tree, { recursive: true, force: true });
  console.log('eval run: a landing starts no eval run (VAN-5061); the daily run of main judges what it landed');
  return 0;
}

/** Starts a run of main as it stands now, and returns: what the daily schedule runs. */
function ofMain(root: string): number {
  const repo: Repo = { dir: git({ dir: root, remote: 'origin' }, 'rev-parse', '--path-format=absolute', '--git-common-dir'), remote: 'origin' };
  fetch(repo);
  const commit = mainOf(repo);
  console.log(`evals: a run of ${short(commit)} started (VAN-5061). Its log is ${start(repo, commit, HOME)}`);
  return 0;
}

/** By hand: judges what this checkout changed since it left main, or the cases named, or all of them. It moves nothing. */
async function hand(root: string, argv: readonly string[]): Promise<number> {
  const all = casesIn(root);
  const named = argv.filter((a) => !a.startsWith('--'));
  const unknown = named.filter((n) => !all.some((c) => c.name === n));
  if (unknown.length) throw new Error(`no eval case is named ${unknown.join(', ')}`);
  const base = git({ dir: root, remote: 'origin' }, 'merge-base', 'HEAD', 'origin/main');
  const changed = named.length || argv.includes('--all') ? [] : changedInTree(root, base);
  const picked = named.length ? all.filter((c) => named.includes(c.name)) : argv.includes('--all') ? all : pick(changed, all);
  if (!picked.length) {
    console.log('evals: no skill, eval, or Sprout surface changed since this tree left origin/main; name a case, or pass --all');
    return 0;
  }
  const started = new Date();
  const names = picked.map((c) => c.name);
  console.log(`evals: judging ${names.join(', ')}`);
  const rest = await oneAtATime((): Pick<RunRecord, 'verdicts' | 'outcome' | 'usd'> & { readonly faults?: readonly string[] } => {
    try {
      const result = judgeTree(treeCopy(root), picked, reportsOf(HOME, started));
      return { verdicts: result.verdicts, outcome: result.verdicts.every((v) => v.ok) ? 'passed' : 'held', usd: result.usd };
    } catch (e) {
      if (!(e instanceof Fault)) throw e;
      return { verdicts: [], outcome: 'fault', faults: e.faults, usd: 0 };
    }
  });
  const record: RunRecord = { at: started.toISOString(), by: 'hand', commit: git({ dir: root, remote: 'origin' }, 'rev-parse', 'HEAD'), base, changed, picked: names, ...rest, seconds: Math.round((Date.now() - started.getTime()) / 1000) };
  keepRecord(HOME, record);
  console.log(record.outcome === 'passed' ? `evals: passed in ${record.seconds} s, for $${record.usd.toFixed(2)}; ${SCORES} now holds these scores` : record.outcome === 'fault' ? `evals: ${say(record)}` : `evals: ${record.verdicts.filter((v) => !v.ok).map((v) => v.name).join(', ')} stayed low`);
  console.log(`evals: the reports are in ${reportsOf(HOME, started)}`);
  return record.outcome === 'passed' ? 0 : record.outcome === 'fault' ? FAULT_EXIT : 1;
}

if (import.meta.main) {
  const argv = process.argv.slice(2);
  const root = join(import.meta.dir, '..');
  const code = argv[0] === '--main' ? ofMain(root) : argv[0] === '--after' ? (argv[3] === OF_MAIN ? await after(argv[1]!, argv[2]!) : fromLanding(argv[2]!)) : await hand(root, argv);
  process.exit(code);
}
