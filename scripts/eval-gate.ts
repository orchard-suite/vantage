/**
 * The eval gate's judge (VAN-5014): it runs eval cases and says which fell
 * clearly below their own recent scores. A case scoring under its baseline
 * less a margin, or under a floor, runs again, and fails only if the score
 * of every run it finished stays low. A run the harness threw out counts as
 * none. An eval run (scripts/eval-run.ts) calls it on its daily run of main, or by
 * hand, and never a landing itself (VAN-5047).
 *
 * A fault of the machinery is never a score. A run stopped by the Claude
 * usage limit, an overloaded or failed API call, a process that could not
 * start, a hub the eval hub could not seed, or a grader whose judge call
 * threw counts as none, and its case runs again. A fault of a plugin
 * case on that second look, a plugin suite cut short, or a case of any
 * suite that never loaded, stops the judge before it judges anything: no
 * case fails and no score is kept. A case of
 * the hub's own (Sprout's, the cold reader's) holds nothing agents load, so
 * its fault never stops the judge, even a crash of its whole suite: a case
 * of its that finished no run is not judged, and the rest are. A judge that
 * stops still says what its runs cost.
 *
 * Two suites, and no stand-in hub in either. Each run of a case in evals/
 * gets a real hub of its own from the eval hub (scripts/eval-hub.ts), which
 * the judge starts for the suite and which seeds it from the case's
 * `seed.ts`: the plugin's own MCP server talks to it, so a tool call costs
 * no model call and answers as a hub does. Every reply the run's person
 * would read is kept in a file its graders judge (`REPLY_FILE`).
 * Sprout's own cases (packages/hub/src/sprout/evals/cases) run Sprout itself
 * (VAN-5042 point 21): its runner (scripts/sprout-eval.ts) starts the real
 * engine on a hub in memory for each run.
 *
 * The suites run in a tree of their own, never a checkout: the harness walks
 * the whole plugin folder and refuses a large one, and a checkout can hold
 * other sessions' worktrees. A run of some cases keeps only those in it.
 *
 * One judge runs on a machine at a time. A second waits for the first to
 * end, so two runs never share the machine's processors and its model
 * limits, and no score is judged under another run's load. The lock is a
 * pool of one place (`test-slots.ts`); a judge that dies frees it.
 */
import { cpSync, existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { EVAL_HUB_PORT_ENV, EVAL_HUB_PORT_FILE, LOST_PATH, REPLY_FILE } from './eval-names.ts';
import { Slots } from './test-slots.ts';
// A run error that the machinery raised, not the skill under test: one pattern for every suite.
import { MACHINERY } from '../packages/hub/src/sprout/evals/case.ts';

/** How far under its baseline a case may score before it is checked again. */
export const MARGIN = 0.2;
/** The score no case may stay under, whatever its history. */
export const FLOOR = 0.5;
/** How many passing scores a case keeps. */
export const KEEP = 5;
/** How many runs a case gets at first, and again when it looks low. */
export const RUNS = 3;
/** The exit status of a run stopped by a fault (EX_TEMPFAIL): it can start again as it is. */
export const FAULT_EXIT = 75;
/** Names, to the plugin's Stop hook in a run, the file that keeps every reply the run's person would read. */
const EVAL_REPLY_ENV = 'EVAL_REPLY';
/** How the harness marks a grader that never reached a verdict. */
const THREW = 'grader threw:';
/** The harness's word for a scaffold that failed: the eval hub was down, or could not seed the case's hub. */
const UNSEEDED = /^scaffold failed/;

/** Each case's recent passing scores, oldest first. */
export type Baseline = Readonly<Record<string, readonly number[]>>;

/** The scores of the runs a case finished; a run the harness threw out is not one. */
export interface CaseRuns {
  readonly name: string;
  readonly scores: readonly number[];
}

/** One case as the gate judged it. */
export interface Verdict {
  readonly name: string;
  /** The mean of its finished runs; none when no run finished. */
  readonly score: number | undefined;
  readonly runs: number;
  readonly bar: number;
  readonly ok: boolean;
}

interface Grader {
  readonly name: string;
  readonly explanation: string;
}

interface Run {
  readonly score: number;
  readonly judgeCostUsd?: number;
  readonly error?: string | null;
  readonly graders?: readonly Grader[];
}

interface Aggregate {
  readonly costUsd?: number;
  readonly partial?: boolean;
  readonly partialReason?: string;
  readonly cases: readonly { readonly name: string; readonly arms: { readonly with: readonly Run[] } }[];
}

const mean = (xs: readonly number[]): number | undefined => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : undefined);
const round = (x: number): number => Math.round(x * 100) / 100;

