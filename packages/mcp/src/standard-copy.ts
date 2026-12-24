/**
 * The copy on disk of the standard that binds a repository's work
 * (VAN-5007). The session hook (scripts/standard-check.sh) resolves the
 * repository to its workspace and asks the hub (`POST /session/standard`)
 * for the folder to keep in the user's cache: the hub's text, with its
 * profile before its lines, stamped with the version held and when it was
 * fetched, and the working copy's manifest. It answers one line. When the
 * hub cannot be reached the hook says how old the copy is, and it never
 * passes as current.
 */
import { existsSync, readdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { copies, type Copy } from './workcopy.ts';

const safe = (s: string): string => s.replace(/[^A-Za-z0-9._@-]/g, '-');

/** The folder of one hub's standard copies in the user's cache. */
export function standardCacheRoot(hub: string, env: Record<string, string | undefined> = process.env): string {
  const base = env['XDG_CACHE_HOME'] || join(homedir(), '.cache');
  return join(base, 'vantage', 'standards', safe(new URL(hub).host));
}

/** The folder, under a hub's root, of the working copy that holds a workspace's binding standard. */
export const standardFolder = (workspace: string): string => safe(workspace);

/** The working copy that holds a workspace's binding standard. */
export const standardCacheDir = (hub: string, workspace: string, env?: Record<string, string | undefined>): string => join(standardCacheRoot(hub, env), standardFolder(workspace));

/** How long ago, in the largest whole unit. */
export function age(since: Date, now: Date): string {
  const minutes = Math.max(0, Math.floor((now.getTime() - since.getTime()) / 60_000));
  const unit = (n: number, word: string): string => `${n} ${word}${n === 1 ? '' : 's'} ago`;
  if (minutes < 1) return 'just now';
  if (minutes < 60) return unit(minutes, 'minute');
  if (minutes < 48 * 60) return unit(Math.floor(minutes / 60), 'hour');
  return unit(Math.floor(minutes / 1440), 'day');
}

/** One header value of the copy's text, such as its edition or how many lines it holds. */
function headerValue(text: string, key: string): string | undefined {
  const end = text.startsWith('---\n') ? text.indexOf('\n---\n', 3) : -1;
  return end < 0 ? undefined : new RegExp(`^${key}: (.*)$`, 'm').exec(text.slice(0, end))?.[1];
}

const counted = (n: string | undefined): string => `${n ?? 0} line${n === '1' ? '' : 's'}`;

/** The line a session starts with in a repository: how many lines of which standard bind it, and where its copy is. */
export function standardLine(address: string, version: string, text: string, path: string): string {
  const lines = headerValue(text, 'lines');
  return `Vantage: ${counted(lines)} of ${address} (edition ${headerValue(text, 'edition') ?? 'none'}) bind${lines === '1' ? 's' : ''} this repository; the copy is ${path}. Before a write, a plan, or a recommendation, vantage_read ${address} with held { "${address}": "${version}" }.`;
}

/** Every stamped copy of one hub's standards on this machine, across its workspaces' folders. */
export function cachedStandards(hub: string, env?: Record<string, string | undefined>): Copy[] {
  const root = standardCacheRoot(hub, env);
  if (!existsSync(root)) return [];
  return readdirSync(root).flatMap((name) => copies(join(root, name)));
}

/** For a read the hub did not answer, a line for each copy on disk of an address it asked for: how old it is. */
export function staleCopies(hub: string, addresses: readonly string[], now: Date, env?: Record<string, string | undefined>): string[] {
  const asked = new Set(addresses.map((a) => a.split('#')[0]!));
  return cachedStandards(hub, env)
    .filter((c) => asked.has(c.address))
    .map((c) => `your copy of ${c.address} at ${c.path} was fetched ${age(c.fetched, now)} and holds ${c.version}; it is not confirmed current`);
}
