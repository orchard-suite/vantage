/**
 * What a call to one of an agent's own tools reads as: "Changing stop.tsx",
 * "Run the slip tests", never as a command and never by the tool's name. No
 * hub serves these tools, and T3 Code's own work log has no such words. A
 * program is said by what the agent wrote it is for.
 */
import type { WorkStatus } from './entry.ts';

export interface OwnTool {
  /** How a group counts the call; nothing for one that is neither read, search, nor change. */
  readonly action?: 'read' | 'search' | 'edit';
  /** The verb as an order, at work, and done; nothing where the agent's own words say it whole. */
  readonly verb?: readonly [base: string, running: string, done: string];
  /** What the call names, in the agent's words or the file's. */
  readonly object: (input: unknown) => string;
}

const field = (input: unknown, name: string): string | undefined => {
  const value = typeof input === 'object' && input !== null ? (input as Readonly<Record<string, unknown>>)[name] : undefined;
  return typeof value === 'string' && value.trim() ? value.trim() : undefined;
};
/** The file a call works on, by its whole path. */
export const ownFile = (input: unknown): string | undefined => field(input, 'file_path') ?? field(input, 'notebook_path');
/** A file by its own name, with no folder before it. */
const file = (input: unknown): string => ownFile(input)?.split('/').at(-1) ?? 'a file';
const cap = (s: string): string => `${s.charAt(0).toUpperCase()}${s.slice(1)}`;
const small = (s: string): string => (/^[A-Z][a-z]/.test(s) ? `${s.charAt(0).toLowerCase()}${s.slice(1)}` : s);

const READ = ['read', 'Reading', 'Read'] as const;
const CHANGE = { action: 'edit', verb: ['change', 'Changing', 'Changed'], object: file } as const;
const SEARCH = ['search', 'Searching', 'Searched'] as const;
const HAND: OwnTool = { object: (i) => field(i, 'description') ?? 'hand out a part' };

const OWN: ReadonlyMap<string, OwnTool> = new Map<string, OwnTool>([
  ['Bash', { object: (i) => field(i, 'description') ?? 'run a program' }],
  ['Read', { action: 'read', verb: READ, object: file }],
  ['Edit', CHANGE],
  ['MultiEdit', CHANGE],
  ['NotebookEdit', CHANGE],
  ['Write', { action: 'edit', verb: ['write', 'Writing', 'Wrote'], object: file }],
  ['Grep', { action: 'search', verb: SEARCH, object: () => 'the files' }],
  ['Glob', { action: 'search', verb: ['look for', 'Looking for', 'Looked for'], object: () => 'files' }],
  ['WebSearch', { action: 'search', verb: SEARCH, object: (i) => (field(i, 'query') ? `for “${field(i, 'query')}”` : 'for something') }],
  ['WebFetch', { action: 'read', verb: READ, object: () => 'a page' }],
  ['ToolSearch', { verb: ['look up', 'Looking up', 'Looked up'], object: () => 'its tools' }],
  ['Task', HAND],
  ['Agent', HAND],
]);

export const ownTool = (name: string): OwnTool | undefined => OWN.get(name);

/** The call as one line, in the tense its standing asks for. */
export function ownToolSentence(tool: OwnTool, input: unknown, status: WorkStatus): string {
  const object = tool.object(input);
  const order = tool.verb ? `${tool.verb[0]} ${object}` : small(object);
  if (status === 'failed') return `Failed to ${order}`;
  if (status === 'stopped') return `Stopped: ${order}`;
  return tool.verb ? `${tool.verb[status === 'inProgress' ? 1 : 2]} ${object}` : cap(object);
}