/** A run the machinery broke: its case, and what broke it. */
export interface RunFault {
  readonly name: string;
  readonly why: string;
}

/** What a suite answered: each case's finished runs, and the runs the machinery broke. */
export interface Outcome {
  readonly runs: readonly CaseRuns[];
  readonly faults: readonly RunFault[];
  /** What the runs cost at list price, agent and judge together. */
  readonly usd?: number;
}

/** What a harness result cost: its agent runs, and the judge calls its graders made. */
export function costOf(result: Aggregate): number {
  return (result.costUsd ?? 0) + result.cases.reduce((sum, c) => sum + c.arms.with.reduce((s, r) => s + (r.judgeCostUsd ?? 0), 0), 0);
}

const unjudged = (r: Run): boolean => (r.graders ?? []).some((g) => g.explanation.startsWith(THREW));

/** Each case's finished runs, from the harness's result: a run thrown out, or one a grader never judged, is none. */
export function runsOf(result: Aggregate): CaseRuns[] {
  return result.cases.map((c) => ({ name: c.name, scores: c.arms.with.filter((r) => !r.error && !unjudged(r)).map((r) => r.score) }));
}

/** Each run the machinery broke in the harness's result: none when every run was judged. */
export function faultsOf(result: Aggregate): RunFault[] {
  const faults: RunFault[] = [];
  for (const c of result.cases)
    c.arms.with.forEach((r, i) => {
      if (r.error && (MACHINERY.test(r.error) || UNSEEDED.test(r.error))) faults.push({ name: c.name, why: `run ${i + 1}: ${r.error}` });
      for (const g of r.graders ?? []) if (g.explanation.startsWith(THREW)) faults.push({ name: c.name, why: `run ${i + 1}, grader ${g.name}: ${g.explanation}` });
    });
  return faults;
}

/** Why a suite stopped before it finished, when it did: no case of it can be judged. */
export function cutShort(result: Aggregate): string | undefined {
  return result.partial ? `the eval run stopped before it finished (${result.partialReason ?? 'no reason given'})` : undefined;
}

/**
 * Each case's finished runs. A case the machinery broke a run of runs again
 * through `again`, and its new runs join the ones that finished; with no
 * `again`, or a fault on that second look, the gate stops. A case `spared`
 * names, one of the hub's own that holds no plugin version (VAN-5047), never
 * stops it: it is judged on the runs it finished, and one that finished
 * none is not judged at all, since a fault is never a score.
 */
export function settle(outcomes: readonly Outcome[], again?: (name: string) => Outcome, spared: (name: string) => boolean = () => false): CaseRuns[] {
  const runs = outcomes.flatMap((o) => o.runs);
  const faults = outcomes.flatMap((o) => o.faults);
  if (!faults.length) return runs;
  const names = [...new Set(faults.map((f) => f.name))];
  if (!again) {
    const hard = faults.filter((f) => !spared(f.name));
    if (hard.length) throw new Fault(hard.map((f) => `${f.name} ${f.why}`));
    console.log(`\neval gate: the machinery broke a run of ${names.join(', ')} again; the hub's own cases hold nothing agents load, so ${names.length === 1 ? 'it is' : 'they are'} judged on the runs ${names.length === 1 ? 'it' : 'they'} finished, and one that finished none is not judged\n`);
    return runs.filter((r) => r.scores.length || !names.includes(r.name));
  }
  console.log(`\neval gate: the machinery broke a run of ${names.join(', ')}; it counts as none, and ${names.length === 1 ? 'that case runs' : 'those cases run'} ${RUNS} more times\n`);
  const later = settle(names.map(again), undefined, spared);
  return [...pooled(runs, later), ...later.filter((l) => !runs.some((r) => r.name === l.name))].filter((r) => r.scores.length || !names.includes(r.name) || !spared(r.name));
}

/** The score a case must reach: its baseline less the margin, never under the floor; the floor alone for a case with no scores yet. */
export function barOf(history: readonly number[] | undefined): number {
  const base = mean(history ?? []);
  return round(base === undefined ? FLOOR : Math.max(FLOOR, base - MARGIN));
}

