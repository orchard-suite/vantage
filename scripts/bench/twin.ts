#!/usr/bin/env bun
/**
 * Drives a perf twin's bench through its stages (VAN-0018, DEV-3005), from
 * a machine that reaches the twin's controller. Each round deploys the
 * bench job, which does one step inside the twin (scripts/bench/perf/step.ts),
 * and reads what it did from its log. After a fill the twin is saved at
 * that stage, before anything measures it, so a later test resets to the
 * stage (`dev env reset <stage>`) and measures it without filling again.
 * Each measured stage's run is written to `--out`, and beside it each
 * page's whole time in a browser (`<stage>-browser.json`).
 *
 *   bun scripts/bench/twin.ts --env <twin> [--until 1x] [--out out/bench] [--attach]
 *
 * `--attach` follows a step already running in place of deploying a new
 * one, as after a driver that stopped while its job went on.
 *
 * It stops after measuring `--until` (1x unless named), when every stage is measured, or on
 * the first step that fails.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { StepResult } from './perf/step.ts';

const args = process.argv.slice(2);
const opt = (name: string, fallback?: string): string => {
  const i = args.indexOf(`--${name}`);
  const v = i >= 0 ? args[i + 1] : fallback;
  if (v === undefined) throw new Error(`--${name} is needed`);
  return v;
};
const ENV = opt('env');
// A larger size is measured only once 1x meets every target (VAN-0018), so 1x is where a run stops unless told.
const UNTIL = opt('until', '1x');
const OUT = opt('out', 'out/bench');
const log = (line: string): void => console.error(`${new Date().toLocaleTimeString('en-US', { hour12: false })} ${line}`);

// --attach follows the bench job already running, from its start, before the first deploy.
let attach = args.includes('--attach');
for (;;) {
  const began = attach ? new Date(0) : new Date();
  if (!attach) {
    log('deploying the bench job');
    await dev(['deploy', 'perf', '--env', ENV, '--service', 'bench']);
  }
  attach = false;
  const result = await stepOf(began);
  log(`${result.act} ${result.stage || '(nothing)'}: ${result.multiple} times production's events, ${result.seconds} s`);
  if (result.act === 'done') break;
  if (result.act === 'measure') {
    mkdirSync(OUT, { recursive: true });
    const file = join(OUT, `${new Date().toISOString().slice(0, 10)}-${result.stage}.json`);
    writeFileSync(file, JSON.stringify(result, null, 1));
    log(`measured ${result.stage}: ${file}`);
    await pages(file, file.replace(/\.json$/, '-browser.json'));
    if (result.stage === UNTIL) break;
    continue;
  }
  if (result.stage) {
    log(`saving the twin at ${result.stage}`);
    await dev(['env', 'save', result.stage, '--env', ENV]);
  }
}

/**
 * Times each page whole in a browser, as one person on the idle twin
 * (scripts/bench/browser.ts), through a forward to the twin's hub: the
 * API bench times each answer, and this times what a person waits on
 * until every panel holds its data.
 */
async function pages(run: string, out: string): Promise<void> {
  const port = 48480;
  const forward = Bun.spawn(['dev', 'forward', 'hub', `${port}:4848`, '--env', ENV], { stdout: 'ignore', stderr: 'inherit' });
  try {
    for (let i = 0; !(await fetch(`http://127.0.0.1:${port}/readyz`).then((r) => r.ok, () => false)); i++) {
      if (i === 60) throw new Error("the forward to the twin's hub did not answer in a minute");
      await Bun.sleep(1000);
    }
    log('timing each page whole in a browser');
    const p = Bun.spawn(['bun', join(import.meta.dir, 'browser.ts'), '--hub', `http://127.0.0.1:${port}`, '--run', run, '--json', out], { stdout: 'inherit', stderr: 'inherit' });
    if ((await p.exited) !== 0) throw new Error('the browser timing failed');
    log(`pages timed: ${out}`);
  } finally {
    forward.kill();
  }
}

/** Runs dev, and fails with its words when it fails. */
async function dev(argv: readonly string[]): Promise<void> {
  const p = Bun.spawn(['dev', ...argv], { stdout: 'inherit', stderr: 'inherit' });
  if ((await p.exited) !== 0) throw new Error(`dev ${argv.join(' ')} failed`);
}

/**
 * Follows the bench's log, from lines written after `since`, until its
 * step's JSON is complete. A stream the controller cuts (a controller that
 * rolls, a dropped connection) is followed again from the start of the
 * step, so a long fill outlives it; lines already shown are not shown twice.
 */
async function stepOf(since: Date): Promise<StepResult> {
  let shown = since;
  for (let attempt = 1; ; attempt++) {
    const p = Bun.spawn(['dev', 'logs', 'bench', '--env', ENV, '--follow', '--json'], { stdout: 'pipe', stderr: 'inherit' });
    const lines: string[] = [];
    let inside = false;
    let rest = '';
    const decoder = new TextDecoder();
    try {
      for await (const chunk of p.stdout) {
        rest += decoder.decode(chunk, { stream: true });
        const parts = rest.split('\n');
        rest = parts.pop()!;
        for (const raw of parts) {
          let line: { time?: string; message?: string };
          try {
            line = JSON.parse(raw) as { time?: string; message?: string };
          } catch {
            continue; // not a frame: a word dev printed about the stream itself
          }
          // Only log lines carry a time; an earlier pod's lines are older than this deploy.
          if (!line.time) continue;
          const at = new Date(line.time);
          if (at < since) continue;
          const text = line.message ?? '';
          if (text === '--- step.json ---') inside = true;
          else if (text === '--- end step.json ---') return JSON.parse(lines.join('\n')) as StepResult;
          else if (inside) lines.push(text);
          else if (at > shown) {
            console.error(`  ${text}`);
            shown = at;
          }
        }
      }
    } finally {
      p.kill();
    }
    if (attempt === 60) throw new Error("the bench's log was cut 60 times before its step ended; read it with dev logs bench");
    log('the log stream was cut; following the step again');
    await Bun.sleep(10_000);
  }
}
