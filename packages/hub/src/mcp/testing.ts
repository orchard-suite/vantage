/** An MCP client over the test app's own /mcp route, with what it sent and received counted. */
import { randomUUID } from 'node:crypto';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { createBridge, type BridgeOptions, type CallMeasure, type HubLink } from '@vantage/mcp';
import type { TestApp } from '../testing.ts';
import { createAgent } from '../auth/agents.ts';
import { sha256 } from '../crypto.ts';
import { authenticate } from '../auth/authenticate.ts';
import { createHubMcpServer } from './index.ts';

export interface Agent {
  readonly client: Client;
  /** Calls a tool and answers its text; throws when the tool answered an error. */
  call(name: string, args?: Record<string, unknown>): Promise<string>;
  /** The same, and answers an error as text. */
  attempt(name: string, args?: Record<string, unknown>): Promise<{ text: string; isError: boolean }>;
  /** Characters of arguments sent and of text answered, and calls made, since the last reset. */
  readonly cost: { in: number; out: number; calls: number };
  reset(): void;
}

export async function agent(t: TestApp, headers: Record<string, string>, query = ''): Promise<Agent> {
  const fetchViaApp = (input: string | URL, init?: RequestInit): Promise<Response> => Promise.resolve(t.app.request(String(input), init));
  const client = new Client({ name: 'test', version: '0' });
  await client.connect(new StreamableHTTPClientTransport(new URL(`http://hub.test/mcp${query}`), { fetch: fetchViaApp, requestInit: { headers } }));
  return measured(client);
}

/**
 * The same tools, as the person a token names acting for themself. Whoever
 * calls /mcp is an agent (VAN-2009), so a test of a person's own act (an
 * admin writing for the people who rule, an owner accepting a record) calls
 * the hub's tools in process, behind the same front, with the principal the
 * hub's sign-in gives that token.
 */
export async function person(t: TestApp, headers: Record<string, string>): Promise<Agent> {
  const { principal } = await authenticate(t.ctx.db, t.ctx.config, t.ctx.log, new Request('http://hub.test/mcp', { headers }), 'mcp', t.ctx.issuerTokens, t.ctx.connectorTokens);
  if (!principal || principal.agent) throw new Error('person() takes the headers of a person, never of an agent');
  const door = createHubMcpServer(t.ctx, principal);
  const [a, b] = InMemoryTransport.createLinkedPair();
  await door.server.connect(a);
  const client = new Client({ name: 'person', version: '0' });
  await client.connect(b);
  return measured(client);
}

function measured(client: Client): Agent {
  const cost = { in: 0, out: 0, calls: 0 };
  const attempt = async (name: string, args: Record<string, unknown> = {}): Promise<{ text: string; isError: boolean }> => {
    const r = await client.callTool({ name, arguments: args });
    const text = (r.content as { type: string; text?: string }[]).map((c) => c.text ?? '').join('\n');
    cost.in += JSON.stringify(args).length;
    cost.out += text.length;
    cost.calls += 1;
    return { text, isError: r.isError === true };
  };
  return {
    client,
    attempt,
    call: async (name, args) => {
      const r = await attempt(name, args);
      if (r.isError) throw new Error(`${name} answered an error: ${r.text}`);
      return r.text;
    },
    cost,
    reset: () => Object.assign(cost, { in: 0, out: 0, calls: 0 }),
  };
}

export interface Laptop {
  readonly client: Client;
  readonly logs: string[];
  /** Every call the bridge's door measured, in order. */
  readonly calls: CallMeasure[];
  call(name: string, args?: Record<string, unknown>): Promise<string>;
  /** Ends the session's run, as the bridge does when its session closes. */
  endRun(): Promise<void>;
}

/** Gives a token the agent the device flow would have given it, as on a laptop. */
async function asDevice(t: TestApp, token: string): Promise<void> {
  const row = (await t.ctx.db.query<{ id: string; org_id: string; user_id: string; agent_id: string | null }>('select id, org_id, user_id, agent_id from tokens where hash = $1', [await sha256(token)]))[0];
  if (!row || row.agent_id) return;
  const a = await createAgent(t.ctx.db, { orgId: row.org_id, userId: row.user_id, name: 'vantage', client: 'vantage', host: 'laptop-1' });
  await t.ctx.db.query('update tokens set agent_id = $1 where id = $2', [a.id, row.id]);
}

/** The laptop's bridge wired to the in-process hub, as an agent on a machine with a disk sees it. With no app, the hub cannot be reached. */
export async function laptop(t: TestApp | undefined, link: HubLink, opts: Pick<BridgeOptions, 'beatEveryMs' | 'facts' | 'run' | 'costOf' | 'handout'> & { readonly asPerson?: boolean } = {}): Promise<Laptop> {
  // A laptop signs in through the device flow, so its token names an agent; asPerson keeps a token a person made by hand.
  const { asPerson, ...bridgeOpts } = opts;
  if (t && !asPerson) await asDevice(t, link.token);
  const logs: string[] = [];
  const calls: CallMeasure[] = [];
  const fetchViaApp = (input: string | URL, init?: RequestInit): Promise<Response> => {
    if (!t) throw new Error('connect ECONNREFUSED');
    return Promise.resolve(t.app.request(String(input).replace(link.url, ''), init));
  };
  const connectHub = async (l: HubLink, headers: Readonly<Record<string, string>>): Promise<Client> => {
    if (!t) throw new Error('connect ECONNREFUSED');
    const transport = new StreamableHTTPClientTransport(new URL(`${l.url}/mcp?tools=all`), { fetch: (input, init) => Promise.resolve(t.app.request(String(input), init)), requestInit: { headers: { authorization: `Bearer ${l.token}`, ...headers } } });
    const client = new Client({ name: 'bridge-test', version: '0' });
    await client.connect(transport);
    return client;
  };
  // Each test laptop is its own session unless the test names one; the machine running the tests may be an agent session itself.
  const bridge = await createBridge(link, { connectHub, fetch: fetchViaApp, log: (line) => logs.push(line), onCall: (m) => calls.push(m), run: randomUUID(), facts: async () => undefined, ...bridgeOpts });
  const [a, b] = InMemoryTransport.createLinkedPair();
  await bridge.connect(a);
  const client = new Client({ name: 'agent', version: '0' });
  await client.connect(b);
  const call = async (name: string, args: Record<string, unknown> = {}): Promise<string> => ((await client.callTool({ name, arguments: args })).content as { text?: string }[]).map((c) => c.text ?? '').join('\n');
  return { client, logs, calls, call, endRun: bridge.endRun };
}
