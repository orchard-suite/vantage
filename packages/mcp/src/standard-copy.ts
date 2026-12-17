/**
 * The copy on disk of the standard that binds a repository's work
 * (VAN-5007). The session hook resolves the repository to its workspace,
 * asks the hub which standard binds it, and refreshes one file in the
 * user's cache: the hub's text, with its profile before its lines, stamped
 * with the version held and when it was fetched. It answers one line.
 * When the hub cannot be reached the copy says how old it is, and never
 * passes as current.
 */
import { existsSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { checkout, copies, type Copy, type TextApi } from './workcopy.ts';

const safe = (s: string): string => s.replace(/[^A-Za-z0-9._@-]/g, '-');

/** The folder of one hub's standard copies in the user's cache. */
export function standardCacheRoot(hub: string, env: Record<string, string | undefined> = process.env): string {
  const base = env['XDG_CACHE_HOME'] || join(homedir(), '.cache');
  return join(base, 'vantage', 'standards', safe(new URL(hub).host));
}

/** The working copy that holds a workspace's binding standard. */
export const standardCacheDir = (hub: string, workspace: string, env?: Record<string, string | undefined>): string => join(standardCacheRoot(hub, env), safe(workspace));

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
const heldArg = (c: Copy): string => `held { "${c.address}": "${c.version}" }`;

/** What the session is told when the hub did not answer: the copy's age, or that none is here yet. */
export function staleLine(c: Copy | undefined, hub: string, why: string, now: Date): string {
  if (!c) return `Vantage: the hub at ${hub} did not answer (${why}), and no copy of the standard that binds this repository is on this machine yet.`;
  const text = readFileSync(c.path, 'utf8');
  return `Vantage: the hub at ${hub} did not answer (${why}), so the copy of ${c.address} at ${c.path} is not confirmed current: it was fetched ${age(c.fetched, now)} (edition ${headerValue(text, 'edition') ?? 'none'}, ${counted(headerValue(text, 'lines'))}). Read it as stale, and check it with vantage_read ${heldArg(c)} before a write, a plan, or a recommendation.`;
}

export interface StandardHub {
  readonly url: string;
  readonly api: TextApi;
  /** The address of the standard that binds a workspace. */
  readonly bindingOf: (workspace: string) => Promise<string>;
}

/**
 * Refreshes the copy of the standard that binds a workspace and answers
 * the one line the session starts with. A workspace now bound by another
 * scope starts its folder again, so the cache holds one file for it.
 */
export async function refreshStandard(hub: StandardHub, workspace: string, opts: { readonly env?: Record<string, string | undefined>; readonly now?: Date } = {}): Promise<string> {
  const dir = standardCacheDir(hub.url, workspace, opts.env);
  const now = opts.now ?? new Date();
  try {
    const address = await hub.bindingOf(workspace);
    if (copies(dir).some((c) => c.address !== address)) rmSync(dir, { recursive: true, force: true });
    await checkout(hub.api, hub.url, address, dir, now);
    const c = copies(dir).find((x) => x.address === address);
    if (!c) return `Vantage: ${address} could not be copied to ${dir}.`;
    const text = readFileSync(c.path, 'utf8');
    const lines = headerValue(text, 'lines');
    return `Vantage: ${counted(lines)} of ${address} (edition ${headerValue(text, 'edition') ?? 'none'}) bind${lines === '1' ? 's' : ''} this repository; the copy is ${c.path}. Before a write, a plan, or a recommendation, vantage_read ${address} with ${heldArg(c)}.`;
  } catch (err) {
    return staleLine(copies(dir)[0], hub.url, (err as Error).message, now);
  }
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
