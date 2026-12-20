/**
 * Runs Sprout's own eval cases for the eval gate (VAN-5042 point
 * 21), on the lander's own Claude credential, passed the way a hub on a
 * subscription takes it, so no hub secret is needed. The cases and the
 * runner are the hub's own (packages/hub/src/sprout/evals), the same a
 * running hub uses to check a new estate layer; the gate judges the scores
 * as it judges every case (VAN-5014).
 *
 *   bun scripts/sprout-eval.ts --json <out> [--case <name>] [--runs <n>] [--model <id>]
 *
 * A fault of the machinery (no credential, a model call that failed, a turn
 * that never ended, a judge with no verdict) is reported as a fault, never
 * as a score.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { runSuite, type SuiteResult } from '../packages/hub/src/sprout/evals/run.ts';

/** Runs at once: each is a hub in memory and a Claude Code process. */
const AT_ONCE = 4;

/** The lander's own Claude credential, as a hub's settings name it; undefined when it has none. */
export function landerCredential(env: Readonly<Record<string, string | undefined>>, settingsFile = join(homedir(), '.claude', 'settings.json')): Record<string, string> | undefined {
  let settings: Record<string, string | undefined> = {};
  try {
    settings = (JSON.parse(readFileSync(settingsFile, 'utf8')) as { env?: Record<string, string> }).env ?? {};
  } catch {
    // No settings file: the environment alone decides.
  }
  const token = env['CLAUDE_CODE_OAUTH_TOKEN'] ?? settings['CLAUDE_CODE_OAUTH_TOKEN'];
  if (token) return { AI_KEY_KIND: 'claude-subscription', AI_API_KEY: token };
  const key = env['ANTHROPIC_API_KEY'] ?? settings['ANTHROPIC_API_KEY'];
  if (key) return { AI_KEY_KIND: 'key', AI_API_KEY: key, AI_BASE_URL: 'https://api.anthropic.com/v1', AI_KEY_HEADER: 'x-api-key' };
  return undefined;
}

async function main(): Promise<void> {
  const arg = (flag: string): string | undefined => {
    const i = process.argv.indexOf(flag);
    return i > 0 ? process.argv[i + 1] : undefined;
  };
  const out = arg('--json');
  if (!out) throw new Error('usage: bun scripts/sprout-eval.ts --json <out> [--case <name>] [--runs <n>] [--model <id>]');
  const credential = landerCredential(process.env);
  const runs = arg('--runs');
  const result: SuiteResult = credential
    ? await runSuite({
        credential,
        only: arg('--case'),
        model: arg('--model'),
        ...(runs ? { runs: Number(runs) } : {}),
        atOnce: AT_ONCE,
        ran: (name, r) => console.log(`sprout eval: ${name} ${r.fault ? `fault: ${r.fault}` : `${r.score!.toFixed(2)} ${(r.verdicts ?? []).filter((v) => !v.pass).map((v) => `[${v.name}: ${v.why}]`).join(' ')}`}`),
      })
    : { cases: [{ name: 'sprout', runs: [{ fault: 'the lander has no Claude credential: set CLAUDE_CODE_OAUTH_TOKEN (claude setup-token) or ANTHROPIC_API_KEY' }] }] };
  writeFileSync(out, JSON.stringify(result, null, 2));
  const kept = join(import.meta.dir, '..', 'out', 'sprout-eval', new Date().toISOString().replace(/[:.]/g, '-'));
  mkdirSync(kept, { recursive: true });
  writeFileSync(join(kept, 'result.json'), JSON.stringify(result, null, 2));
}

if (import.meta.main) await main();