/** Each case's recent scores: the lander's own where it holds the case, the committed seed where it does not. */
export function historyOf(seed: Baseline, own: Baseline | undefined): Baseline {
  return { ...seed, ...own };
}

/** Judges each case against its own baseline. */
export function judge(cases: readonly CaseRuns[], baseline: Baseline): Verdict[] {
  return cases.map((c) => {
    const score = mean(c.scores);
    const bar = barOf(baseline[c.name]);
    return { name: c.name, score: score === undefined ? undefined : round(score), runs: c.scores.length, bar, ok: score !== undefined && round(score) >= bar };
  });
}

/** Pools a case's first runs with the runs of its check. */
export function pooled(first: readonly CaseRuns[], again: readonly CaseRuns[]): CaseRuns[] {
  return first.map((c) => {
    const more = again.find((a) => a.name === c.name);
    return more ? { name: c.name, scores: [...c.scores, ...more.scores] } : c;
  });
}

/** The baseline after a pass: each case's score added, the last few kept. */
export function recorded(baseline: Baseline, verdicts: readonly Verdict[]): Record<string, number[]> {
  const out: Record<string, number[]> = Object.fromEntries(Object.entries(baseline).map(([k, v]) => [k, [...v]]));
  for (const v of verdicts) if (v.score !== undefined) out[v.name] = [...(out[v.name] ?? []), v.score].slice(-KEEP);
  return Object.fromEntries(Object.keys(out).sort().map((k) => [k, out[k]!]));
}

/** The verdicts as a table a person reads. */
export function table(verdicts: readonly Verdict[]): string {
  const rows = verdicts.map((v) => `${v.ok ? 'pass' : 'FAIL'}  ${v.name.padEnd(30)} ${v.score === undefined ? ' none' : v.score.toFixed(2).padStart(5)}  bar ${v.bar.toFixed(2)}  ${v.runs} run${v.runs === 1 ? '' : 's'}`);
  return rows.join('\n');
}

/** The lander's record of scores, beside the run's own state. */
export const SCORES = process.env['VANTAGE_EVAL_SCORES'] ?? join(homedir(), '.cache', 'vantage', 'eval-scores.json');

/** The scores this machine holds, when it holds any. */
export function ownScores(): Baseline | undefined {
  try {
    return JSON.parse(readFileSync(SCORES, 'utf8')) as Baseline;
  } catch {
    return undefined;
  }
}

/** A fault of the machinery: the gate stops on it without judging a case, and says what the runs before it cost. */
export class Fault extends Error {
  constructor(
    readonly faults: readonly string[],
    readonly usd = 0,
  ) {
    super(faults.join('; '));
  }
}

/**
 * Copies the tree at `from` into `to`: what git tracks or would add, with
 * every node_modules of the checkout linked in, the root's and each
 * workspace package's, so the copy builds and runs as the checkout does.
 */
export function copyTree(from: string, to: string): void {
  const listed = Bun.spawnSync(['git', 'ls-files', '-z', '--cached', '--others', '--exclude-standard'], { cwd: from });
  if (listed.exitCode !== 0) throw new Fault([`git ls-files failed: ${listed.stderr.toString().trim()}`]);
  for (const file of new Set(listed.stdout.toString().split('\0').filter(Boolean))) {
    if (existsSync(join(from, file))) cpSync(join(from, file), join(to, file), { recursive: true, verbatimSymlinks: true });
  }
  const workspaces = (JSON.parse(readFileSync(join(from, 'package.json'), 'utf8')) as { workspaces?: string[] }).workspaces ?? [];
  const packages = workspaces.flatMap((w) => [...new Bun.Glob(w).scanSync({ cwd: from, onlyFiles: false })]);
  for (const dir of ['.', ...packages]) {
    const modules = join(from, dir, 'node_modules');
    if (existsSync(modules) && existsSync(join(to, dir))) symlinkSync(modules, join(to, dir, 'node_modules'));
  }
}

/** A tree to run the suites in: a copy of the checkout at `from`, with the viewer built once. */
export function treeCopy(from: string): string {
  const dir = join(mkdtempSync(join(tmpdir(), 'vantage-eval-tree-')), 'vantage');
  copyTree(from, dir);
  build(dir);
  return dir;
}

/** Builds the viewer in a tree the suites run in; a tree that does not build is a fault. */
export function build(tree: string): void {
  const built = Bun.spawnSync(['bun', 'run', 'build'], { cwd: tree, stdout: 'ignore', stderr: 'inherit' });
  if (built.exitCode !== 0) throw new Fault([`the viewer did not build in the tree the evals run in (exit ${built.exitCode})`]);
}

