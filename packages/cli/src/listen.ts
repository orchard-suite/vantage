/**
 * `vantage listen`: the opt-in listener on a person's own machine
 * (ORCR-233). `--install` sets it up with one command, as a login agent
 * that runs while the machine is awake (launchd on a Mac, a systemd user
 * unit on Linux); `--uninstall` takes it away and tells the hub. With no
 * flag it runs: it beats every fifteen seconds and resumes each session
 * of this machine whose wait ended. While its person names the machine as
 * a host (ORC-0077), it also holds the machine's line to the hub, with the
 * runner at its end. It starts through a small launcher
 * that reads the plugin's newest folder, and it stops when that folder
 * moves, so the login agent starts it again on the new code.
 */
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { hubConfigPath, listenOnce, machineName, readHubLink, restOf, Sent, type Programs } from '@vantage/mcp';
import { hostLoop } from './host.ts';
import { findProgram } from './programs.ts';

/** How often the listener beats: the same as a bridge, so the hub knows within a minute that the machine slept or woke. */
const BEAT_MS = 15_000;
const LABEL = 'dev.vantage.listener';

/** Where the listener keeps its files: beside the hub link. */
export function listenerDir(env: NodeJS.ProcessEnv = process.env): string {
  return dirname(hubConfigPath(env));
}

interface Setup {
  readonly root: string;
  readonly machine: string;
  readonly programs: Programs;
}

const setupPath = (dir: string): string => join(dir, 'listener.json');
/** The plugin folder the bridge last ran from; the bridge's start script writes it while a listener is installed. */
const rootPath = (dir: string): string => join(dir, 'plugin-root');

/** This checkout's root: the folder that holds packages/. */
const ownRoot = (): string => resolve(import.meta.dir, '../../..');

/** The programs this machine resumes sessions with. */
export function programsOf(env: NodeJS.ProcessEnv = process.env): Programs {
  const t3 = findProgram('t3', [env['T3CODE_CLI_PATH'], join(homedir(), '.t3', 'bin', 't3')], env);
  const claude = findProgram('claude', [join(homedir(), '.local', 'bin', 'claude'), '/opt/homebrew/bin/claude', '/usr/local/bin/claude'], env);
  return { ...(t3 ? { t3 } : {}), ...(claude ? { claude } : {}) };
}

/** The launcher the login agent runs: the newest plugin folder the bridge ran from, else the one it was installed from. */
function launcher(dir: string, root: string): string {
  return `#!/bin/sh
# Starts the Vantage listener (ORCR-233) from the plugin folder the bridge last ran from.
root="$(cat "${rootPath(dir)}" 2>/dev/null || true)"
[ -d "$root/packages/cli" ] || root="${root}"
exec "${process.execPath}" "$root/packages/cli/src/main.ts" listen
`;
}

function plist(script: string, path: string, logFile: string): string {
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>${LABEL}</string>
  <key>ProgramArguments</key><array><string>/bin/sh</string><string>${script}</string></array>
  <key>EnvironmentVariables</key><dict><key>PATH</key><string>${path}</string></dict>
  <key>RunAtLoad</key><true/>
  <key>KeepAlive</key><true/>
  <key>ThrottleInterval</key><integer>30</integer>
  <key>StandardOutPath</key><string>${logFile}</string>
  <key>StandardErrorPath</key><string>${logFile}</string>
</dict>
</plist>
`;
}

function unit(script: string, path: string): string {
  return `[Unit]
Description=Vantage listener: resumes this machine's sessions when a wait ends

[Service]
ExecStart=/bin/sh ${script}
Environment=PATH=${path}
Restart=always
RestartSec=30

[Install]
WantedBy=default.target
`;
}

const plistPath = (): string => join(homedir(), 'Library', 'LaunchAgents', `${LABEL}.plist`);
const unitPath = (): string => join(homedir(), '.config', 'systemd', 'user', 'vantage-listener.service');
const quietly = (cmd: string, args: string[]): void => {
  try {
    execFileSync(cmd, args, { stdio: 'ignore' });
  } catch {
    // Not loaded yet, or already gone.
  }
};

/** Sets the listener up on this machine and starts it. Answers the line to print. */
export function install(env: NodeJS.ProcessEnv = process.env): string {
  if (!readHubLink(env)) throw new Error('this machine is not signed in to a hub: run vantage login <url> first');
  const dir = listenerDir(env);
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const programs = programsOf(env);
  if (!programs.t3 && !programs.claude) throw new Error('found neither the t3 command of T3 Code nor claude; the listener resumes sessions in those');
  const root = ownRoot();
  const setup: Setup = { root, machine: machineName(), programs };
  writeFileSync(setupPath(dir), `${JSON.stringify(setup, null, 2)}\n`, { mode: 0o600 });
  writeFileSync(rootPath(dir), `${root}\n`);
  const script = join(dir, 'listen.sh');
  writeFileSync(script, launcher(dir, root), { mode: 0o700 });
  const path = [...new Set([dirname(process.execPath), ...Object.values(programs).map((p) => dirname(p)), '/usr/bin', '/bin', '/usr/sbin', '/sbin'])].join(':');
  const apps = Object.keys(programs).join(' and ');
  if (process.platform === 'darwin') {
    const file = plistPath();
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, plist(script, path, join(homedir(), 'Library', 'Logs', 'vantage-listener.log')));
    const uid = String(process.getuid?.() ?? '');
    quietly('launchctl', ['bootout', `gui/${uid}/${LABEL}`]);
    execFileSync('launchctl', ['bootstrap', `gui/${uid}`, file]);
    return `vantage listen: installed on ${setup.machine}; it resumes this machine's ${apps} sessions when a wait ends. Log: ~/Library/Logs/vantage-listener.log`;
  }
  const file = unitPath();
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, unit(script, path));
  execFileSync('systemctl', ['--user', 'daemon-reload']);
  execFileSync('systemctl', ['--user', 'enable', '--now', 'vantage-listener.service']);
  return `vantage listen: installed on ${setup.machine}; it resumes this machine's ${apps} sessions when a wait ends. Log: journalctl --user -u vantage-listener`;
}

