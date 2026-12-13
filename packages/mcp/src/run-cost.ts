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
export { COST_TIMEOUT_MS, costCommand, parseCost, priceActions } from './run-meter.mjs';
export type { CostOf, Metered, RunCost } from './run-meter.mjs';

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
