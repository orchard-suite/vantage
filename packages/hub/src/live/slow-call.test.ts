/**
 * A tool that says nothing for six and a half minutes, on real sockets: an
 * agent asks the hub over HTTP, the hub asks the runtime's gate in a live
 * session, and a person's Send asks the runtime. It waits on the clock, so
 * no landing runs it. By hand, after a change to a limit on this path or a
 * new Bun:
 *
 *   VANTAGE_SLOW_CALL_SECONDS=390 bun run test packages/hub/src/live/slow-call.test.ts
 */
import { expect, test } from 'bun:test';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { ALL_TOOLS, driveWorld } from '../files/fixture.ts';
import { STORE_GATE } from '../files/fake-store.ts';
import { keepAct, settleAct } from '../sprout/acts.ts';
import { SHARED_HOST } from '../sprout/hosts.ts';
import { createConversation } from '../sprout/store.ts';

const seconds = Number(process.env['VANTAGE_SLOW_CALL_SECONDS'] ?? 0);

test.skipIf(!seconds)(
  "a tool's late answer reaches the agent that asked for it, and the card its person sent",
  async () => {
    const timeout_ms = 600_000;
    const { t, bob, answer } = await driveWorld(ALL_TOOLS.map((x) => ({ ...x, timeout_ms })));
    const silences: string[] = [];
    // The runtime, on a socket of its own: the first call of the tool, and the act a card sends, say nothing until they answer.
    const quiet = async (what: string): Promise<void> => (silences.push(what), Bun.sleep(seconds * 1000));
    const runtime = Bun.serve({
      port: 0,
      idleTimeout: 0,
      fetch: async (req) => {
        const url = decodeURI(new URL(req.url).pathname).slice(1);
        if (url.endsWith('/send')) return (await quiet('card'), Response.json({ state: 'succeeded', text: 'Posted at last' }));
        if (url.endsWith('/call') && !silences.includes('agent')) await quiet('agent');
        return (await answer({ url: `${new URL(STORE_GATE).origin}/${url}`, method: req.method, headers: Object.fromEntries(req.headers), body: await req.text() })) ?? new Response('', { status: 404 });
      },
    });
    const faked = t.ctx.fetch;
    const crossing = async (input: string | URL | Request, init?: RequestInit): Promise<Response> => {
      const url = String(input);
      return url.startsWith(STORE_GATE) || url.endsWith('/send') ? fetch(`http://127.0.0.1:${runtime.port}${new URL(url).pathname}`, init) : faked(input, init);
    };
    Object.assign(t.ctx, { fetch: Object.assign(crossing, { preconnect: () => undefined }) });
    const hub = Bun.serve({ port: 0, idleTimeout: 0, fetch: t.app.fetch });
    const agent = new Client({ name: 'agent', version: '0' });
    try {
      // The agent's side of the wire waits as long as the tool may take, as its runtime tells it to.
      const patient = Object.assign((url: string | URL | Request, init?: RequestInit) => fetch(url, { ...init, timeout: false } as RequestInit), { preconnect: () => undefined });
      await agent.connect(new StreamableHTTPClientTransport(new URL(`http://127.0.0.1:${hub.port}/mcp`), { fetch: patient, requestInit: { headers: bob.headers } }));
      const o = { orgId: bob.principal.orgId, userId: bob.principal.userId };
      const conversationId = (await createConversation(t.ctx.db, o, '', SHARED_HOST)).id;
      const kept = await keepAct(t.ctx.db, { ...o, conversationId }, { via: 'host', tool: 'teams', args: {}, gateAct: 'g-1', body: { title: 'Posts a message.', to: [], lines: [] } });
      const began = performance.now();
      const [read, sent] = await Promise.all([
        agent.callTool({ name: 'vantage_read', arguments: { addresses: ['files/DOC1'] } }, undefined, { timeout: timeout_ms }),
        settleAct(t.ctx, { ...o, conversationId }, (kept as { id: string }).id, true),
      ]);
      const took = (performance.now() - began) / 1000;
      const text = (read.content as { text: string }[]).map((c) => c.text).join('\n');
      process.stderr.write(`silent for ${seconds}s, answered after ${took.toFixed(1)}s: the agent read ${JSON.stringify(text.slice(0, 160))}; the card says ${JSON.stringify(sent)}\n`);
      expect(silences.toSorted()).toEqual(['agent', 'card']);
      expect([read.isError, text]).toEqual([undefined, expect.stringContaining('every counter')]);
      expect(sent).toEqual({ outcome: 'sent', text: 'Posted at last' });
      expect(took).toBeGreaterThanOrEqual(seconds);
    } finally {
      await agent.close();
      await hub.stop(true);
      await runtime.stop(true);
    }
  },
  (seconds + 60) * 1000,
);
