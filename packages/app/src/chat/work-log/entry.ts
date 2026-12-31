// upstream: t3code timeline.work@6628e205ec27a2f2b179def12fdceba4525dd5e3
/**
 * One step Sprout took on the way to an answer, as the work log reads it:
 * a thought, or a tool call with where it stands. A conversation's thinking
 * and tool rows become these, so the rules that name, group, and count
 * steps never read the conversation itself.
 */
import { appNamed, appOfCommand, appOfServer, type SourceApp } from '../../../../hub/src/sprout/apps.ts';
import { seenOf } from '../../../../hub/src/sprout/seen.ts';
import { appOfLinks, hostOf, serverWords } from '../../../../hub/src/sprout/source-apps.ts';
import { hubAct, sentFields, through } from '../../../../hub/src/sprout/watch/act-door.ts';
import type { Entry, EntryOf } from '../state/conversation.ts';

export type WorkStatus = 'inProgress' | 'completed' | 'failed' | 'stopped';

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
      /** What was called, without its server: a tool called through a door is that tool, and a path called through one is its method and path with the ids taken out. */
      readonly toolName: string;
      /** The hub served it. */
      readonly hub: boolean;
      /** The MCP server it came from, when it is not the hub's own door; none for a tool of the agent's own. */
      readonly server?: string;
      /** The app it worked in; none for a step that stays on the agent's own machine. */
      readonly app?: SourceApp;
      readonly input: unknown;
      /** What it answered, once it has. */
      readonly output?: string;
    });

export type WorkLogEntryOf<K extends WorkLogEntry['itemType']> = Extract<WorkLogEntry, { readonly itemType: K }>;

/** The names the hub has among a conversation's MCP servers: its door or the shelf's `vantage` tool, a job's `hub` tool, and its journal's. */
const HUB_SERVERS: ReadonlySet<string> = new Set(['vantage', 'hub', 'hub-person', 'journal', 'vantage-journal']);
/** The tools that carry a call to another: the hub's own, and the plain door of any app. */
const HUB_CALL = 'vantage_tool';
const DOOR = 'call';
const MCP_NAME = /^mcp__(.+?)__(.+)$/;

const asRecord = (value: unknown): Record<string, unknown> | undefined => (typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : undefined);

type Called = Pick<WorkLogEntryOf<'tool'>, 'toolName' | 'hub' | 'server' | 'app' | 'input'>;

/** The page a call to the web opens, as the site it is on. */
function siteOf(input: unknown): SourceApp {
  const url = asRecord(input)?.['url'];
  const site = typeof url === 'string' ? hostOf(url) : undefined;
  return site ? { app: 'web', name: site, site } : appNamed('web');
}

/** One of the agent's own tools. A command is in the app it calls, and a page on its site. */
function ownCall(toolName: string, input: unknown): Called {
  const command = toolName === 'Bash' ? asRecord(input)?.['command'] : undefined;
  const app = toolName === 'WebSearch' ? appNamed('web') : toolName === 'WebFetch' ? siteOf(input) : typeof command === 'string' ? appOfCommand(command) : undefined;
  return { toolName, hub: false, ...(app ? { app } : {}), input };
}

/** Which tool a call names, who serves it, and the app it works in. */
export function resolveToolCall(name: string, input: unknown): Called {
  const [, from, called] = MCP_NAME.exec(name) ?? [];
  if (from === undefined || called === undefined) return ownCall(name, input);
  // A plugin's server is `plugin_<plugin>_<server>`, and the runtime's gate names a tool by its template: `mail_search`.
  const plain = from.replace(/^plugin_.*_/, '');
  const gated = plain === 'gate' ? /^([^_]+)_(.+)$/.exec(called) : null;
  const server = gated?.[1] ?? plain;
  const tool = gated?.[2] ?? called;
  if (HUB_SERVERS.has(server)) {
    const act = tool === HUB_CALL || tool === DOOR ? through(input, true, Infinity) : undefined;
    if (act === undefined) return { toolName: tool, hub: true, app: appNamed('vantage'), input };
    const toolName = hubAct(act);
    return { toolName, hub: true, app: appNamed('vantage'), input: tool === HUB_CALL ? asRecord(input)?.['arguments'] : toolName.includes('/') ? input : sentFields(input) };
  }
  if (server === 'web' && tool === 'fetch') return ownCall('WebFetch', input);
  return { toolName: (tool === DOOR ? through(input, false, Infinity) : undefined) ?? tool, hub: false, server, app: appOfServer(server) ?? { app: server, name: serverWords(server) }, input };
}

