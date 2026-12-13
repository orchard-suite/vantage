/**
 * What a run cost, and how long it worked, asked of the estate's meter when
 * the bridge finishes a run that names no cost or no seconds (VAN-3010,
 * VAN-3124). The estate names a command in VANTAGE_RUN_COST; the bridge
 * runs it with the run id, then the time the item was claimed when it
 * knows it, and reads one JSON line from its output: a cost, and the
 * seconds the run worked since that time. Working time is the minutes the
 * agent used tokens in, so a test suite or a person awaited is not work.
 * A meter that fails, is slow, or answers nonsense leaves both out and
 * never holds a finish.
 */
import { execFile } from 'node:child_process';

/** A run's cost as a run record holds it. */
export interface RunCost {
  readonly amount: number;
  readonly currency: string;
  readonly tokens?: number;
}

/** What the meter says of a run: its cost, and the seconds it worked since the time asked, when it says. */
export interface Metered {
  readonly cost: RunCost;
  readonly seconds?: number;
}

/** Asks what one run cost and how long it worked since `since`; undefined when it cannot say. */
export type CostOf = (run: string, since?: string) => Promise<Metered | undefined>;

/** How long the bridge waits for the meter. */
export const COST_TIMEOUT_MS = 10_000;

const RUN_ID = /^[A-Za-z0-9._-]{1,100}$/;

/**
 * The run this session is: the agent runtime's own session id when it has
 * one, so the estate's meter knows the run by the id it already holds. A
 * session is one run for the life of its process (VAN-3167), so the run
 * the session's first hook kept (VANTAGE_SESSION_RUN, which the launcher
 * reads) comes before the id the runtime names now.
 */
export function sessionRun(env: NodeJS.ProcessEnv = process.env): string | undefined {
  const id = (env.VANTAGE_SESSION_RUN?.trim() || env.CLAUDE_CODE_SESSION_ID)?.trim();
  return id && RUN_ID.test(id) ? id : undefined;
}

/** A cost, and its seconds when given, from the meter's output, or undefined when it is not one. */
export function parseCost(out: string): Metered | undefined {
  let v: unknown;
  try {
    v = JSON.parse(out.trim().split('\n').pop() ?? '');
  } catch {
    return undefined;
  }
  if (!v || typeof v !== 'object') return undefined;
  const { amount, currency, tokens, seconds } = v as Record<string, unknown>;
  if (typeof amount !== 'number' || !Number.isFinite(amount) || amount < 0) return undefined;
  if (typeof currency !== 'string' || !/^[A-Z]{3}$/.test(currency)) return undefined;
  const t = typeof tokens === 'number' && Number.isFinite(tokens) && tokens >= 0 ? Math.round(tokens) : undefined;
  const cost = { amount, currency, ...(t !== undefined ? { tokens: t } : {}) };
  return typeof seconds === 'number' && Number.isFinite(seconds) && seconds >= 0 ? { cost, seconds: Math.round(seconds) } : { cost };
}

/** The meter VANTAGE_RUN_COST names, as words split on spaces, or none when it is unset. It runs with the run id, then `since` when given. */
export function costCommand(command: string | undefined, log: (line: string) => void, timeoutMs = COST_TIMEOUT_MS): CostOf | undefined {
  const argv = command?.trim().split(/\s+/).filter(Boolean) ?? [];
  if (!argv.length) return undefined;
  const [file, ...args] = argv as [string, ...string[]];
  return (run, since) =>
    new Promise((done) => {
      if (!RUN_ID.test(run) || (since !== undefined && Number.isNaN(Date.parse(since)))) return done(undefined);
      execFile(file, [...args, run, ...(since ? [since] : [])], { timeout: timeoutMs, maxBuffer: 64 * 1024 }, (err, stdout) => {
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
