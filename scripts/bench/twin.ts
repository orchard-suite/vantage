#!/usr/bin/env bun
/**
 * Drives a perf twin's bench through its stages (VAN-0016, DEV-3005), from
 * a machine that reaches the twin's controller. Each round deploys the
 * bench job, which does one step inside the twin (scripts/bench/perf/step.ts),
 * and reads what it did from its log. After a fill the twin is saved at
 * that stage, before anything measures it, so a later test resets to the
 * stage (`dev env reset <stage>`) and measures it without filling again.
 * Each measured stage's run is written to `--out`.
 *
 *   bun scripts/bench/twin.ts --env <twin> [--until 10x] [--out out/bench]
 *
 * It stops after measuring `--until`, when every stage is measured, or on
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
const UNTIL = args.includes('--until') ? opt('until') : undefined;
const OUT = opt('out', 'out/bench');
const log = (line: string): void => console.error(`${new Date().toLocaleTimeString('en-US', { hour12: false })} ${line}`);

for (;;) {
  const began = new Date();
  log('deploying the bench job');
  await dev(['deploy', 'perf', '--env', ENV, '--service', 'bench']);
  const result = await stepOf(began);
  log(`${result.act} ${result.stage || '(nothing)'}: ${result.multiple} times production's events, ${result.seconds} s, ${result.refused} writes refused`);
  if (result.act === 'done') break;
  if (result.act === 'measure') {
    mkdirSync(OUT, { recursive: true });
    const file = join(OUT, `${began.toISOString().slice(0, 10)}-${result.stage}.json`);
    writeFileSync(file, JSON.stringify(result, null, 1));
    log(`measured ${result.stage}: ${file}`);
    if (result.stage === UNTIL) break;
    continue;
  }
  if (result.stage) {
    log(`saving the twin at ${result.stage}`);
    await dev(['env', 'save', result.stage, '--env', ENV]);
  }
}

/** Runs dev, and fails with its words when it fails. */
async function dev(argv: readonly string[]): Promise<void> {
  const p = Bun.spawn(['dev', ...argv], { stdout: 'inherit', stderr: 'inherit' });
  if ((await p.exited) !== 0) throw new Error(`dev ${argv.join(' ')} failed`);
}

/** Follows the bench's log, from lines written after `since`, until its step's JSON is complete. */
async function stepOf(since: Date): Promise<StepResult> {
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
        if (!raw.trim()) continue;
        const line = JSON.parse(raw) as { time?: string; message?: string };
        // Only log lines carry a time; an earlier pod's lines are older than this deploy.
        if (!line.time || new Date(line.time) < since) continue;
        const text = line.message ?? '';
        if (text === '--- step.json ---') inside = true;
        else if (text === '--- end step.json ---') return JSON.parse(lines.join('\n')) as StepResult;
        else if (inside) lines.push(text);
        else console.error(`  ${text}`);
      }
    }
  } finally {
    p.kill();
  }
  throw new Error("the bench's log ended before its step did; read it with dev logs bench");
}
