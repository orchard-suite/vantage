/**
 * Where an eval's Sprout runs: on the runner a sandbox runs
 * (`graft-runner`, ORC-0077 point 3), as a plain process on the eval's
 * machine, held as the hub's shared host. The case's hub is served on a
 * port of its own, so the runner's Claude Code reaches it: it is handed
 * what Graft hands a sandbox's agent, read back from the hub (Sprout's
 * instructions, the chat that draws it, its person's stack) and Sprout's
 * own tools at the hub, and it holds the hub's tools behind its person's
 * door, where a call that reaches other people waits for their Send, as
 * the gate holds one.
 */
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { WebStandardStreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js';
import { commandWire } from '@vantage/host';
import type { AppContext } from '../../context.ts';
import type { Principal } from '../../auth/principal.ts';
import { createToken } from '../../auth/tokens.ts';
import { currentKey } from '../../ai-key.ts';
import { HELD, type Hold } from '../../live/held.ts';
import { waitsAlone } from '../../live/hub-tools.ts';
import { sproutDoor } from '../../mcp/index.ts';
import { createHubApp } from '../../web/app.ts';
import { keepAct, TOO_MANY } from '../act-store.ts';
import { credentialEnv, processEnv } from '../credential.ts';
import type { SharedBack } from '../shared-back.ts';
import { holdShared, shareHost, type ListedTemplate } from '../shared-runtime.ts';
import { sproutPrincipal } from '../principal.ts';
import { append } from '../store.ts';

/** Where the hub's tools are served for the runner, by conversation, and the name Sprout knows them by. */
const DOOR = '/eval/hub-tools/';
const HUB_SERVER = 'vantage';
/** Where Graft's installer puts the runner, for a machine whose path names none. */
const RUNNER_PLACES = [join(homedir(), '.local', 'bin', 'graft-runner'), '/opt/homebrew/bin/graft-runner', '/usr/local/bin/graft-runner'];

/** The case's hub on a port of its own; `ctx` is made once the port is known. */
export interface ServedHub {
  readonly url: string;
  /** Turns the shared host on as a Platform admin, with the other templates the case names, before the case is seeded, so every conversation runs there. */
  share(admin: Principal, templates: readonly ListedTemplate[]): Promise<void>;
  /** The person's own token, for what they do in the conversation. */
  token(p: Principal): Promise<string>;
  /** Runs the conversation's Sprout on the runner until `close`. */
  run(conversation: string, p: Principal, model: string | undefined): Promise<void>;
  close(): Promise<void>;
}

/** The hub's tools as Sprout holds them in one conversation, over MCP, with what waits kept for its person's Send. */
async function door(ctx: AppContext, p: Principal, conversation: string, req: Request): Promise<Response> {
  const hold: Hold = async (h) => {
    const kept = await keepAct(ctx.db, { conversationId: conversation, orgId: p.orgId, userId: p.userId }, h);
    if (kept === 'full') return TOO_MANY;
    if (kept.fresh) {
      const turn = (await ctx.db.query<{ turn: string | null }>('select turn from sprout_hosted where conversation_id = $1', [conversation]))[0]?.turn ?? '';
      await append(ctx.db, conversation, [{ kind: 'act.held', act: kept.id, turn, tool: h.tool, body: h.body }]);
    }
    return HELD;
  };
  const d = sproutDoor(ctx, { ...p, surface: 'mcp' }, waitsAlone(), hold);
  const transport = new WebStandardStreamableHTTPServerTransport({ enableJsonResponse: true });
  await d.server.connect(transport);
  try {
    const body: unknown = await req.clone().json().catch(() => undefined);
    return await transport.handleRequest(req, body === undefined ? undefined : { parsedBody: body });
  } finally {
    await d.server.close().catch(() => undefined);
    await d.close();
  }
}

/** Serves the hub `make` builds for the port, and runs each conversation's Sprout on the runner. */
export async function serveHub(make: (url: string) => Promise<AppContext>): Promise<{ ctx: AppContext; hub: ServedHub }> {
  let at: { ctx: AppContext; fetch: (req: Request) => Response | Promise<Response>; people: Map<string, Principal> } | undefined;
  const server = Bun.serve({
    port: 0,
    idleTimeout: 0,
    fetch(req) {
      if (!at) return new Response('starting', { status: 503 });
      const path = new URL(req.url).pathname;
      if (path.startsWith(DOOR)) {
        const id = path.slice(DOOR.length);
        const p = at.people.get(id);
        return p ? door(at.ctx, p, id, req) : new Response('no such conversation', { status: 404 });
      }
      return at.fetch(req);
    },
  });
  const url = `http://127.0.0.1:${server.port}`;
  const ctx = await make(url);
  at = { ctx, fetch: createHubApp(ctx).fetch, people: new Map() };
  let runtime = '';
  const runs: { stop: AbortController; done: Promise<unknown>; home: string }[] = [];
  const hub: ServedHub = {
    url,
    share: async (admin, templates) => void (runtime = await shareHost(ctx, admin, templates)),
    token: async (p) => (await createToken(ctx.db, { orgId: p.orgId, userId: p.userId, kind: 'personal', name: 'eval' })).plaintext,
    async run(conversation, p, model) {
      if (!runtime) throw new Error('the shared host is not on');
      const runner = process.env['GRAFT_RUNNER'] ?? Bun.which('graft-runner') ?? RUNNER_PLACES.find((p) => existsSync(p));
      if (!runner) throw new Error('no graft-runner on this machine: install Graft\'s runner, or name it in GRAFT_RUNNER');
      const key = await currentKey(ctx.config);
      if (!key) throw new Error('the hub has no model credential for Sprout to run on');
      const res = await fetch(`${url}/api/v1/sprout/shared/${encodeURIComponent(conversation)}?opening=1`, { headers: { authorization: `Bearer ${runtime}` } });
      if (!res.ok) throw new Error(`the conversation did not read back: ${res.status} ${await res.text()}`);
      const back = (await res.json()) as SharedBack;
      // The hub's tools act as the person with Sprout named beside them, as every conversation's calls do (VAN-2009).
      const sprout = await sproutPrincipal(ctx.db, p.userId, conversation);
      if (!sprout) throw new Error(`the person of conversation ${conversation} is gone`);
      at!.people.set(conversation, sprout);
      // What Graft hands a sandbox's runner: the chat that draws the conversation, then its person's stack.
      const home = mkdtempSync(join(tmpdir(), 'sprout-eval-'));
      const instructions = [back.chat, back.stack?.text].map((t) => t?.trim()).filter(Boolean).join('\n\n');
      writeFileSync(join(home, 'instructions.md'), instructions);
      const servers = { [HUB_SERVER]: { type: 'http', url: `${url}${DOOR}${conversation}` }, ...(back.sprout ? { sprout: { type: 'http', url: `${url}/api/v1/sprout/shared/${conversation}/mcp`, headers: { authorization: `Bearer ${runtime}` } } } : {}) };
      writeFileSync(join(home, 'mcp.json'), JSON.stringify({ mcpServers: servers }));
      const env = processEnv(home, credentialEnv(ctx.config, key), process.env, '5m');
      const pick = model || back.model;
      const argv = [runner, '--person', back.person, '--agent', 'claude-code', '--dir', home, '--state', join(home, 'runner'), '--instructions', join(home, 'instructions.md'), '--mcp-config', join(home, 'mcp.json'), ...(pick && pick !== 'default' ? ['--model', pick] : []), ...(back.effort ? ['--effort', back.effort] : [])];
      const stop = new AbortController();
      runs.push({ stop, home, done: holdShared({ url, token: runtime, start: () => commandWire(argv, env), signal: stop.signal }) });
    },
    async close() {
      for (const r of runs) r.stop.abort();
      await Promise.all(runs.map((r) => r.done.catch(() => undefined)));
      for (const r of runs) rmSync(r.home, { recursive: true, force: true });
      await server.stop(true);
    },
  };
  return { ctx, hub };
}