/** Takes the listener away from this machine, and tells the hub its sessions no longer wait for it. */
export async function uninstall(env: NodeJS.ProcessEnv = process.env): Promise<string> {
  const dir = listenerDir(env);
  if (process.platform === 'darwin') {
    quietly('launchctl', ['bootout', `gui/${String(process.getuid?.() ?? '')}/${LABEL}`]);
    rmSync(plistPath(), { force: true });
  } else {
    quietly('systemctl', ['--user', 'disable', '--now', 'vantage-listener.service']);
    rmSync(unitPath(), { force: true });
  }
  for (const f of ['listener.json', 'plugin-root', 'listen.sh', 'listener-sent.json']) rmSync(join(dir, f), { force: true });
  const link = readHubLink(env);
  if (link) await restOf(link)('DELETE', `/listeners/${encodeURIComponent(machineName())}`).catch(() => undefined);
  return 'vantage listen: removed from this machine';
}

/** Runs the listener: one beat now and every fifteen seconds, until the plugin folder moves. With `once`, one beat. */
export async function listen(env: NodeJS.ProcessEnv = process.env, once = false): Promise<number> {
  const link = readHubLink(env);
  if (!link) throw new Error('this machine is not signed in to a hub: run vantage login <url> first');
  const dir = listenerDir(env);
  const setup = existsSync(setupPath(dir)) ? (JSON.parse(readFileSync(setupPath(dir), 'utf8')) as Setup) : undefined;
  const programs = setup?.programs ?? programsOf(env);
  const machine = setup?.machine ?? machineName();
  const sent = new Sent(join(dir, 'listener-sent.json'));
  const rest = restOf(link);
  const log = (line: string): void => void process.stderr.write(`${new Date().toISOString()} ${line}\n`);
  const started = existsSync(rootPath(dir)) ? readFileSync(rootPath(dir), 'utf8').trim() : undefined;
  log(`vantage listen: listening on ${machine} for ${Object.keys(programs).join(', ')} sessions`);
  // The machine's line as a host runs beside the beats, and ends with them.
  const ending = new AbortController();
  const hosting = once ? Promise.resolve() : hostLoop({ link, machine, signal: ending.signal, env, log });
  const end = async (code: number): Promise<number> => {
    ending.abort();
    await hosting;
    return code;
  };
  for (;;) {
    try {
      const resumed = await listenOnce({ rest, machine, programs, sent, log });
      if (once) {
        process.stdout.write(resumed.length ? `resumed ${resumed.join(', ')}\n` : 'nothing to resume\n');
        return 0;
      }
    } catch (err) {
      log(`vantage listen: the beat did not reach the hub: ${(err as Error).message}`);
      if (once) return 1;
    }
    // The plugin moved to a new folder: stop, and the login agent starts the listener again from there.
    if (started && existsSync(rootPath(dir)) && readFileSync(rootPath(dir), 'utf8').trim() !== started) {
      log('vantage listen: the plugin moved; starting again from its new folder');
      return end(0);
    }
    await new Promise((r) => setTimeout(r, BEAT_MS));
  }
}