/** The app each server's answers linked, for the servers whose own name does not say it: `mail` is Outlook once an answer links a message there. */
export type ServerApps = ReadonlyMap<string, SourceApp>;
const linkedBy = new WeakMap<Source, { readonly server?: string; readonly app?: SourceApp }>();

function linkedApp(entry: EntryOf<'tool'>): { readonly server?: string; readonly app?: SourceApp } {
  const had = linkedBy.get(entry);
  if (had) return had;
  const { server } = resolveToolCall(entry.name, entry.input);
  const app = server !== undefined && !appOfServer(server) && entry.ended && !entry.ended.error ? appOfLinks(seenOf(entry.ended.output).flatMap((t) => t.link ?? [])) : undefined;
  const linked = { ...(server === undefined ? {} : { server }), ...(app ? { app } : {}) };
  linkedBy.set(entry, linked);
  return linked;
}

/** The app of each server in a conversation that its answers told. A server that reaches two apps is told by each answer alone. */
export function serverApps(entries: readonly Entry[]): ServerApps {
  const told = new Map<string, Set<SourceApp>>();
  for (const entry of entries) {
    if (entry.kind !== 'tool') continue;
    const { server, app } = linkedApp(entry);
    if (server !== undefined && app) told.set(server, (told.get(server) ?? new Set()).add(app));
  }
  return new Map([...told].flatMap(([server, apps]) => (apps.size === 1 ? [[server, [...apps][0]!] as const] : [])));
}

type Source = EntryOf<'thinking' | 'tool'>;

/** One step per row and standing, so a step that did not change is the same value on every reading. */
const made = new WeakMap<Source, Map<string, WorkLogEntry>>();

function statusOf(entry: Source, turnOpen: boolean, last: boolean): WorkStatus {
  if (entry.kind === 'thinking') return turnOpen && last ? 'inProgress' : 'completed';
  if (entry.ended) return entry.ended.error ? 'failed' : 'completed';
  // A call with no answer is still running while its turn is; once the turn ended, it never finished.
  return turnOpen ? 'inProgress' : 'stopped';
}

/**
 * A thinking or tool row of the conversation as a step of the work log.
 * `turnOpen` says its turn is still at work, `last` that nothing came
 * after it, and `apps` which app each server turned out to be.
 */
export function workEntryOf(entry: Source, turnOpen: boolean, last: boolean, apps?: ServerApps): WorkLogEntry {
  const status = statusOf(entry, turnOpen, last);
  const linked = entry.kind === 'tool' ? linkedApp(entry) : undefined;
  const app = linked?.app ?? (linked?.server === undefined ? undefined : apps?.get(linked.server));
  const known = made.get(entry) ?? new Map<string, WorkLogEntry>();
  const key = `${status} ${app?.app ?? ''}`;
  const had = known.get(key);
  if (had) return had;
  const step: Step = { id: entry.id, createdAt: entry.at, turn: entry.turn, status };
  const next: WorkLogEntry = entry.kind === 'thinking' ? { ...step, itemType: 'reasoning', detail: entry.text } : { ...step, itemType: 'tool', ...resolveToolCall(entry.name, entry.input), ...(app ? { app } : {}), ...(entry.ended ? { output: entry.ended.output } : {}) };
  made.set(entry, known.set(key, next));
  return next;
}