/** A suite of cases: where they live and what the harness needs to run them. */
export interface Suite {
  readonly dir: string;
  /** What runs the suite: Claude Code's plugin eval harness, Sprout's own runner (scripts/sprout-eval.ts), or the cold reader's (scripts/cold-eval.ts). */
  readonly runner: 'harness' | 'sprout' | 'cold';
  readonly flags: readonly string[];
  /** Started before the suite runs and stopped after. */
  readonly beside?: readonly string[];
  /** The path that answers once what runs beside is ready, on the port the gate picked for it. */
  readonly ready?: string;
  /** The path that lists the runs it lost, as a JSON list of faults: each is its case's, and the case runs again. */
  readonly lost?: string;
}

/**
 * What the one running the judge grants a run: the hub's tools, and `Write`. A grant gives a
 * case nothing by itself; only a case whose own `allowed_tools` lists a tool holds it.
 */
const GRANTED = ['mcp__plugin_vantage_vantage__*', 'Write'] as const;

/**
 * What no run holds: a run is one agent. A helper it starts would act on the same hub, and its
 * calls would be judged as the run's own.
 */
const WITHHELD = ['Agent'] as const;

const SUITES: readonly Suite[] = [
  { dir: 'evals', runner: 'harness', flags: ['--mocks', 'off', '--scaffold', '--allow-tools', ...GRANTED, '--disallow-tools', ...WITHHELD], beside: ['bun', 'scripts/eval-hub.ts'], ready: '/', lost: LOST_PATH },
  { dir: 'packages/hub/src/sprout/evals/cases', runner: 'sprout', flags: [] },
  { dir: 'scripts/cold/cases', runner: 'cold', flags: [] },
];

/** The suite whose cases live in a folder. */
export function suiteIn(dir: string): Suite {
  const suite = SUITES.find((s) => s.dir === dir);
  if (!suite) throw new Error(`no suite runs the cases in ${dir}`);
  return suite;
}

/** A port nothing listens on now: the system's pick, let go at once. */
export function freePort(): number {
  const s = Bun.serve({ hostname: '127.0.0.1', port: 0, fetch: () => new Response() });
  const port = s.port!;
  s.stop(true);
  return port;
}

/** Whether a URL answers at all. */
const answers = (url: string): boolean => Bun.spawnSync(['curl', '-s', '-o', '/dev/null', url]).exitCode === 0;

/** Waits until a URL answers at all, for at most a minute; a server that never does is a fault. */
function awaitReady(url: string): void {
  for (let i = 0; i < 300; i++) {
    if (answers(url)) return;
    Bun.sleepSync(200);
  }
  throw new Fault([`${url} never answered`]);
}

/** The suite that holds a case in a tree: the deepest folder that has it, as a folder or, for Sprout's, a file. */
function suiteOf(tree: string, name: string): Suite {
  return [...SUITES].reverse().find((s) => existsSync(join(tree, s.dir, name)) || existsSync(join(tree, s.dir, `${name}.ts`))) ?? SUITES[0]!;
}

/** Sprout's runner's result as the gate reads a harness's: a run that faulted is a fault, never a score. */
export function sproutRuns(result: { readonly cases: readonly { readonly name: string; readonly runs: readonly { readonly score?: number; readonly fault?: string; readonly usd?: number }[] }[] }): Outcome {
  const faults = result.cases.flatMap((c) => c.runs.flatMap((r, i) => (r.fault ? [{ name: c.name, why: `run ${i + 1}: ${r.fault}` }] : [])));
  const usd = result.cases.reduce((sum, c) => sum + c.runs.reduce((s, r) => s + (r.usd ?? 0), 0), 0);
  return { runs: result.cases.map((c) => ({ name: c.name, scores: c.runs.flatMap((r) => (r.score === undefined ? [] : [r.score])) })), faults, usd };
}

/** The script that runs a suite the hub's own code runs: one case a file, a hub in memory a run. */
const OWN_RUNNER = { sprout: 'scripts/sprout-eval.ts', cold: 'scripts/cold-eval.ts' } as const;

