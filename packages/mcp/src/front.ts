/**
 * The door an agent connects to. It lists the small core and one tool,
 * vantage_tool, that lists every other tool by group and calls it. Behind
 * it stands a backend that holds every tool. Each call is measured here,
 * once, whatever tool it reaches: the characters it took and the
 * characters it answered.
 */
import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { CallToolRequestSchema, ErrorCode, ListToolsRequestSchema, McpError, type CallToolResult, type Tool } from '@modelcontextprotocol/sdk/types.js';
import { GROUPS, READS, groupOf } from './catalog.ts';
import { BUDGET } from './budget.ts';
import { meantArguments, shaped } from './meant.ts';
import { argumentOf, argumentText, howToCall } from './schema-text.ts';

/** Whatever holds the tools: an MCP server in this process, a hub over HTTP, or both. */
export interface Backend {
  listTools(): Promise<Tool[]>;
  callTool(name: string, args: Record<string, unknown>): Promise<CallToolResult>;
}

/** One finished tool call, as the door saw it. */
export interface CallMeasure {
  readonly tool: string;
  /** True when the call came through vantage_tool. */
  readonly onDemand: boolean;
  readonly charsIn: number;
  /** Characters of text answered. */
  readonly charsOut: number;
  /** Characters of pictures and files answered, as base64. */
  readonly binaryOut: number;
  /** How long it took, to the fraction of a millisecond. */
  readonly ms: number;
  readonly isError: boolean;
  /** A refused call's first line of text, which says why. */
  readonly refusal?: string;
}

export interface FrontOptions {
  readonly name: string;
  readonly version: string;
  readonly instructions: string;
  /** The tools always listed, in this order. */
  readonly core: readonly string[];
  /** List every tool and leave vantage_tool out, for a host that loads tools on demand itself. */
  readonly all?: boolean | undefined;
  readonly onCall?: ((m: CallMeasure) => void) | undefined;
  /** What a call that worked brings beside its answer, by the tool it reached and its arguments: the instructions of a space it touched. It is outside the answer's size limit, on this door and any door before it. */
  readonly beside?: ((tool: string, args: Readonly<Record<string, unknown>>) => Promise<string | undefined>) | undefined;
}

/** Marks a piece of an answer the hub added beside it, which no door counts against the answer's limit or cuts. */
const BESIDE = 'vantage/beside';
const isBeside = (c: { readonly _meta?: Record<string, unknown> | undefined }): boolean => c._meta?.[BESIDE] === true;

export const TOOL_DOOR = 'vantage_tool';

const DOOR: Tool = {
  name: TOOL_DOOR,
  description: `Every other Vantage tool, by group: ${Object.entries(GROUPS)
    .map(([g, v]) => `${g} (${v.about})`)
    .join('; ')}. With nothing, lists the groups; with group, its tools; with tool, how to call it; with tool and arguments, calls it.`,
  inputSchema: {
    type: 'object',
    properties: {
      group: { type: 'string', description: 'List the tools of one group' },
      tool: { type: 'string', description: 'A tool name from a group' },
      arguments: { type: 'object', description: 'Call the tool with these; {} for a tool that takes none' },
    },
  },
};

const text = (t: string, isError = false): CallToolResult => ({ content: [{ type: 'text', text: t }], ...(isError ? { isError } : {}) });

/**
 * Every answer has a size limit (VAN-0002). A tool keeps under it with its
 * own paging and names its own next call; an answer that still runs past it
 * stops here at a line, so no tool can hand an agent an unbounded answer.
 */
export function bounded(result: CallToolResult, tool: string): CallToolResult {
  let left = BUDGET.answerChars;
  let cut = false;
  const content = result.content.map((c) => {
    if (c.type !== 'text' || cut || isBeside(c)) return c;
    if (c.text.length <= left) {
      left -= c.text.length;
      return c;
    }
    cut = true;
    const at = c.text.lastIndexOf('\n', left);
    const kept = c.text.slice(0, at > 0 ? at : left);
    const rest = c.text.slice(kept.length).split('\n').filter(Boolean).length;
    return { ...c, text: `${kept}\n--- stopped at the size limit of ${BUDGET.answerChars} characters, ${rest} line${rest === 1 ? '' : 's'} left out. more: call ${tool} again for less: one thing, a part, a filter, or a later page ---` };
  });
  return cut ? { ...result, content } : result;
}

/**
 * An argument a tool does not take is refused, never dropped: a dropped
 * argument changes what the call asks, as an outline that loses its
 * address answers the root. A schema that takes any argument is not
 * checked. The front first takes the call the agent meant where only one
 * fits (`meant.ts`); this is the answer when none does.
 */
