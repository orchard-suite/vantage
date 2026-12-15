/**
 * A live session's tools, as Sprout holds them (ORC-0063 point 3): one MCP
 * server, in the hub's own process, whose every call goes to the runtime's
 * gate with the session's secret. The gate gives the call its authority
 * (the person's pass) and holds it to what the tool may reach; the hub
 * passes inputs through and holds no credential of any product. A call's
 * inputs and answer are never logged here: the log keeps its shape.
 */
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { CallToolRequestSchema, ListToolsRequestSchema, type CallToolResult, type Tool } from '@modelcontextprotocol/sdk/types.js';
import { z } from 'zod';
import type { AppContext } from '../context.ts';
import { keepGrant, passUrl } from '../jobs/grant.ts';
import { gateCard, type Hold } from './held.ts';
import type { GateTool, LiveOpen } from './session.ts';

/** The name Claude Code knows the server by: its tools read `mcp__gate__<name>`. */
export const GATE_SERVER = 'gate';
/** How long one call to a product may take. */
export const CALL_TIMEOUT_MS = 60_000;

/** What a tool that acts as the person takes beside its own inputs: the call it makes at its product. */
const PERSON_INPUTS: Readonly<Record<string, Record<string, unknown>>> = {
  method: { type: 'string', description: 'GET when left out; POST, PUT, PATCH, or DELETE where the tool changes something' },
  path: { type: 'string', description: 'Where under the product to call, with no query in it' },
  query: { type: 'object', description: 'The query, as names and values' },
  body: { description: 'The JSON body, for a call that sends one' },
};

/** A gate tool's name for Claude Code, which takes letters, digits, `_`, and `-`: `mail.free-time` reads `mail_free-time`. */
export const toolName = (id: string): string => id.replace(/[^A-Za-z0-9_-]/g, '_').slice(0, 64);

/** The session's tools as MCP lists them, by their name there. Two that would share a name keep the first. */
export function gateTools(tools: readonly GateTool[]): Map<string, { readonly id: string; readonly tool: Tool }> {
  const out = new Map<string, { id: string; tool: Tool }>();
  for (const t of tools) {
    const name = toolName(t.id);
    if (out.has(name)) continue;
    const properties = { ...(t.tier === 'person' ? PERSON_INPUTS : {}), ...(t.inputs ?? {}) };
    const waits = t.waits ? " Each act of it waits for the person's own Send." : '';
    out.set(name, { id: t.id, tool: { name, description: `${t.description?.trim() || t.id}${waits}`, inputSchema: { type: 'object', properties, additionalProperties: true } } });
  }
  return out;
}

const ResultSchema = z.object({ state: z.string().default('failed'), text: z.string().default(''), truncated: z.boolean().optional(), act: z.string().optional(), consent: z.boolean().optional(), file: z.object({ type: z.string(), data: z.string() }).optional() }).loose();
export type GateSaid = z.output<typeof ResultSchema>;

/** What one call at the gate came to: what the gate said, a secret it no longer serves, or a gate that did not answer, with why. */
export type GateAnswer = { readonly said: GateSaid } | { readonly ended: true } | { readonly unreachable: string };

/** Calls one tool of a session at the gate, with the session's secret. Inputs pass through as they are. */
export async function gateCall(ctx: Pick<AppContext, 'fetch'>, live: Pick<LiveOpen, 'gate' | 'secret'>, id: string, inputs: unknown): Promise<GateAnswer> {
  try {
    const res = await ctx.fetch(`${live.gate}/tools/${encodeURIComponent(id)}/call`, { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${live.secret}` }, body: JSON.stringify({ inputs }), signal: AbortSignal.timeout(CALL_TIMEOUT_MS) });
    if (res.status === 401) return { ended: true };
    if (!res.ok) return { unreachable: `The tool could not be called (${res.status}).` };
    return { said: ResultSchema.parse(await res.json()) };
  } catch (err) {
    return { unreachable: `The tool could not be called: ${(err as Error).name === 'TimeoutError' ? 'it did not answer in time' : 'the gate did not answer'}.` };
  }
}

/** One answer the gate passed on from a product: its status, the version stamp it named, and its body. */
export function answerOf(text: string): { readonly status: number; readonly stamp?: string; readonly body: string } {
  const lines = text.split('\n');
  const status = Number(/^(\d{3})\b/.exec(lines[0] ?? '')?.[1] ?? 0);
  const stamp = lines[1]?.startsWith('stamp: ') ? lines[1].slice('stamp: '.length) : undefined;
  return { status, ...(stamp ? { stamp } : {}), body: lines.slice(stamp ? 2 : 1).join('\n') };
}

/** Where a person signs in for the tools that act as them, when the hub has such a page. */
export const signInLink = (ctx: Pick<AppContext, 'config'>, person: string): string | undefined => passUrl(ctx, person, ctx.config.PUBLIC_URL);

/** A gate's answer as its reader gets it. */
export const answerText = (said: GateSaid): string => `${said.text}${said.truncated ? '\n\n(The answer was cut short.)' : ''}`;

const text = (t: string, isError = false): CallToolResult => ({ content: [{ type: 'text', text: t }], ...(isError ? { isError } : {}) });

/**
 * The server Sprout calls a session's tools on. An act the gate holds is
 * kept through `hold`, with its card, for the person's Send. Closing the
 * server ends nothing at the runtime; the session's owner does that.
 */
export function gateServer(ctx: AppContext, who: { readonly orgId: string; readonly userId: string }, live: LiveOpen, hold: Hold): McpServer {
  const log = ctx.log.child({ surface: 'gate', session: live.id, userId: who.userId });
  const tools = gateTools(live.tools);
  const byId = new Map(live.tools.map((t) => [t.id, t]));
  const server = new McpServer({ name: GATE_SERVER, version: '1' }, { capabilities: { tools: {} } });
  server.server.setRequestHandler(ListToolsRequestSchema, () => ({ tools: [...tools.values()].map((t) => t.tool) }));
  server.server.setRequestHandler(CallToolRequestSchema, async (req): Promise<CallToolResult> => {
    const found = tools.get(req.params.name);
    if (!found) return text(`no tool ${req.params.name} in this conversation`, true);
    const started = performance.now();
    const done = (state: string): void => {
      ctx.metrics.liveCalls.add(1, { state });
      log.info('live.call', { tool: found.id, state, ms: Math.round(performance.now() - started) });
    };
    const args = req.params.arguments ?? {};
    const got = await gateCall(ctx, live, found.id, args);
    if ('ended' in got) {
      done('ended');
      return text('This conversation no longer holds its outside tools: their session ended. They open again with the next message after this conversation has rested a few minutes.', true);
    }
    if ('unreachable' in got) {
      done('unreachable');
      return text(got.unreachable, true);
    }
    const { said } = got;
    done(said.state);
    if (said.consent) {
      await keepGrant(ctx.db, who.userId, 'none');
      const link = signInLink(ctx, live.person);
      return text(`This tool acts as the person, and they have not signed in for it yet.${link ? ` Give them this link to sign in, then call it again: ${link}` : ' Their next visit to a page of the hub signs them in for it; then call it again.'}`, true);
    }
    if (said.state === 'waiting') {
      if (!said.act) return text('The gate holds this act and did not say which one it is, so no card can send it. It was not done.', true);
      return text(await hold({ via: 'gate', tool: found.id, args, gateAct: said.act, body: gateCard(byId.get(found.id) ?? { id: found.id }, args) }));
    }
    return text(answerText(said), said.state !== 'succeeded');
  });
  return server;
}
