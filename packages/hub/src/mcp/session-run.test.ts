/** Each connection to the hub's MCP door, and each Sprout conversation, is its own run (VAN-2009), so a mark an area leaves on one session never fences another (VAN-2023). */
import { SHARED_HOST } from '../sprout/hosts.ts';
import { describe, expect, test } from 'bun:test';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { sproutDoor } from './index.ts';
import { sproutPrincipal } from '../sprout/principal.ts';
import { createConversation } from '../sprout/store.ts';
import { SAMPLE_YAML, world } from '../testing.ts';

type Answer = { content: { text: string }[]; isError?: boolean };

/** Bob holds a restricted area with a private plan in it, beside his own space. */
const restricted = world(async (t) => {
  const ada = await t.bearer('ada', { admin: true });
  const bob = await t.bearer('bob');
  const on = await t.json(`/api/v1/admin/users/${bob.principal.userId}`, { method: 'PATCH', headers: ada.headers, body: JSON.stringify({ area: true }) });
  const area = String(on.body['area']);
  expect((await t.json(`/api/v1/workspaces/${area}/documents`, { method: 'POST', headers: bob.headers, body: JSON.stringify({ name: 'Private plan', yaml: SAMPLE_YAML }) })).status).toBe(201);
  const doc = (await t.ctx.db.query<{ slug: string }>('select d.slug from documents d join workspaces w on w.id = d.workspace_id where w.slug = $1', [area]))[0]!.slug;
  const home = (await t.ctx.db.query<{ slug: string }>("select slug from workspaces where kind = 'personal' and owner_user_id = $1", [bob.principal.userId]))[0]!.slug;
  return { area, doc, home };
});

describe('a session over HTTP', () => {
  test('two connections with one token are two runs: the one that reads an area is marked, the other still writes', async () => {
    const t = await restricted();
    const bob = await t.bearer('bob');
    const { area, doc, home } = t.made;

    const connect = async () => {
      const transport = new StreamableHTTPClientTransport(new URL('http://hub.test/mcp?tools=all'), {
        fetch: (input, init) => Promise.resolve(t.app.request(String(input), init)),
        requestInit: { headers: bob.headers },
      });
      const client = new Client({ name: 'test', version: '0' });
      await client.connect(transport);
      return { client, transport };
    };
    const one = await connect();
    const two = await connect();
    expect(one.transport.sessionId).toBeTruthy();
    expect(two.transport.sessionId).toBeTruthy();
    expect(one.transport.sessionId).not.toBe(two.transport.sessionId);

    const read = (await one.client.callTool({ name: 'vantage_read', arguments: { addresses: [`${area}/${doc}`] } })) as Answer;
    expect(read.isError).toBeFalsy();

    const write = (c: Client, name: string) => c.callTool({ name: 'vantage_write', arguments: { writes: [{ address: `${home}/${name}`, text: SAMPLE_YAML.replace('title: Sample', `title: ${name}`) }] } }) as Promise<Answer>;
    const fenced = await write(one.client, 'from-one');
    expect(fenced.content[0]!.text).toContain('restricted area');
    expect(fenced.content[0]!.text).toContain(`by vantage_read ${area}/${doc}`);
    expect(fenced.content[0]!.text).toContain('guide#who-reads-a-workspace-its-level-and-its-work-kind');
    expect(fenced.content[0]!.text).not.toContain('guide#working-in-a-hub');
    const free = await write(two.client, 'from-two');
    expect(free.isError).toBeFalsy();
    expect(free.content[0]!.text).not.toContain('restricted area');

    const marked = await t.ctx.db.query<{ run: string }>('select run from run_marks');
    expect(marked.map((m) => m.run)).toEqual([one.transport.sessionId!]);
    await one.client.close();
    await two.client.close();
  });

  test('a run the caller names in its run header wins over the connection', async () => {
    const t = await restricted();
    const me = await t.bearer('agent');
    const init = { jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'test', version: '0' } } };
    const headers = { ...me.headers, 'content-type': 'application/json', accept: 'application/json, text/event-stream' };
    const named = await t.app.request('/mcp', { method: 'POST', headers: { ...headers, 'x-vantage-run': 'run-7' }, body: JSON.stringify(init) });
    expect(named.status).toBe(200);
    expect(named.headers.get('mcp-session-id')).toBe('run-7');
    const plain = await t.app.request('/mcp', { method: 'POST', headers, body: JSON.stringify(init) });
    expect(plain.headers.get('mcp-session-id')).toMatch(/^mcp:[\w-]+$/);
  });
});

describe('Sprout in the hub', () => {
  test("one conversation's read never fences or bases a write in another, its person's or anyone's", async () => {
    const t = await restricted();
    const bob = await t.bearer('bob');
    const ada = await t.bearer('ada');
    const { area, doc, home } = t.made;
    const adaHome = (await t.ctx.db.query<{ slug: string }>("select slug from workspaces where kind = 'personal' and owner_user_id = $1", [ada.principal.userId]))[0]!.slug;

    const open = async (userId: string, orgId: string) => {
      const c = await createConversation(t.ctx.db, { orgId, userId }, '', SHARED_HOST);
      const door = sproutDoor(t.ctx, (await sproutPrincipal(t.ctx.db, userId, c.id))!, [], async () => 'never asked');
      const [client, server] = InMemoryTransport.createLinkedPair();
      await door.server.connect(server);
      const mcp = new Client({ name: 'test', version: '0' });
      await mcp.connect(client);
      return { call: (name: string, args: Record<string, unknown>) => mcp.callTool({ name, arguments: args }) as Promise<Answer>, close: async () => (await mcp.close(), await door.close()) };
    };
    const one = await open(bob.principal.userId, bob.principal.orgId);
    const two = await open(bob.principal.userId, bob.principal.orgId);
    const hers = await open(ada.principal.userId, ada.principal.orgId);
    const write = (c: typeof one, ws: string, name: string, text = SAMPLE_YAML.replace('title: Sample', `title: ${name}`)) => c.call('vantage_write', { writes: [{ address: `${ws}/${name}`, text }] });

    expect((await one.call('vantage_read', { addresses: [`${area}/${doc}`] })).isError).toBeFalsy();
    expect((await write(one, home, 'from-one')).content[0]!.text).toContain('restricted area');
    expect((await write(two, home, 'from-two')).isError).toBeFalsy();
    expect((await write(hers, adaHome, 'from-hers')).isError).toBeFalsy();

    // A whole rewrite merges from the version its own conversation read: one that read nothing is refused, though another read it.
    expect((await two.call('vantage_read', { addresses: [`${home}/from-two`] })).isError).toBeFalsy();
    const blind = await write(one, home, 'from-two', SAMPLE_YAML.replace('title: Sample', 'title: Stale'));
    expect(blind.isError).toBe(true);
    expect(blind.content[0]!.text).toContain('read it whole first');

    await one.close();
    await two.close();
    await hers.close();
  });
});
