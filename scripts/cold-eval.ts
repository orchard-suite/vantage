/**
 * Runs the cold reader's cases for the eval gate (VAN-0014 points 5 and
 * 10), on the lander's own Claude credential, as Sprout's cases run. Each
 * case makes the eval world on a hub in memory and reads its card or page
 * as text; each run has the cold reader judge that text in one call. A run scores
 * 1 when the judge's verdict is the one the case expects, else 0; the gate
 * judges the scores as it judges every case (VAN-5014).
 *
 *   bun scripts/cold-eval.ts --json <out> [--case <name>] [--runs <n>]
 *   bun scripts/cold-eval.ts --text <name>     what the judge would read; calls no model
 *
 * A fault of the machinery (no credential, a call that failed, a judge
 * with no verdict, a world that would not seed) is reported as a fault,
 * never as a score. So is a step that never ends: a page the browser never
 * draws, a browser that died under it, or a judge call that never answers
 * faults its case at a deadline rather than hold the whole eval run open,
 * and a judge call past its deadline is stopped.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { coldJudge } from '../packages/hub/src/desk/cold-judge.ts';
import { loadConfig } from '../packages/hub/src/config.ts';
import { pricesOf } from '../packages/hub/src/revise/prices.ts';
import type { ReadAsk } from '../packages/hub/src/sprout/desk-read.ts';
import { TEST_ENV } from '../packages/hub/src/testing.ts';
import { sdkAsk } from '../packages/hub/src/sprout/desk-read-run.ts';
import type { ColdCase } from './cold/case.ts';
import { CASES } from './cold/cases/index.ts';
import { coldWorld } from './cold/world.ts';
import { landerCredential } from './sprout-eval.ts';

/** The model that judges, as the other suites' judges. */
export const JUDGE_MODEL = 'sonnet';
/** Runs of each case. */
const RUNS = 2;
/** Judge calls at once: each is a Claude Code process. */
const AT_ONCE = 3;
/** How long reading one case's text may take: a world, a browser, and a page. */
export const READ_DEADLINE_MS = 120_000;
/** How long one judge call may take. */
export const JUDGE_DEADLINE_MS = 300_000;

/** A promise that settles as the one given does, or fails once its deadline passes: the step it waits on never ended. */
export function within<T>(ms: number, what: string, work: Promise<T>): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`${what} did not end within ${Math.round(ms / 1000)} s`)), ms);
  });
  return Promise.race([work, late]).finally(() => clearTimeout(timer));
}

interface Run {
  readonly score?: number;
  readonly fault?: string;
  readonly usd?: number;
  /** What the judge said, for the person who reads the result. */
  readonly why?: string;
}

/** A run's score: whether the judge's verdict is the one the case expects. */
export const scoreOf = (c: Pick<ColdCase, 'expect'>, pass: boolean): number => (pass === (c.expect !== 'fail') ? 1 : 0);

type ReadUsage = Awaited<ReturnType<ReadAsk>>['usage'];

/** What the judge reads for a case: its card or page, from the eval world on a hub in memory of its own. */
async function textOf(c: ColdCase): Promise<string> {
  const world = await within(READ_DEADLINE_MS, 'making the eval world', coldWorld());
  try {
    return await within(READ_DEADLINE_MS, 'reading the page', c.text(world));
  } finally {
    // A world whose browser died may never close; the run ends the process when it is done.
    await within(READ_DEADLINE_MS, 'closing the eval world', world.close()).catch(() => undefined);
  }
}

/** One call of the judge on a case's text. */
async function judgeOnce(c: ColdCase, text: string, ask: ReadAsk, cost: (model: string, usage: ReadUsage) => number): Promise<Run> {
  // A call past its deadline is stopped, its process with it, and the fault says what it said last.
  const late = new AbortController();
  const timer = setTimeout(() => late.abort(), JUDGE_DEADLINE_MS);
  try {
    const verdict = await coldJudge(ask, JUDGE_MODEL, c.what, text, late.signal);
    return { score: scoreOf(c, verdict.pass), usd: cost(verdict.answer.model, verdict.answer.usage), why: `${verdict.pass ? 'PASS' : 'FAIL'}: ${verdict.why}` };
  } catch (e) {
    const why = e instanceof Error ? e.message : String(e);
    return { fault: late.signal.aborted ? `the judge call did not end within ${JUDGE_DEADLINE_MS / 1000} s: ${why}` : why };
  } finally {
    clearTimeout(timer);
  }
}

async function main(): Promise<void> {
  const arg = (flag: string): string | undefined => {
    const i = process.argv.indexOf(flag);
    return i > 0 ? process.argv[i + 1] : undefined;
  };
  const shown = arg('--text');
  if (shown) {
    const c = CASES[shown];
    if (!c) throw new Error(`no cold case is named ${shown}: ${Object.keys(CASES).join(', ')}`);
    console.log(await textOf(c));
    return;
  }
  const out = arg('--json');
  if (!out) throw new Error('usage: bun scripts/cold-eval.ts --json <out> [--case <name>] [--runs <n>], or --text <name>');
  const only = arg('--case');
  const runs = Number(arg('--runs') ?? RUNS);
  const cases = Object.entries(CASES).filter(([name]) => !only || name === only);
  const credential = landerCredential(process.env);
  const kept = join(import.meta.dir, '..', 'out', 'cold-eval', new Date().toISOString().replace(/[:.]/g, '-'));
  mkdirSync(kept, { recursive: true });
  const NO_CREDENTIAL = 'the lander has no Claude credential: set CLAUDE_CODE_OAUTH_TOKEN (claude setup-token) or ANTHROPIC_API_KEY';
  const config = loadConfig({ ...TEST_ENV, ...(credential ?? {}) });
  const ask = sdkAsk({ config });
  const cost = (model: string, usage: ReadUsage): number => pricesOf(config).cost(model, usage);
  // Each case's text is read first, one at a time: a page is drawn inside a browser's globals, which no other work may see.
  const texts = new Map<string, string | { fault: string }>();
  for (const [name, c] of cases) {
    try {
      const text = await textOf(c);
      writeFileSync(join(kept, `${name}.txt`), text);
      texts.set(name, text);
    } catch (e) {
      texts.set(name, { fault: e instanceof Error ? e.message : String(e) });
    }
  }
  const results = new Map<string, Run[]>(cases.map(([name]) => [name, []]));
  const jobs = cases.flatMap(([name, c]) => Array.from({ length: runs }, () => ({ name, c })));
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(AT_ONCE, jobs.length) }, async () => {
      while (next < jobs.length) {
        const job = jobs[next++]!;
        const text = texts.get(job.name)!;
        const r: Run = !credential ? { fault: NO_CREDENTIAL } : typeof text === 'string' ? await judgeOnce(job.c, text, ask, cost) : text;
        console.log(`cold eval: ${job.name} ${r.fault ? `fault: ${r.fault}` : `${r.score!.toFixed(2)} ${r.why}`}`);
        results.get(job.name)!.push(r);
      }
    }),
  );
  const result = { cases: [...results].map(([name, list]) => ({ name, runs: list })) };
  writeFileSync(out, JSON.stringify(result, null, 2));
  writeFileSync(join(kept, 'result.json'), JSON.stringify(result, null, 2));
}

if (import.meta.main) {
  await main();
  // A hub in memory and the browser's globals leave timers behind; the run is over.
  process.exit(0);
}