export function unknownArguments(t: Tool, args: Record<string, unknown>): CallToolResult | undefined {
  const s = t.inputSchema as { properties?: Record<string, unknown>; additionalProperties?: unknown };
  if (s.additionalProperties !== undefined && s.additionalProperties !== false) return undefined;
  const names = Object.keys(s.properties ?? {});
  const extra = Object.keys(args).filter((k) => !names.includes(k));
  if (!extra.length) return unknownFields(t, args);
  const [only] = names;
  const [wrong] = extra;
  const one = only && names.length === 1 && args[only] === undefined ? (s.properties![only] as { type?: unknown; items?: { type?: unknown } }) : undefined;
  // One entry of the list the tool takes, sent bare with its fields as the arguments: name the call that holds it.
  if (one?.type === 'array' && one.items?.type === 'object') return text(`${t.name} takes ${only}, a list, and got one entry of it bare: ${t.name} ${JSON.stringify({ [only!]: [args] })}`, true);
  // One argument given in place of the one the tool takes: name the call it meant, with the value in the shape that argument takes.
  if (one && wrong && extra.length === 1) {
    const meant = shaped(one, args[wrong]);
    if (meant !== undefined) return text(`${t.name} takes ${only}, not ${wrong}: ${t.name} ${JSON.stringify({ [only!]: meant })}`, true);
  }
  return text(`${t.name} has no argument ${extra.join(', ')}; it takes ${names.length ? names.join(', ') : 'none'}`, true);
}

/** A field an entry of a list does not take, named first, with the fields an entry takes. */
function unknownFields(t: Tool, args: Record<string, unknown>): CallToolResult | undefined {
  const props = (t.inputSchema as { properties?: Record<string, { type?: unknown; items?: { type?: unknown; properties?: Record<string, unknown>; additionalProperties?: unknown } }> }).properties ?? {};
  for (const [list, p] of Object.entries(props)) {
    const fields = p.type === 'array' && p.items?.type === 'object' && p.items.additionalProperties === false ? Object.keys(p.items.properties ?? {}) : undefined;
    const given = args[list];
    if (!fields || !Array.isArray(given)) continue;
    for (const [i, e] of given.entries()) {
      const extra = e && typeof e === 'object' ? Object.keys(e).filter((k) => !fields.includes(k)) : [];
      if (extra.length) return text(`${t.name} ${list}[${i}] has no field ${extra.join(', ')}; an entry of ${list} takes ${fields.join(', ')}`, true);
    }
  }
  return undefined;
}

/**
 * The call as the tool takes it: as sent, as the one call it meant (its
 * answer ends with the arguments it was taken as, so the agent sends
 * them next time), or refused. A call the tool's schema refuses before it
 * runs (a yes written as a word, a link's target under another name, an
 * entry sent as its JSON text) is sent once more as the one call it meant;
 * nothing ran the first time, so nothing runs twice.
 */
export async function asMeant(t: Tool, args: Record<string, unknown>, call: (args: Record<string, unknown>) => Promise<CallToolResult>): Promise<CallToolResult> {
  const help = helpOf(t, args);
  if (help) return help;
  const refused = unknownArguments(t, args);
  if (!refused) {
    const result = await invalidAs(() => call(args));
    if (!result.invalid) return result.result;
    const meant = meantArguments(t, args);
    return meant && !unknownArguments(t, meant) ? noted(t, meant, await call(meant)) : result.result;
  }
  const meant = meantArguments(t, args);
  if (!meant || unknownArguments(t, meant)) return refused;
  return noted(t, meant, await call(meant));
}

/** Words an agent sends to ask how a tool is called, alone or as a list's one entry. */
const HELP = new Set(['help', 'describe', 'schema', 'usage']);

/** How the tool is called, for a call that only asks it: its description and its arguments' shape. */
function helpOf(t: Tool, args: Record<string, unknown>): CallToolResult | undefined {
  const lone = (o: unknown): boolean => !!o && typeof o === 'object' && !Array.isArray(o) && Object.keys(o).length > 0 && Object.keys(o).every((k) => HELP.has(k));
  const entries = Object.values(args).filter(Array.isArray);
  if (!lone(args) && !(Object.keys(args).length === 1 && entries.length === 1 && entries[0]!.length === 1 && lone(entries[0]![0]))) return undefined;
  return { content: [{ type: 'text', text: `${t.name}: ${t.description ?? ''}\n\nIts arguments: ${JSON.stringify(t.inputSchema)}` }] };
}