/** Runs Sprout's own cases or the cold reader's, or one of them, in the tree. */
function evaluateOwn(runner: keyof typeof OWN_RUNNER, cwd: string, out: string, only?: string): Outcome {
  const run = Bun.spawnSync(['bun', OWN_RUNNER[runner], '--json', out, ...(only ? ['--case', only] : [])], { cwd, stdout: 'inherit', stderr: 'inherit' });
  let text: string;
  try {
    text = readFileSync(out, 'utf8');
  } catch {
    throw new Fault([`the ${runner} run wrote no result (exit ${run.exitCode})`]);
  }
  return sproutRuns(JSON.parse(text) as Parameters<typeof sproutRuns>[0]);
}

/** Runs a suite in the tree, or one case of it, and answers each case's finished runs and the runs the machinery broke; a suite cut short throws. */
function evaluate(tree: string, suite: Suite, only?: string): Outcome {
  const out = join(mkdtempSync(join(tmpdir(), 'vantage-eval-')), 'result.json');
  if (suite.runner !== 'harness') return evaluateOwn(suite.runner, tree, out, only);
  const filter = only ? ['--case', only] : [];
  // What runs beside listens on a port free now, named to it and to each case's scaffold.
  const env = { ...process.env, ENABLE_TOOL_SEARCH: 'false', ...(suite.beside ? { [EVAL_HUB_PORT_ENV]: String(freePort()), [EVAL_REPLY_ENV]: REPLY_FILE } : {}) };
  if (suite.beside) writeFileSync(join(tree, suite.dir, EVAL_HUB_PORT_FILE), env[EVAL_HUB_PORT_ENV]!);
  const beside = suite.beside ? Bun.spawn([...suite.beside], { cwd: tree, env, stdout: 'inherit', stderr: 'inherit' }) : undefined;
  try {
    if (suite.ready) awaitReady(`http://127.0.0.1:${env[EVAL_HUB_PORT_ENV]}${suite.ready}`);
    // Every tool loads up front: with tool search on, Claude Code adds a schema hint to an error from a tool not yet loaded, and the harness throws the run out.
    const run = Bun.spawnSync(['claude', 'plugin', 'eval', '.', '--eval-dir', suite.dir, ...suite.flags, ...filter, '--runs', String(RUNS), '--concurrency', '8', '--judge-model', 'sonnet', '--threshold', '0', '--ablation', 'none', '--trust-plugin', '--no-publish', '--json', out], { cwd: tree, env, stdout: 'inherit', stderr: 'inherit' });
    let text: string;
    try {
      text = readFileSync(out, 'utf8');
    } catch {
      throw new Fault([`the ${suite.dir} run wrote no result (exit ${run.exitCode})`]);
    }
    const result = JSON.parse(text) as Aggregate;
    const short = cutShort(result);
    if (short) throw new Fault([short], costOf(result));
    // A run whose hub went away mid-way scores low for no fault of its skill, so nothing it scored is kept.
    if (suite.ready && !answers(`http://127.0.0.1:${env[EVAL_HUB_PORT_ENV]}${suite.ready}`)) throw new Fault([`what runs beside the ${suite.dir} run (${suite.beside?.join(' ')}) stopped before the run ended`], costOf(result));
    const lost = suite.lost ? (JSON.parse(Bun.spawnSync(['curl', '-s', `http://127.0.0.1:${env[EVAL_HUB_PORT_ENV]}${suite.lost}`]).stdout.toString()) as RunFault[]) : [];
    // A run that lost its hub scored low for no fault of its skill, and nothing says which run it was: none of its case's scores is kept.
    const runs = runsOf(result).map((c) => (lost.some((l) => l.name === c.name) ? { ...c, scores: [] } : c));
    return { runs, faults: [...faultsOf(result), ...lost], usd: costOf(result) };
  } finally {
    beside?.kill();
  }
}

/** The cases of one suite a run takes. */
export interface Take {
  readonly suite: Suite;
  readonly cases: readonly string[];
  /** Whether they are every case the tree holds there. */
  readonly whole: boolean;
}

/**
 * The outcome of a suite, once each case asked of it is in it. A case that
 * is in neither its runs nor its faults never loaded: the harness skips one
 * it refuses (a managed setting that bans the plugin's name) and ends well,
 * so a run that tested nothing read as a pass. That is a fault, for a case
 * of any suite, and no second look mends it.
 */
