/**
 * MCP over streamable HTTP at /mcp, stateless: each request builds a
 * server bound to the bearer's principal, handles the message, and
 * closes. Bearer tokens only, a Vantage token or an access token the
 * OIDC issuer signed for this hub; browser sessions are not accepted here.
 * The resource metadata (RFC 9728) names the hub itself as the
 * authorization server, so an OAuth client signs a person in through the
 * hub (web/oauth-routes.ts).
 * With no session there is no stream for the server to push on and none
 * to end, so GET and DELETE answer 405, which tells a client to stop
 * asking; a GET stream would close with the request and the client would
 * reopen it at once, forever.
 */
import { currentWork } from '../load/work.ts';
import { Hono } from 'hono';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { WebStandardStreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js';
import { isInitializeRequest } from '@modelcontextprotocol/sdk/types.js';
import { randomUUID } from 'node:crypto';
import { MCP_SESSION_HEADER } from '../auth/authenticate.ts';
import { agentForToken, agentLabel } from '../auth/agents.ts';
import { aiOf } from '../auth/agent-shown.ts';
import { registerRunKey, runKeyOf, sayRunAi } from '../tracking/run-key.ts';
import { listenerKeyOf, registerListenerKey } from '../tracking/listener.ts';
import { AGENT_HEADER, agentInstructions, CORE, createFront, inProcess, registerLocalTools, type CallMeasure, type FrontOptions, type LocalEngine } from '@vantage/mcp';
import type { AppContext } from '../context.ts';
import type { HubEnv } from '../web/env.ts';
import { CONNECTION_RUN, type Principal } from '../auth/principal.ts';
import { registerHubTools } from './tools.ts';
import { registerLiveTools } from './live-tools.ts';
import { registerFormTools } from './form-tools.ts';
import { registerPageTools } from './page-tools.ts';
import { registerProvingTools } from './proving-tools.ts';
import { registerJobTools } from './job-tools.ts';
import { registerReviewTools } from './review-tools.ts';
import { registerAccessTools } from './access-tools.ts';
import { registerBundleTools } from './bundle-tools.ts';
import { registerDecisionTools } from './decision-tools.ts';
import { registerTextTools } from './text-tools.ts';
import { registerItemTools } from './item-tools.ts';
import { JOURNAL_TOOLS, registerJournalTools } from './journal-tools.ts';
import { savedDocuments } from './saved.ts';
import { whereTouched } from './where.ts';
import { holding } from '../live/hub-tools.ts';
import { hubCard, type Hold } from '../live/held.ts';
import { MCP_SCOPE } from '../web/oauth-routes.ts';

export const MCP_SERVER_VERSION = '1.0.0';

/** The local tools' drawing, on the render pool. */
function poolEngine(ctx: AppContext): LocalEngine {
  return {
    drawView: (args) => ctx.render.run('localDrawView', args),
    drawDocument: (args) => ctx.render.run('localDrawDocument', args),
    drawExplore: (args) => ctx.render.run('localDrawExplore', args),
    validate: (args) => ctx.render.run('localValidate', args),
  };
}

export interface HubDoor {
  readonly server: Server;
  close(): Promise<void>;
}

/** Every tool the hub has, on one server; the door in front of it decides which an agent is shown. */
export function hubTools(ctx: AppContext, p: Principal): McpServer {
  const tools = new McpServer({ name: 'vantage-hub-tools', version: MCP_SERVER_VERSION });
  registerLocalTools(tools, { files: false, engine: poolEngine(ctx), saved: savedDocuments(ctx, p) });
  registerTextTools(tools, ctx, p);
  registerHubTools(tools, ctx, p);
  registerLiveTools(tools, ctx, p);
  registerJobTools(tools, ctx, p);
  registerReviewTools(tools, ctx, p);
  registerAccessTools(tools, ctx, p);
  registerBundleTools(tools, ctx, p);
  registerDecisionTools(tools, ctx, p);
  registerItemTools(tools, ctx, p);
  registerJournalTools(tools, ctx, p);
  registerProvingTools(tools, ctx, p);
  registerPageTools(tools, ctx, p);
  registerFormTools(tools, ctx, p);
  return tools;
}

/**
 * The door an agent connects to: the small core and vantage_tool, with the
 * journal contract's tools (VAN-5015) for a client that asks for them, or every
 * tool when `all` is asked for. Every call is measured here, once: a log
 * line and two counters, by tool. No conversation is named.
 */
export function createHubMcpServer(ctx: AppContext, p: Principal, opts: { readonly all?: boolean; readonly journal?: boolean } = {}): HubDoor {
  const backend = inProcess(hubTools(ctx, p));
  const server = createFront(backend, frontOptions(ctx, p, opts));
  return { server, close: () => backend.close() };
}

/**
 * Sprout's door (ORC-0063): the same front and the same measures, on a
 * server Claude Code hosts in the hub's own process. `waits` are the hub
 * tools that wait for the person's Send in this conversation (ORC-0068):
 * a call of one that sends out is kept through `hold`, with its card, and
 * is made only when the person sends it.
 */
export function sproutDoor(ctx: AppContext, p: Principal, waits: readonly string[], hold: Hold): { readonly server: McpServer; close(): Promise<void> } {
  const backend = holding(inProcess(hubTools(ctx, p)), new Set(waits), async (tool, args) => hold({ via: 'hub', tool, args, body: await hubCard(ctx, p, tool, args) }));
  const opts = frontOptions(ctx, p, {});
  const server = new McpServer({ name: opts.name, version: opts.version }, { capabilities: { tools: {} }, instructions: opts.instructions });
  createFront(backend, opts, server.server);
  return { server, close: () => backend.close() };
}

function frontOptions(ctx: AppContext, p: Principal, opts: { readonly all?: boolean; readonly journal?: boolean }): FrontOptions {
  const log = ctx.log.child({ surface: 'mcp', userId: p.userId });
  const onCall = (m: CallMeasure): void => {
    log.info('mcp.tool', { tool: m.tool, listed: m.onDemand ? 'on_demand' : 'core', isError: m.isError, charsIn: m.charsIn, charsOut: m.charsOut, binaryOut: m.binaryOut, ms: Math.round(m.ms) });
    ctx.metrics.agentCalls.add(1, { tool: m.tool, outcome: m.isError ? 'error' : 'ok', listed: m.onDemand ? 'on_demand' : 'core' });
    ctx.metrics.agentChars.add(m.charsIn, { tool: m.tool, direction: 'in' });
    ctx.metrics.agentChars.add(m.charsOut, { tool: m.tool, direction: 'out' });
    if (m.binaryOut) ctx.metrics.agentChars.add(m.binaryOut, { tool: m.tool, direction: 'binary_out' });
    ctx.load.tool(currentWork(), { tool: m.tool, ms: m.ms, error: m.isError, chars: m.charsOut + m.binaryOut, ...(m.refusal !== undefined ? { refusal: m.refusal } : {}) });
  };
  return { name: 'vantage-hub', version: MCP_SERVER_VERSION, instructions: agentInstructions(), core: opts.journal ? [...CORE, ...JOURNAL_TOOLS] : CORE, all: opts.all, onCall, beside: whereTouched(ctx, p) };
}

export function mcpRoutes(ctx: AppContext): Hono<HubEnv> {
  const app = new Hono<HubEnv>();
  const metadataUrl = `${ctx.config.PUBLIC_URL}/.well-known/oauth-protected-resource/mcp`;
  const challenge = `Bearer realm="${ctx.config.PUBLIC_URL}/mcp", resource_metadata="${metadataUrl}"`;
  const metadata = { resource: `${ctx.config.PUBLIC_URL}/mcp`, authorization_servers: [ctx.config.PUBLIC_URL], scopes_supported: [MCP_SCOPE], bearer_methods_supported: ['header'] };
  app.get('/.well-known/oauth-protected-resource', (c) => c.json(metadata));
  app.get('/.well-known/oauth-protected-resource/mcp', (c) => c.json(metadata));
  app.all('/mcp', async (c) => {
    const signed = c.get('principal');
    if (!signed || (signed.via !== 'token' && signed.via !== 'issuer')) {
      ctx.log.info('mcp.unauthorized', { reason: signed ? 'not a bearer token' : 'no credentials' });
      return c.json({ jsonrpc: '2.0', error: { code: -32001, message: 'bearer token required' }, id: null }, 401, { 'www-authenticate': challenge });
    }
    // Whoever calls /mcp is an agent (VAN-2009): a person's own token used here becomes one, or its session's reports have no run to land on.
    let p: Principal = signed;
    if (!p.agent && p.token?.kind === 'personal') {
      const made = await agentForToken(ctx.db, p.orgId, p.userId, p.token.id);
      p = { ...p, agent: { id: made.id, label: agentLabel(made) } };
    }
    if (c.req.method === 'GET' || c.req.method === 'DELETE') {
      return c.json({ jsonrpc: '2.0', error: { code: -32000, message: 'method not allowed: this server is stateless and keeps no connection open' }, id: null }, 405, { allow: 'POST' });
    }
    // A client that lists tools on demand itself, or the laptop bridge, asks for every tool; a journal client (an office chat assistant) asks for the journal tools beside the core.
    const door = createHubMcpServer(ctx, p, { all: c.req.query('tools') === 'all', journal: c.req.query('tools') === 'journal' });
    const transport = new WebStandardStreamableHTTPServerTransport({ enableJsonResponse: true });
    await door.server.connect(transport);
    try {
      const body: unknown = await c.req.raw.clone().json().catch(() => undefined);
      const res = await transport.handleRequest(c.req.raw, body === undefined ? undefined : { parsedBody: body });
      if (!isInitializeRequest(body) || !res.ok) return res;
      // A session sends the key its hooks will speak with (VAN-3167); the hub keeps it as the connection starts, under the connection's own name when its session has not said its run yet.
      const named = p.run ?? p.session ?? `${CONNECTION_RUN}${randomUUID()}`;
      const key = runKeyOf(c.req.raw);
      // Which agent this is: the bridge passes on its session's, and any other client says its own.
      const ai = aiOf(c.req.header(AGENT_HEADER) ?? body.params.clientInfo.name);
      if (key) await registerRunKey(ctx, { ...p, run: named }, key, ai);
      else if (ai) await sayRunAi(ctx.db, { ...p, run: named }, ai);
      // The machine's listener key rides on the same connection (ORC-1027): the hub ties it to this person, and it opens the listener's routes alone.
      const listener = listenerKeyOf(c.req.raw);
      if (listener && (await registerListenerKey(ctx.db, p, listener))) ctx.log.info('listener.key', { userId: p.userId, agentId: p.agent?.id });
      return sessionNamed(res, named);
    } finally {
      await door.server.close().catch(() => undefined);
      await door.close();
    }
  });
  return app;
}

/**
 * The door keeps no session, yet it names each connection as it starts: the
 * client sends the name back on every call, and the hub takes it as the
 * call's run when no run header names one (VAN-2009). A run header the
 * client sent is the name, so both say the same run.
 */
function sessionNamed(res: Response, run: string): Response {
  const headers = new Headers(res.headers);
  headers.set(MCP_SESSION_HEADER, run);
  return new Response(res.body, { status: res.status, statusText: res.statusText, headers });
}
