/**
 * What an agent at work does now, in a few plain words, for a surface that
 * shows one line of it: the step its own list says it is on, else the
 * newest thing it did. A program it runs is said by what the agent wrote it
 * is for, never as a command.
 */
import type { Conversation, EntryOf } from '../state/conversation.ts';
import { deriveThreadNow } from '../timeline/status-line.logic.ts';
import { workEntryOf } from './entry.ts';
import { liveWorkEntryLabel } from './presentation.ts';

/** Before its first step. */
export const READY = 'Getting ready';

const field = (input: unknown, name: string): string | undefined => {
  const value = typeof input === 'object' && input !== null ? (input as Readonly<Record<string, unknown>>)[name] : undefined;
  return typeof value === 'string' && value.trim() ? value.trim() : undefined;
};
const cap = (s: string): string => `${s.charAt(0).toUpperCase()}${s.slice(1)}`;
/** A file by its own name, with no folder before it. */
const fileOf = (input: unknown): string => (field(input, 'file_path') ?? field(input, 'notebook_path'))?.split('/').at(-1) ?? 'a file';

/** An agent's own tools, which no hub serves and whose names say little to a person. */
const OWN: Readonly<Record<string, (input: unknown) => string>> = {
  Bash: (i) => cap(field(i, 'description') ?? 'running a program'),
  Read: (i) => `Reading ${fileOf(i)}`,
  Edit: (i) => `Changing ${fileOf(i)}`,
  MultiEdit: (i) => `Changing ${fileOf(i)}`,
  NotebookEdit: (i) => `Changing ${fileOf(i)}`,
  Write: (i) => `Writing ${fileOf(i)}`,
  Grep: () => 'Searching the files',
  Glob: () => 'Looking for files',
  WebSearch: () => 'Searching the web',
  WebFetch: () => 'Reading a web page',
  Task: (i) => cap(field(i, 'description') ?? 'handing out a part'),
  Agent: (i) => cap(field(i, 'description') ?? 'handing out a part'),
};

const toolWords = (entry: EntryOf<'tool'>): string => OWN[entry.name]?.(entry.input) ?? liveWorkEntryLabel(workEntryOf(entry, true, true), true);

/** Its step now, in words. */
export function stepNow(c: Conversation): string {
  const line = deriveThreadNow(c).line;
  if (line) return line.title;
  if (c.state !== 'working') return READY;
  const todo = c.todos.find((t) => t.status === 'in_progress');
  if (todo) return todo.activeForm || todo.content;
  const last = c.entries.at(-1);
  if (last?.kind === 'text') return 'Writing';
  if (last?.kind === 'thinking') return 'Thinking';
  const tool = c.entries.findLast((e): e is EntryOf<'tool'> => e.kind === 'tool');
  return tool ? toolWords(tool) : READY;
}

/** The steps it took itself, not those of its helpers, and when it last began or ended one. */
export function stepsOf(c: Conversation): { readonly count: number; readonly last?: string } {
  const mine = c.entries.filter((e): e is EntryOf<'tool'> => e.kind === 'tool' && e.parent === undefined);
  const last = mine.reduce<string | undefined>((at, e) => [at, e.at, e.ended?.at].reduce((a, b) => (b !== undefined && (a === undefined || b > a) ? b : a)), undefined);
  return { count: mine.length, ...(last ? { last } : {}) };
}

/** How long it has worked, in milliseconds: its ended turns, and the one it is on. The time between turns is no work. */
export function workedMs(turns: Conversation['turns'], now: number): number {
  return turns.reduce((all, t) => all + (t.ended ? t.ended.ms : Math.max(0, now - Date.parse(t.startedAt))), 0);
}

const two = (n: number): string => String(n).padStart(2, '0');

/** A running clock: `8s`, `12m 08s`, `1h 02m`. */
export function clockText(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000));
  if (s < 60) return `${s}s`;
  return s < 3600 ? `${Math.floor(s / 60)}m ${two(s % 60)}s` : `${Math.floor(s / 3600)}h ${two(Math.floor((s % 3600) / 60))}m`;
}

/** A length of work in a row: whole minutes, and never less than one. */
export function minutesText(ms: number): string {
  const m = Math.max(1, Math.floor(ms / 60_000));
  return m < 60 ? `${m}m` : `${Math.floor(m / 60)}h ${two(m % 60)}m`;
}

/** How long ago, in one unit: `4s ago`, `3m ago`, `2h ago`. */
export function agoText(at: string, now: number): string {
  const s = Math.max(0, Math.floor((now - Date.parse(at)) / 1000));
  return s < 60 ? `${s}s ago` : s < 3600 ? `${Math.floor(s / 60)}m ago` : `${Math.floor(s / 3600)}h ago`;
}
