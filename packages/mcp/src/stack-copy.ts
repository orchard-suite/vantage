/**
 * This machine's copy of the person's stack of instructions (ORC-0080
 * point 7): the same layers, lowest first, that every conversation the hub
 * opens for them reads. The plugin's session-start hook refreshes it; the
 * person's user memory loads it by an import of its path, so a laptop's
 * agent reads what Sprout reads. When the hub does not answer, the copy
 * stays and the line says how old it is.
 */
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import type { Rest } from './hub-http.ts';
import { age } from './standard-copy.ts';

interface StackAnswer {
  readonly version: string;
  readonly text: string;
  readonly parts: readonly { readonly layer: string; readonly name: string; readonly version: string }[];
}

const safe = (s: string): string => s.replace(/[^a-zA-Z0-9._-]/g, '_');

/** Where the copy of a person's stack lives: one file for every team space (`_`), or one for work in a space. */
export function stackCachePath(hub: string, space?: string, env: Record<string, string | undefined> = process.env): string {
  const base = env['XDG_CACHE_HOME'] || join(homedir(), '.cache');
  return join(base, 'vantage', 'stack', safe(new URL(hub).host), `${space ? safe(space) : '_'}.md`);
}

/** The parts the answer lists, as one short phrase: "estate 3, program shop 2, person standing 1a2b". */
const partsLine = (a: StackAnswer): string => a.parts.map((p) => `${p.layer}${p.name === p.layer ? '' : ` ${p.name}`} ${p.version}`).join(', ');

export interface StackRefresh {
  readonly path: string;
  /** True when the hub's text differs from the copy this machine held before. */
  readonly changed: boolean;
  /** The parts this space's stack adds to the general one: its domains, when the space has any. */
  readonly line: string;
}

/**
 * Refreshes the copy of the person's stack, for a space when one is named,
 * and says one line: its version and parts, or how old the copy is when
 * the hub did not answer. A changed copy says so, since a session that
 * loaded the old one must read the new.
 */
export async function refreshStack(hub: string, rest: Rest, space?: string, now: Date = new Date()): Promise<StackRefresh> {
  const path = stackCachePath(hub, space);
  const before = existsSync(path) ? readFileSync(path, 'utf8') : undefined;
  const label = space ? `for work in ${space}` : 'for every space you belong to';
  try {
    const answer = (await (await rest('GET', `/me/stack${space ? `?space=${encodeURIComponent(space)}` : ''}`)).json()) as StackAnswer;
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, answer.text ? `${answer.text}\n` : '');
    const changed = before !== undefined && before !== (answer.text ? `${answer.text}\n` : '');
    const what = answer.parts.length ? `version ${answer.version} (${partsLine(answer)})` : 'no layers yet';
    return { path, changed, line: `Your instructions from ${hub} ${label}: ${what}, at ${path}.${changed ? ' They changed since this session loaded them: read that file now; it replaces the copy loaded.' : ''}` };
  } catch (e) {
    if (before === undefined) return { path, changed: false, line: `Your instructions from ${hub} could not be read (${e instanceof Error ? e.message : String(e)}), and this machine holds no copy.` };
    return { path, changed: false, line: `Your instructions from ${hub} could not be read; the copy at ${path} is from ${age(statSync(path).mtime, now)}.` };
  }
}
