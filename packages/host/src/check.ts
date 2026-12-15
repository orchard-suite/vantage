/**
 * The suite as a command: it starts a host that is a command, talks the
 * contract to it on its input and output, and says which cases passed.
 * `vantage host check` runs it, and so does the one-file build a host's
 * own repository keeps (`check-main.ts`).
 */
import { CASES, runSuite } from './suite.ts';
import { commandWire } from './wire.ts';

export const CHECK_HELP = `host check --person <address> [--wait <seconds>] [--only <words>] -- <command> [arguments]
                  Hold a host to the host contract (ORC-0077): start <command>, speak the contract on its input and
                  output as the hub would, and say which of the suite's cases passed. --person is who the host was
                  started for. --wait is how long a case waits for a frame (10; a host with a real model needs 120).
                  --only runs the cases whose name holds the words. Exits 1 when a case fails.`;

/** Runs the suite against a command; answers the exit code. */
export async function checkCommand(argv: readonly string[], log: (line: string) => void = console.log): Promise<number> {
  const split = argv.indexOf('--');
  const flags = split < 0 ? argv : argv.slice(0, split);
  const command = split < 0 ? [] : argv.slice(split + 1);
  const flag = (name: string): string | undefined => {
    const at = flags.indexOf(name);
    return at >= 0 ? flags[at + 1] : undefined;
  };
  const person = flag('--person');
  const wait = Number(flag('--wait') ?? 10);
  if (!person || command.length === 0 || !Number.isFinite(wait) || wait <= 0) {
    log(CHECK_HELP);
    return 2;
  }
  const only = flag('--only');
  const report = await runSuite({ open: () => commandWire(command), person, waitMs: wait * 1000, only, log });
  const ran = report.passed.length + report.failed.length;
  log(`${report.passed.length} of ${ran} cases passed${only ? ` (${CASES.length - ran} not run)` : ''}.`);
  return report.failed.length || ran === 0 ? 1 : 0;
}
