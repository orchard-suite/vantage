/**
 * Where a session sits (ORC-1021): the machine, the app it runs in, that
 * app's own session id, a desktop app's thread, and the folder it started
 * in. The bridge sends it with its run's beat, and a listener on the same
 * machine resumes the session by it when a wait it made ends.
 */
import { execFileSync } from 'node:child_process';
import { hostname } from 'node:os';
import { basename } from 'node:path';
import { sessionRun } from './session-run.ts';

export interface Seat {
  readonly machine: string;
  readonly app?: string;
  readonly session?: string;
  readonly thread?: string;
  readonly dir?: string;
}

/** This machine's name, as both the bridge and the listener say it: its host name, lower case, without a local suffix. */
export function machineName(host: string = hostname()): string {
  return host.trim().toLowerCase().replace(/\.(local|lan|home)$/, '');
}

/** The apps a listener resumes a session in: a desktop agent app's thread by its own send, and a terminal agent's session by its id. */
export const APPS = ['t3', 'claude'] as const;
export type App = (typeof APPS)[number];

/** The command names of this process's parents, nearest first. */
export type Ancestry = () => readonly string[];

/** Reads this process's parents from the process table, nearest first; none where it cannot. */
export const processAncestry: Ancestry = () => {
  const names: string[] = [];
  let pid = process.ppid;
  try {
    for (let i = 0; i < 64 && pid > 1; i++) {
      const [ppid, ...comm] = execFileSync('ps', ['-o', 'ppid=,comm=', '-p', String(pid)], { encoding: 'utf8' }).trim().split(/\s+/);
      names.push(comm.join(' '));
      pid = Number(ppid);
    }
  } catch {
    // No process table to read: the seat keeps what the environment says.
  }
  return names;
};

/**
 * Whether this session runs inside another agent session, as a session
 * an agent started from its own shell does. It inherits the outer
 * session's environment, so the desktop app's thread there is not its own.
 */
const nested = (ancestry: Ancestry): boolean => ancestry().filter((name) => basename(name) === 'claude').length > 1;

/** The seat of the session this process serves, from what its runtime put in the environment. */
export function seatOf(env: NodeJS.ProcessEnv = process.env, dir: string = env['VANTAGE_SESSION_DIR'] ?? process.cwd(), host?: string, ancestry: Ancestry = processAncestry): Seat {
  const session = sessionRun(env);
  const named = env['T3CODE_THREAD_ID']?.trim() || undefined;
  const thread = named && !nested(ancestry) ? named : undefined;
  const app: App | undefined = thread ? 't3' : session ? 'claude' : undefined;
  return { machine: machineName(host), ...(app ? { app } : {}), ...(session ? { session } : {}), ...(thread ? { thread } : {}), dir };
}
