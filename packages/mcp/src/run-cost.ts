/**
 * What a run cost, asked of the estate's cost meter when the bridge
 * finishes a run that names no cost (VAN-3010). The estate names a command
 * in VANTAGE_RUN_COST; the bridge runs it with the run id last and reads one
 * JSON cost from its output. A meter that fails, is slow, or answers
 * nonsense leaves the cost out and never holds a finish.
 */
import { execFile } from 'node:child_process';

/** A run's cost as a run record holds it. */
export interface RunCost {
  readonly amount: number;
  readonly currency: string;
  readonly tokens?: number;
}

/** Asks what one run cost; undefined when it cannot say. */
export type CostOf = (run: string) => Promise<RunCost | undefined>;

/** How long the bridge waits for the meter. */
export const COST_TIMEOUT_MS = 10_000;

const RUN_ID = /^[A-Za-z0-9._-]{1,100}$/;

/** The run this session is: the agent runtime's own session id when it has one, so the estate's meter knows the run by the id it already holds. */
export function sessionRun(env: NodeJS.ProcessEnv = process.env): string | undefined {
  const id = env.CLAUDE_CODE_SESSION_ID?.trim();
  return id && RUN_ID.test(id) ? id : undefined;
}

/** A cost from the meter's output, or undefined when it is not one. */
export function parseCost(out: string): RunCost | undefined {
  let v: unknown;
  try {
    v = JSON.parse(out.trim().split('\n').pop() ?? '');
  } catch {
    return undefined;
  }
  if (!v || typeof v !== 'object') return undefined;
  const { amount, currency, tokens } = v as Record<string, unknown>;
  if (typeof amount !== 'number' || !Number.isFinite(amount) || amount < 0) return undefined;
  if (typeof currency !== 'string' || !/^[A-Z]{3}$/.test(currency)) return undefined;
  const t = typeof tokens === 'number' && Number.isFinite(tokens) && tokens >= 0 ? Math.round(tokens) : undefined;
  return { amount, currency, ...(t !== undefined ? { tokens: t } : {}) };
}

/** The meter VANTAGE_RUN_COST names, as words split on spaces, or none when it is unset. */
export function costCommand(command: string | undefined, log: (line: string) => void, timeoutMs = COST_TIMEOUT_MS): CostOf | undefined {
  const argv = command?.trim().split(/\s+/).filter(Boolean) ?? [];
  if (!argv.length) return undefined;
  const [file, ...args] = argv as [string, ...string[]];
  return (run) =>
    new Promise((done) => {
      if (!RUN_ID.test(run)) return done(undefined);
      execFile(file, [...args, run], { timeout: timeoutMs, maxBuffer: 64 * 1024 }, (err, stdout) => {
        if (err) {
          log(`vantage: the run's cost was not read from ${file}: ${err.message.split('\n')[0]}`);
          return done(undefined);
        }
        const cost = parseCost(stdout);
        if (!cost) log(`vantage: ${file} answered no cost for run ${run}`);
        done(cost);
      });
    });
}
