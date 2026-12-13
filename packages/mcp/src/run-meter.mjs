// The run meter (VAN-3010, VAN-3124), one rule for every way a session
// reaches the hub. A finish that names no cost carries what the estate's
// meter says the run cost, and one that names no seconds how long the run
// worked since this session claimed the item. The estate names the meter
// in VANTAGE_RUN_COST; it runs with the run id, then the claim time when
// known, and prints one JSON line. A meter that fails, is slow, or answers
// nonsense leaves the finish as it was and never holds it.
//
// The bridge imports this file; the remote plugin ships it beside its
// hooks, where the item call's PreToolUse hook runs it as
//   <bun|node> run-meter.mjs hook <claims file> <run>
// with the hook's input on stdin, and prints the call with what the meter
// added. Plain JavaScript with no packages, so either runtime runs it.
import { execFile } from 'node:child_process';
import { readFileSync, renameSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

/** How long a finish waits for the meter. */
export const COST_TIMEOUT_MS = 10_000;

const RUN_ID = /^[A-Za-z0-9._-]{1,100}$/;

/**
 * A cost, and its seconds when given, from the meter's last line, or undefined when it is not one.
 * @param {string} out
 */
export function parseCost(out) {
  let v;
  try {
    v = JSON.parse(out.trim().split('\n').pop() ?? '');
  } catch {
    return undefined;
  }
  if (!v || typeof v !== 'object') return undefined;
  const { amount, currency, tokens, seconds } = v;
  if (typeof amount !== 'number' || !Number.isFinite(amount) || amount < 0) return undefined;
  if (typeof currency !== 'string' || !/^[A-Z]{3}$/.test(currency)) return undefined;
  const t = typeof tokens === 'number' && Number.isFinite(tokens) && tokens >= 0 ? Math.round(tokens) : undefined;
  const cost = { amount, currency, ...(t !== undefined ? { tokens: t } : {}) };
  return typeof seconds === 'number' && Number.isFinite(seconds) && seconds >= 0 ? { cost, seconds: Math.round(seconds) } : { cost };
}

/**
 * The meter a command names, as words split on spaces, or none when it is unset.
 * @param {string | undefined} command
 * @param {(line: string) => void} log
 * @param {number} [timeoutMs]
 */
export function costCommand(command, log, timeoutMs = COST_TIMEOUT_MS) {
  const argv = command?.trim().split(/\s+/).filter(Boolean) ?? [];
  if (!argv.length) return undefined;
  const [file, ...args] = argv;
  /** @type {(run: string, since?: string) => Promise<ReturnType<typeof parseCost>>} */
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

/**
 * Item actions with what the meter says added to each finish that lacks it.
 * `claims` holds when this session claimed each item: a claim sets it, a
 * finish reads it and lets it go.
 * @template {{ item?: string, claim?: unknown, finish?: { seconds?: number, cost?: unknown } }} A
 * @param {readonly A[]} actions
 * @param {Map<string, string>} claims
 * @param {((run: string, since?: string) => Promise<ReturnType<typeof parseCost>>) | undefined} costOf
 * @param {string} run
 * @param {string} now
 * @returns {Promise<A[]>}
 */
export async function priceActions(actions, claims, costOf, run, now) {
  for (const a of actions) if (a.item && a.claim && !claims.has(a.item)) claims.set(a.item, now);
  const priced = await Promise.all(
    actions.map(async (a) => {
      if (!a.finish || !costOf) return a;
      const since = a.item ? claims.get(a.item) : undefined;
      const timed = a.finish.seconds === undefined && since !== undefined;
      if (a.finish.cost && !timed) return a;
      const m = await costOf(run, timed ? since : undefined);
      if (!m) return a;
      // No minute worked reads as the meter not knowing yet, never as a run that took no time.
      return { ...a, finish: { ...a.finish, ...(a.finish.cost ? {} : { cost: m.cost }), ...(timed && m.seconds ? { seconds: m.seconds } : {}) } };
    }),
  );
  for (const a of actions) if (a.item && a.finish) claims.delete(a.item);
  return priced;
}

/**
 * The item actions a hook's tool call carries, and how to put them back:
 * the item tool itself, or the door that calls it by name.
 * @param {string} tool
 * @param {Record<string, any>} input
 */
export function itemCall(tool, input) {
  if (/(^|__)vantage_item$/.test(tool) && Array.isArray(input?.actions)) return { actions: input.actions, with: (actions) => ({ ...input, actions }) };
  if (/(^|__)vantage_tool$/.test(tool) && input?.tool === 'vantage_item' && Array.isArray(input?.arguments?.actions))
    return { actions: input.arguments.actions, with: (actions) => ({ ...input, arguments: { ...input.arguments, actions } }) };
  return undefined;
}

/**
 * The PreToolUse hook: keeps claim times in `claimsFile` and answers the
 * call with the meter's cost and seconds added, or nothing when it adds none.
 * @param {string} hookInput
 * @param {string} claimsFile
 * @param {string} run
 * @param {string | undefined} command
 * @param {(line: string) => void} log
 * @param {string} [now]
 */
export async function hook(hookInput, claimsFile, run, command, log, now = new Date().toISOString()) {
  let event;
  try {
    event = JSON.parse(hookInput);
  } catch {
    return '';
  }
  const call = itemCall(String(event?.tool_name ?? ''), event?.tool_input);
  if (!call) return '';
  /** @type {Map<string, string>} */
  let claims;
  try {
    claims = new Map(Object.entries(JSON.parse(readFileSync(claimsFile, 'utf8'))));
  } catch {
    claims = new Map();
  }
  const before = JSON.stringify([...claims]);
  const priced = await priceActions(call.actions, claims, costCommand(command, log), run, now);
  if (JSON.stringify([...claims]) !== before) {
    writeFileSync(`${claimsFile}.${process.pid}`, JSON.stringify(Object.fromEntries(claims)), { mode: 0o600 });
    renameSync(`${claimsFile}.${process.pid}`, claimsFile);
  }
  if (priced.every((a, i) => a === call.actions[i])) return '';
  return JSON.stringify({ hookSpecificOutput: { hookEventName: 'PreToolUse', updatedInput: call.with(priced) } });
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1] && process.argv[2] === 'hook') {
  const [claimsFile, run] = process.argv.slice(3);
  if (claimsFile && run) {
    const out = await hook(readFileSync(0, 'utf8'), claimsFile, run, process.env.VANTAGE_RUN_COST, (line) => process.stderr.write(`${line}\n`));
    if (out) process.stdout.write(`${out}\n`);
  }
}
