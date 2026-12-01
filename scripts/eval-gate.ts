/**
 * The eval gate a landing passes (VAN-5014). It runs every case, and a
 * case fails only when it falls clearly below its own recent scores: a
 * case scoring under its baseline less a margin, or under a floor, runs
 * again, and fails only if the score of every run it finished stays low.
 * A run the harness threw out counts as none. On a pass the gate adds each
 * case's score to `evals/baseline.json`, which the lander commits with the
 * change; the file is not an input of the evals.
 *
 *   bun scripts/eval-gate.ts            run the suite and judge it
 */
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

/** How far under its baseline a case may score before it is checked again. */
export const MARGIN = 0.2;
/** The score no case may stay under, whatever its history. */
export const FLOOR = 0.5;
/** How many passing scores a case keeps. */
export const KEEP = 5;
/** How many runs a case gets at first, and again when it looks low. */
export const RUNS = 3;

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

interface Aggregate {
  readonly cases: readonly { readonly name: string; readonly arms: { readonly with: readonly { readonly score: number; readonly error?: string | null }[] } }[];
}

const mean = (xs: readonly number[]): number | undefined => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : undefined);
const round = (x: number): number => Math.round(x * 100) / 100;

/** Each case's finished runs, from the harness's result. */
export function runsOf(result: Aggregate): CaseRuns[] {
  return result.cases.map((c) => ({ name: c.name, scores: c.arms.with.filter((r) => !r.error).map((r) => r.score) }));
}

/** The score a case must reach: its baseline less the margin, never under the floor; the floor alone for a case with no scores yet. */
export function barOf(history: readonly number[] | undefined): number {
  const base = mean(history ?? []);
  return round(base === undefined ? FLOOR : Math.max(FLOOR, base - MARGIN));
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

const root = join(import.meta.dir, '..');
const BASELINE = join(root, 'evals', 'baseline.json');

/** Runs the suite, or one case, and answers each case's finished runs. */
function evaluate(only?: string): CaseRuns[] {
  const out = join(mkdtempSync(join(tmpdir(), 'vantage-eval-')), 'result.json');
  const filter = only ? ['--case', only] : [];
  // Every tool loads up front: with tool search on, Claude Code adds a schema hint to an error from a tool not yet loaded, and the harness throws the run out.
  const run = Bun.spawnSync(['claude', 'plugin', 'eval', '.', ...filter, '--runs', String(RUNS), '--concurrency', '8', '--judge-model', 'sonnet', '--threshold', '0', '--ablation', 'none', '--trust-plugin', '--no-publish', '--json', out], { cwd: root, env: { ...process.env, ENABLE_TOOL_SEARCH: 'false' }, stdout: 'inherit', stderr: 'inherit' });
  let text: string;
  try {
    text = readFileSync(out, 'utf8');
  } catch {
    throw new Error(`the eval run wrote no result (exit ${run.exitCode})`);
  }
  return runsOf(JSON.parse(text) as Aggregate);
}

function main(): number {
  const baseline = JSON.parse(readFileSync(BASELINE, 'utf8')) as Baseline;
  const first = evaluate();
  const low = judge(first, baseline).filter((v) => !v.ok).map((v) => v.name);
  if (low.length) console.log(`\neval gate: ${low.join(', ')} scored under its bar; running ${low.length === 1 ? 'it' : 'them'} ${RUNS} more times\n`);
  const verdicts = judge(low.length ? pooled(first, low.flatMap((name) => evaluate(name))) : first, baseline);
  console.log(`\n${table(verdicts)}\n`);
  const failed = verdicts.filter((v) => !v.ok);
  if (failed.length) {
    console.log(`eval gate: ${failed.map((v) => v.name).join(', ')} stayed under its own recent scores; the landing stops (VAN-5014)`);
    return 1;
  }
  writeFileSync(BASELINE, `${JSON.stringify(recorded(baseline, verdicts), null, 2)}\n`);
  console.log('eval gate: passed; evals/baseline.json now holds these scores: commit it with the change');
  return 0;
}

if (import.meta.main) process.exit(main());
