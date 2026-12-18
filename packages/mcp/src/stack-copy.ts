/**
 * This machine's copy of the person's stack of instructions (ORC-0080
 * point 7): the same layers, lowest first, that every conversation the hub
 * opens for them reads. The plugin's session-start hook refreshes it in two
 * parts. The part every session reads alike, the estate's and the
 * person's, goes between two marker lines into the user memory file the
 * runtime loads (`~/.claude/CLAUDE.md`, or the file `VANTAGE_STACK_INTO`
 * names). The part that follows where a session works, its domains and its
 * program, is handed to that session alone as the hook's own words, so two
 * sessions in two programs never read each other's. When the hub does not
 * answer, the copies stay and the line says how old they are.
 */
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import type { Rest } from './hub-http.ts';
import { age } from './standard-copy.ts';

interface StackAnswer {
  readonly version: string;
  readonly text: string;
  readonly shared?: string;
  readonly session?: string;
  readonly parts: readonly { readonly layer: string; readonly name: string; readonly version: string }[];
}

/** The most a session-start hook's words may hold before the runtime moves them to a file and shows a preview; the status line needs some of it. */
export const SESSION_ROOM = 9_000;

/** The user memory file the stack is written into; a leading ~ is the home folder, as settings that set it write it. */
export function stackInto(env: Record<string, string | undefined> = process.env): string {
  const named = env['VANTAGE_STACK_INTO'];
  return named ? named.replace(/^~(?=\/|$)/, homedir()) : join(homedir(), '.claude', 'CLAUDE.md');
}

/**
 * Writes text into file between the hub's two marker lines, in place of
 * what they held, or at the end where there are none; the rest of the
 * file is the person's and stays as it is. Empty text takes the block out.
 */
export function writeInto(file: string, hub: string, text: string): void {
  const begin = `<!-- vantage stack from ${hub}: written by the Vantage plugin at each session start; edit it in the hub -->`;
  const end = `<!-- end of the vantage stack from ${hub} -->`;
  const was = existsSync(file) ? readFileSync(file, 'utf8') : '';
  const at = was.indexOf(begin);
  const to = at < 0 ? -1 : was.indexOf(end, at);
  const rest = at < 0 || to < 0 ? was : was.slice(0, at) + was.slice(to + end.length);
  const body = rest.replace(/\n{3,}/g, '\n\n').trim();
  const block = text ? `${begin}\n${text.trim()}\n${end}` : '';
  const next = [body, block].filter(Boolean).join('\n\n') + '\n';
  if (next === was) return;
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, next);
}

const safe = (s: string): string => s.replace(/[^a-zA-Z0-9._-]/g, '_');

/** Where the copy of a session's part of the stack lives: one for work in no space (`_`), or one for work in a space. */
export function stackCachePath(hub: string, space?: string, env: Record<string, string | undefined> = process.env): string {
  const base = env['XDG_CACHE_HOME'] || join(homedir(), '.cache');
  return join(base, 'vantage', 'stack', safe(new URL(hub).host), `${space ? safe(space) : '_'}.md`);
}

/** The parts the answer lists, as one short phrase: "estate 3, program shop 2, person standing 1a2b". */
const partsLine = (a: StackAnswer): string => a.parts.map((p) => `${p.layer}${p.name === p.layer ? '' : ` ${p.name}`} ${p.version}`).join(', ');

export interface StackRefresh {
  readonly path: string;
  /** True when the hub's text differs from the copy this machine held before, or none was held. */
  readonly changed: boolean;
  /** One line: the version and its parts, or how old the copy is. */
  readonly line: string;
  /** The session's own part to hand it as it starts: its domains and its program; empty when it has none. */
  readonly session: string;
}

/** The session's part as the hook says it: whole when it fits the hook's room, else where to read it. */
function handed(path: string, text: string): string {
  if (!text) return '';
  if (text.length <= SESSION_ROOM) return text;
  return `This session's own layers of instructions (its domains and its program) are ${text.length} characters, more than a session-start hook may hand over. Read ${path} now, whole: it is part of your instructions, between the organization's and the person's.`;
}

/**
 * Refreshes the person's stack for a session, in a space when one is
 * named: writes the shared part into `into`, keeps the session's part in
 * its copy, and answers that part with one line. A changed shared part
 * says so, since a session that loaded the old one must read the new.
 */
export async function refreshStack(hub: string, rest: Rest, space?: string, now: Date = new Date(), into?: string): Promise<StackRefresh> {
  const path = stackCachePath(hub, space);
  const before = existsSync(path) ? readFileSync(path, 'utf8') : undefined;
  const label = space ? `for work in ${space}` : 'for work in no space';
  try {
    const answer = (await (await rest('GET', `/me/stack${space ? `?space=${encodeURIComponent(space)}` : ''}`)).json()) as StackAnswer;
    // A hub from before the split answers the whole stack as text alone: it all goes to memory, as it did.
    const shared = answer.shared ?? answer.text;
    const session = answer.session ?? '';
    const sharedBefore = into && existsSync(into) ? readFileSync(into, 'utf8') : undefined;
    if (into) writeInto(into, hub, shared);
    const sharedChanged = into ? sharedBefore !== readFileSync(into, 'utf8') : false;
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, session ? `${session}\n` : '');
    const changed = before !== (session ? `${session}\n` : '');
    const what = answer.parts.length ? `version ${answer.version} (${partsLine(answer)})` : 'no layers yet';
    const where = into ? `; the estate's and yours are in ${into}, and this session's own are below` : '';
    return { path, changed, session: handed(path, session), line: `Your instructions from ${hub} ${label}: ${what}${where}.${sharedChanged && sharedBefore !== undefined ? ` The estate's or yours changed since this session loaded ${into}: read that file now; it replaces what was loaded.` : ''}` };
  } catch (e) {
    if (before === undefined) return { path, changed: false, session: '', line: `Your instructions from ${hub} could not be read (${e instanceof Error ? e.message : String(e)}), and this machine holds no copy.` };
    return { path, changed: false, session: handed(path, before.trim()), line: `Your instructions from ${hub} could not be read; this session's own are the copy at ${path}, from ${age(statSync(path).mtime, now)}.` };
  }
}