/** The answer, with the arguments it was taken as at its end. */
function noted(t: Tool, meant: Record<string, unknown>, result: CallToolResult): CallToolResult {
  const note = { type: 'text' as const, text: `(taken as ${t.name} ${JSON.stringify(meant).slice(0, 300)})` };
  return { ...result, content: [...(result.content ?? []), note] };
}

/** The schema's refusal of arguments it does not take (JSON-RPC -32602), as an answer and whether it was one. */
async function invalidAs(run: () => Promise<CallToolResult>): Promise<{ result: CallToolResult; invalid: boolean }> {
  try {
    const result = await run();
    const first = result.content?.find((c) => c.type === 'text');
    return { result, invalid: result.isError === true && first?.type === 'text' && /Input validation error/.test(first.text) };
  } catch (err) {
    if (!(err instanceof McpError) || err.code !== ErrorCode.InvalidParams) throw err;
    return { result: text(err.message, true), invalid: true };
  }
}

const firstSentence =(s: string | undefined): string => (/^.*?[.:](?=\s|$)/.exec(s ?? '')?.[0] ?? s ?? '').trim();

/** The first line of an answer's text, at most a few hundred characters. */
function firstLine(result: CallToolResult): string {
  const t = result.content?.find((c) => c.type === 'text');
  return (t && t.type === 'text' ? t.text : '').split('\n')[0]!.slice(0, 400);
}

function sizes(result: CallToolResult): { charsOut: number; binaryOut: number } {
  let charsOut = 0;
  let binaryOut = 0;
  for (const c of result.content ?? []) {
    if (c.type === 'text') charsOut += c.text.length;
    else if (c.type === 'image' || c.type === 'audio') binaryOut += c.data.length;
    else if (c.type === 'resource') binaryOut += 'blob' in c.resource ? c.resource.blob.length : c.resource.text.length;
  }
  return { charsOut, binaryOut };
}

/**
 * A tool as a client is shown it (VAN-5016): a tool that only reads says
 * so, and no other tool does; its schema names no dialect, which every
 * client reads alike and which costs each tool in the standing list.
 */
function listed(t: Tool): Tool {
  const { $schema: _dialect, ...inputSchema } = t.inputSchema as Tool['inputSchema'] & { $schema?: unknown };
  return { ...t, inputSchema, ...(READS.has(t.name) ? { annotations: { ...t.annotations, readOnlyHint: true } } : {}) };
}