export function loaded(asked: readonly string[], outcome: Outcome): Outcome {
  const seen = new Set([...outcome.runs, ...outcome.faults].map((r) => r.name));
  const missing = asked.filter((name) => !seen.has(name));
  if (missing.length) throw new Fault([`${missing.length} of ${asked.length} ${asked.length === 1 ? 'case' : 'cases'} never loaded, and the lines above say why: ${missing.join(', ')}`], outcome.usd);
  return outcome;
}

/** Leaves only the named cases in a harness suite's folder of the tree, so the harness runs those and no other. */
export function keepOnly(tree: string, suite: Suite, cases: readonly string[]): void {
  const dir = join(tree, suite.dir);
  for (const name of readdirSync(dir)) {
    const isCase = existsSync(join(dir, name, 'prompt.md')) || existsSync(join(dir, name, 'case.yaml'));
    if (isCase && !cases.includes(name)) rmSync(join(dir, name), { recursive: true, force: true });
  }
}

/** What the judge answered: every case it ran, judged, and what the runs cost. */
export interface Judged {
  readonly verdicts: readonly Verdict[];
  readonly usd: number;
}

/**
 * Runs what was taken in the tree and judges each case against its
 * baseline: a case the machinery broke a run of runs again, and a low case
 * is checked again before it fails. Throws a Fault when the machinery, not a
 * skill, stopped it.
 */
export function judged(tree: string, takes: readonly Take[], baseline: Baseline): Judged {
  let usd = 0;
  const run = (suite: Suite, asked: readonly string[], only?: string): Outcome => {
    let outcome: Outcome;
    try {
      outcome = evaluate(tree, suite, only);
    } catch (e) {
      if (!(e instanceof Fault)) throw e;
      usd += e.usd;
      if (suite.runner === 'harness') throw new Fault(e.faults, usd);
      // A suite of the hub's own that crashed whole holds nothing agents load: each case it was to judge counts the crash as a broken run.
      return { runs: [], faults: asked.map((name) => ({ name, why: e.faults.join('; ') })) };
    }
    usd += outcome.usd ?? 0;
    return loaded(asked, outcome);
  };
  try {
    return judgedBy(tree, takes, baseline, run, () => usd);
  } catch (e) {
    if (e instanceof Fault && e.usd < usd) throw new Fault(e.faults, usd);
    throw e;
  }
}

function judgedBy(tree: string, takes: readonly Take[], baseline: Baseline, run: (suite: Suite, asked: readonly string[], only?: string) => Outcome, spent: () => number): Judged {
  const again = (name: string): Outcome => run(suiteOf(tree, name), [name], name);
  const outcomes = takes.flatMap((take) => {
    if (!take.whole && take.suite.runner !== 'harness') return take.cases.map((name) => run(take.suite, [name], name));
    if (!take.whole) keepOnly(tree, take.suite, take.cases);
    return [run(take.suite, take.cases)];
  });
  // The hub's own cases (Sprout's, the cold reader's) hold no plugin version, so a fault of theirs never stops the run (VAN-5047).
  const spared = (name: string): boolean => suiteOf(tree, name).runner !== 'harness';
  const first = settle(outcomes, again, spared);
  const low = judge(first, baseline).filter((v) => !v.ok).map((v) => v.name);
  if (low.length) console.log(`\neval gate: ${low.join(', ')} scored under its bar; running ${low.length === 1 ? 'it' : 'them'} ${RUNS} more times\n`);
  const verdicts = judge(low.length ? pooled(first, settle(low.map(again), undefined, spared)) : first, baseline);
  return { verdicts, usd: spent() };
}

/** Copies a tree's reports into a folder a person can open. */
export function keepReports(tree: string, to: string): void {
  for (const suite of SUITES) {
    const results = join(tree, suite.dir, 'results');
    if (existsSync(results)) cpSync(results, join(to, suite.dir), { recursive: true });
  }
}

/** Where the one gate a machine runs at a time holds its place. */
export const EVAL_LOCK = join(homedir(), '.cache', 'vantage', 'eval-lock');

/** Runs `work` once no other gate on this machine runs. The gate blocks while it works, so only a gone process frees the place, never an old touch. */
export async function oneAtATime<T>(work: () => T | Promise<T>, dir = EVAL_LOCK, pollMs = 1_000): Promise<T> {
  const lock = new Slots(dir, 1, { staleMs: Number.POSITIVE_INFINITY, pollMs, onWait: () => console.log('eval gate: another eval run holds this machine; this one starts when it ends') });
  try {
    return await lock.run(async () => work());
  } finally {
    lock.close();
  }
}

