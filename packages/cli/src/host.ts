/**
 * `vantage host`: the host contract's commands (ORC-0077). `check` holds a
 * host to the contract. `on`, `off`, and `list` name this machine as a host
 * of its person's own conversations, and `run` holds this machine's line
 * to the hub with the runner at its end, for a machine with no listener:
 * the listener the plugin sets up holds the same line itself (ORC-1027).
 * A person names a machine on the hub as well, under Your machines on
 * Tokens and connections.
 */
import { homedir } from 'node:os';
import { join } from 'node:path';
import { carry, CHECK_HELP, checkCommand, commandWire, hubLine } from '@vantage/host';
import { machineName, readHubLink, restOf, type HubLink } from '@vantage/mcp';
import { findProgram } from './programs.ts';

export const HOST_HELP = `  host on         Name this machine as a host: a conversation you start on it in Sprout runs here, in the agent
                  this machine has, with your own sign-ins. Refused where the hub's admins have not let people.
  host off        Take this machine away as a host. Its conversations keep their words, and run nowhere.
  host list       The machines you named, and whether the hub reaches each now.
  host run        Hold this machine's line to the hub until stopped, where no listener runs. The listener the
                  plugin sets up holds the same line by itself.
  ${CHECK_HELP}`;

/** How long the loop waits before it looks again: for the machine to be named, or to start a runner that ended. */
const LOOK_MS = 15_000;

interface Named {
  readonly person: string;
  readonly hosts: readonly { readonly machine: string; readonly agent?: string; readonly here: boolean }[];
}

/**
 * The host this machine runs for a person: the command its person set in
 * `VANTAGE_HOST_COMMAND` (`{person}` stands for their address), or the
 * runner where its installer puts it.
 */
export function hostArgv(person: string, env: NodeJS.ProcessEnv = process.env): string[] | undefined {
  const own = env['VANTAGE_HOST_COMMAND']?.trim();
  if (own) return own.split(/\s+/).map((word) => word.replaceAll('{person}', person));
  const runner = findProgram('graft-runner', [join(homedir(), '.local', 'bin', 'graft-runner'), '/opt/homebrew/bin/graft-runner', '/usr/local/bin/graft-runner'], env);
  return runner ? [runner, '--person', person] : undefined;
}

export interface HostLoop {
  readonly link: HubLink;
  readonly machine: string;
  readonly signal: AbortSignal;
  readonly log: (line: string) => void;
  readonly env?: NodeJS.ProcessEnv;
  /** How long to wait before looking again; a test makes it short. */
  readonly lookMs?: number;
}

const pause = (ms: number, signal: AbortSignal): Promise<void> =>
  new Promise((resolve) => {
    if (signal.aborted) return resolve();
    const done = (): void => {
      clearTimeout(timer);
      resolve();
    };
    const timer = setTimeout(done, ms);
    signal.addEventListener('abort', done, { once: true });
  });

/**
 * Holds this machine's line to the hub while its person names it as a
 * host: starts the runner, carries the contract's frames both ways, and
 * starts the runner again when it ends. A machine nobody named costs one
 * small read each time it looks.
 */
export async function hostLoop(o: HostLoop): Promise<void> {
  const env = o.env ?? process.env;
  const rest = restOf(o.link);
  let said = '';
  // Each state is said once, not on every look.
  const say = (line: string): void => {
    if (line !== said) o.log(line);
    said = line;
  };
  while (!o.signal.aborted) {
    try {
      const named = (await (await rest('GET', '/hosts')).json()) as Named;
      if (named.hosts.some((h) => h.machine === o.machine)) {
        const argv = hostArgv(named.person, env);
        if (!argv) say('vantage host: this machine is named as a host, and has no runner: install graft-runner, or set VANTAGE_HOST_COMMAND');
        else {
          say(`vantage host: ${o.machine} runs ${named.person}'s conversations with ${argv[0]}`);
          const how = await carry({ start: () => commandWire(argv, env), line: hubLine({ url: o.link.url, token: o.link.token, machine: o.machine }), signal: o.signal, log: o.log });
          if (!o.signal.aborted) o.log(how === 'refused' ? 'vantage host: the hub no longer holds this machine as a host' : 'vantage host: the runner ended; starting it again');
          said = '';
        }
      } else say(`vantage host: ${o.machine} is not named as a host; vantage host on names it, or Your machines on the hub's Tokens and connections`);
    } catch (err) {
      say(`vantage host: could not reach the hub: ${(err as Error).message}`);
    }
    await pause(o.lookMs ?? LOOK_MS, o.signal);
  }
}

export async function hostCommand(argv: readonly string[], env: NodeJS.ProcessEnv = process.env): Promise<number> {
  const verb = argv[0];
  if (verb === 'check') return checkCommand(argv.slice(1));
  if (verb !== 'on' && verb !== 'off' && verb !== 'list' && verb !== 'run') {
    console.log(HOST_HELP);
    return 2;
  }
  const link = readHubLink(env);
  if (!link) throw new Error('this machine is not signed in to a hub: run vantage login <url> first');
  const rest = restOf(link);
  const machine = machineName();
  const at = `/hosts/${encodeURIComponent(machine)}`;
  if (verb === 'on') {
    await rest('PUT', at);
    const named = (await (await rest('GET', '/hosts')).json()) as Named;
    console.log(`vantage host: ${machine} is a host of your conversations. Start one on it in Sprout.`);
    if (!hostArgv(named.person, env)) console.log('vantage host: this machine has no runner yet: install graft-runner, or set VANTAGE_HOST_COMMAND.');
    console.log('vantage host: the listener the plugin set up holds its line to the hub, or vantage host run does until stopped.');
    return 0;
  }
  if (verb === 'off') {
    const { removed } = (await (await rest('DELETE', at)).json()) as { removed: boolean };
    console.log(removed ? `vantage host: ${machine} is no longer a host` : `vantage host: ${machine} was not a host`);
    return 0;
  }
  if (verb === 'list') {
    const { hosts } = (await (await rest('GET', '/hosts')).json()) as Named;
    if (hosts.length === 0) console.log('no machine of yours is a host');
    for (const h of hosts) console.log(`${h.machine}  ${h.here ? 'here' : 'away'}${h.agent ? `  ${h.agent}` : ''}${h.machine === machine ? '  (this machine)' : ''}`);
    return 0;
  }
  const stop = new AbortController();
  for (const s of ['SIGINT', 'SIGTERM'] as const) process.once(s, () => stop.abort());
  await hostLoop({ link, machine, signal: stop.signal, env, log: (line) => void process.stderr.write(`${new Date().toISOString()} ${line}\n`) });
  return 0;
}
