// upstream: t3code timeline.work@6628e205ec27a2f2b179def12fdceba4525dd5e3
/**
 * One step Sprout took on the way to an answer, as the work log reads it:
 * a thought, or a tool call with where it stands. A conversation's thinking
 * and tool rows become these, so the rules that name, group, and count
 * steps never read the conversation itself.
 */
import type { EntryOf } from '../state/conversation.ts';

export type WorkStatus = 'inProgress' | 'completed' | 'failed' | 'stopped';

/** The MCP server a tool came from, when it is not the hub's own door. */
export interface ToolSource {
  readonly key: string;
  readonly name: string;
}

interface Step {
  readonly id: string;
  readonly createdAt: string;
  readonly turn: string;
  readonly status: WorkStatus;
}

export type WorkLogEntry =
  | (Step & { readonly itemType: 'reasoning'; readonly detail: string })
  | (Step & {
      readonly itemType: 'tool';
      /** The tool's own name, without its server: a tool called through the hub's `vantage_tool` is that tool. */
      readonly toolName: string;
      /** The hub served it. */
      readonly hub: boolean;
      readonly source?: ToolSource;
      readonly input: unknown;
      /** What it answered, once it has. */
      readonly output?: string;
    });

export type WorkLogEntryOf<K extends WorkLogEntry['itemType']> = Extract<WorkLogEntry, { readonly itemType: K }>;

/** The names the hub has among a conversation's MCP servers: its door or the shelf's `vantage` tool, a job's `hub` tool, and its plugin's server. */
const HUB_SERVERS: ReadonlySet<string> = new Set(['vantage', 'hub', 'plugin_vantage_vantage']);
/** The hub tool that calls any other by name. */
const HUB_CALL = 'vantage_tool';
const MCP_NAME = /^mcp__(.+?)__(.+)$/;

const asRecord = (value: unknown): Record<string, unknown> | undefined => (typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : undefined);

/** A server's name as a person reads it: `shop-mail` is Shop mail. */
function sourceName(server: string): string {
  const words = server.replace(/[-_]+/g, ' ').trim();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/** Which tool a call names, and who serves it. */
export function resolveToolCall(name: string, input: unknown): Pick<WorkLogEntryOf<'tool'>, 'toolName' | 'hub' | 'source' | 'input'> {
  const [, server, tool] = MCP_NAME.exec(name) ?? [];
  if (server === undefined || tool === undefined) return { toolName: name, hub: false, input };
  if (!HUB_SERVERS.has(server)) return { toolName: tool, hub: false, source: { key: `mcp:${server}`, name: sourceName(server) }, input };
  const inner = tool === HUB_CALL ? asRecord(input) : undefined;
  return typeof inner?.['tool'] === 'string' ? { toolName: inner['tool'], hub: true, input: inner['arguments'] } : { toolName: tool, hub: true, input };
}

type Source = EntryOf<'thinking' | 'tool'>;

/** One step per row and standing, so a step that did not change is the same value on every reading. */
const made = new WeakMap<Source, Partial<Record<WorkStatus, WorkLogEntry>>>();

function statusOf(entry: Source, turnOpen: boolean, last: boolean): WorkStatus {
  if (entry.kind === 'thinking') return turnOpen && last ? 'inProgress' : 'completed';
  if (entry.ended) return entry.ended.error ? 'failed' : 'completed';
  // A call with no answer is still running while its turn is; once the turn ended, it never finished.
  return turnOpen ? 'inProgress' : 'stopped';
}

/**
 * A thinking or tool row of the conversation as a step of the work log.
 * `turnOpen` says its turn is still at work, and `last` that nothing came
 * after it.
 */
export function workEntryOf(entry: Source, turnOpen: boolean, last: boolean): WorkLogEntry {
  const status = statusOf(entry, turnOpen, last);
  const known = made.get(entry) ?? {};
  const had = known[status];
  if (had) return had;
  const step: Step = { id: entry.id, createdAt: entry.at, turn: entry.turn, status };
  const next: WorkLogEntry = entry.kind === 'thinking' ? { ...step, itemType: 'reasoning', detail: entry.text } : { ...step, itemType: 'tool', ...resolveToolCall(entry.name, entry.input), ...(entry.ended ? { output: entry.ended.output } : {}) };
  made.set(entry, { ...known, [status]: next });
  return next;
}