/** The front on `into`, a server whose tool requests it answers; a new one when absent. */
export function createFront(backend: Backend, opts: FrontOptions, into?: Server): Server {
  const server = into ?? new Server({ name: opts.name, version: opts.version }, { capabilities: { tools: {} }, instructions: opts.instructions });

  // The tools as last listed, so a call is checked against its schema without listing them again; a session that never listed lists them once.
  let known: Map<string, Tool> | undefined;
  const learn = (tools: readonly Tool[]): Map<string, Tool> => (known = new Map(tools.map((t) => [t.name, t])));

  server.setRequestHandler(ListToolsRequestSchema, async () => {
    const every = [...learn(await backend.listTools()).values()].map(listed);
    if (opts.all) return { tools: every };
    const core = opts.core.map((n) => every.find((t) => t.name === n)).filter((t): t is Tool => t !== undefined);
    return { tools: [...core, DOOR] };
  });

  /** The tool's answer, or its refusal of an argument it does not take, checked against a fresh list before it is refused. */
  const called = async (name: string, args: Record<string, unknown>): Promise<CallToolResult> => {
    const tool = (known ?? learn(await backend.listTools())).get(name);
    if (!tool) return backend.callTool(name, args);
    if (!unknownArguments(tool, args)) return asMeant(tool, args, (a) => backend.callTool(name, a));
    return asMeant(learn(await backend.listTools()).get(name) ?? tool, args, (a) => backend.callTool(name, a));
  };

  const door = async (args: { group?: unknown; tool?: unknown; arguments?: unknown }): Promise<{ result: CallToolResult; called?: string; given?: Record<string, unknown> }> => {
    const every = (await backend.listTools()).filter((t) => !opts.core.includes(t.name));
    const inGroup = (g: string): Tool[] => every.filter((t) => (groupOf(t.name) ?? 'other') === g);
    if (typeof args.tool === 'string') {
      // tool#argument reads one argument whole, as an address reads one part.
      const [name, part] = args.tool.split('#', 2) as [string, string | undefined];
      const tool = every.find((t) => t.name === name);
      if (!tool) return { result: text(`no tool ${name}; groups: ${Object.keys(GROUPS).join(', ')}`, true) };
      if (part !== undefined) {
        if (args.arguments !== undefined) return { result: text(`${name}#${part} names one argument to read; call the tool as ${name}`, true) };
        return { result: text(argumentText(name, tool.inputSchema, part) ?? `${name} takes no argument ${part}; vantage_tool {"tool":"${name}"} lists them`, argumentOf(tool.inputSchema, part) === undefined) };
      }
      if (args.arguments === undefined) return { result: text(howToCall(tool, BUDGET.answerChars)) };
      const given = (args.arguments ?? {}) as Record<string, unknown>;
      return { result: await asMeant(tool, given, (a) => backend.callTool(tool.name, a)), called: tool.name, given };
    }
    if (typeof args.group === 'string') {
      const tools = inGroup(args.group);
      if (!tools.length) return { result: text(`no group ${args.group}; groups: ${Object.keys(GROUPS).join(', ')}`, true) };
      return { result: text(tools.map((t) => `${t.name}: ${firstSentence(t.description)}`).join('\n')) };
    }
    const groups = [...Object.keys(GROUPS), 'other'].map((g) => ({ g, names: inGroup(g).map((t) => t.name) })).filter((x) => x.names.length);
    return { result: text(groups.map((x) => `${x.g}: ${x.names.join(', ')}`).join('\n')) };
  };

  server.setRequestHandler(CallToolRequestSchema, async (req) => {
    const { name } = req.params;
    const args = (req.params.arguments ?? {}) as Record<string, unknown>;
    const started = performance.now();
    let tool = name;
    let onDemand = false;
    let result: CallToolResult;
    let given = args;
    try {
      if (name === TOOL_DOOR && !opts.all) {
        let reached: string | undefined;
        result = await asMeant(DOOR, args, async (a) => {
          const d = await door(a);
          reached = d.called;
          given = d.given ?? given;
          return d.result;
        });
        if (reached) {
          tool = reached;
          onDemand = true;
        }
      } else {
        result = await called(name, args);
      }
    } catch (err) {
      result = text((err as Error).message, true);
    }
    result = bounded(result, tool);
    opts.onCall?.({ tool, onDemand, charsIn: JSON.stringify(args).length, ...sizes(result), ms: performance.now() - started, isError: result.isError === true, ...(result.isError ? { refusal: firstLine(result) } : {}) });
    const beside = result.isError ? undefined : await opts.beside?.(tool, given);
    return beside ? { ...result, content: [...result.content, { type: 'text' as const, text: beside, _meta: { [BESIDE]: true } }] } : result;
  });

  return server;
}

/** Several backends as one: a tool is listed once, and the first backend that holds a name answers for it. */
export function firstOf(backends: readonly Backend[]): Backend {
  let owner = new Map<string, Backend>();
  const list = async (): Promise<Tool[]> => {
    const next = new Map<string, Backend>();
    const out: Tool[] = [];
    for (const b of backends) {
      for (const t of await b.listTools()) {
        if (next.has(t.name)) continue;
        next.set(t.name, b);
        out.push(t);
      }
    }
    owner = next;
    return out;
  };
  return {
    listTools: list,
    async callTool(name, args) {
      if (!owner.has(name)) await list();
      const b = owner.get(name);
      if (!b) return text(`no tool ${name}`, true);
      return b.callTool(name, args);
    },
  };
}

/** A backend that can be let go of. */
export interface ClosableBackend extends Backend {
  close(): Promise<void>;
}

/**
 * How long a call to a server in this process waits. The client's own
 * minute would cut a tool that calls an outside product for longer; the
 * tool and the caller each hold their own limit, so this one is past the
 * thirty minutes the slowest of them may take.
 */
const IN_PROCESS_MS = 31 * 60_000;

/** An MCP server in this process as a backend. It connects on first use. */
export function inProcess(server: McpServer): ClosableBackend {
  let client: Promise<Client> | undefined;
  const connected = (): Promise<Client> =>
    (client ??= (async () => {
      const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
      await server.connect(serverSide);
      const c = new Client({ name: 'vantage-front', version: '1' });
      await c.connect(clientSide);
      return c;
    })());
  return {
    listTools: async () => (await (await connected()).listTools()).tools,
    callTool: async (name, args) => (await (await connected()).callTool({ name, arguments: args }, undefined, { timeout: IN_PROCESS_MS })) as CallToolResult,
    close: async () => {
      if (client) await (await client).close().catch(() => undefined);
      await server.close().catch(() => undefined);
    },
  };
}
