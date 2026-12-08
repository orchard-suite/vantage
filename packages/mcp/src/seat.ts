/**
 * Where a session sits (ORC-1021): the machine, the app it runs in, that
 * app's own session id, a desktop app's thread, and the folder it started
 * in. The bridge sends it with its run's beat, and a listener on the same
 * machine resumes the session by it when a wait it made ends.
 */
import { hostname } from 'node:os';
import { sessionRun } from './run-cost.ts';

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

/** The seat of the session this process serves, from what its runtime put in the environment. */
export function seatOf(env: NodeJS.ProcessEnv = process.env, dir: string = env['VANTAGE_SESSION_DIR'] ?? process.cwd(), host?: string): Seat {
  const session = sessionRun(env);
  const thread = env['T3CODE_THREAD_ID']?.trim() || undefined;
  const app: App | undefined = thread ? 't3' : session ? 'claude' : undefined;
  return { machine: machineName(host), ...(app ? { app } : {}), ...(session ? { session } : {}), ...(thread ? { thread } : {}), dir };
}
