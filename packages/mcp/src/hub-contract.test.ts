/** A bridge as old as its plugin calls a hub newer than itself by the hub's own schema; a task the hub refuses gets one refusal that names the shape. */
import { describe, expect, test } from 'bun:test';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { createBridge } from './bridge.ts';
import { ITEM, TASK_SHAPE } from './item-tool.ts';

/** A hub a release ahead of the bridge: its task takes a field the bridge's copy has never heard of. */
async function newerHub(): Promise<{ client: Client; got: Record<string, unknown>[] }> {
  const got: Record<string, unknown>[] = [];
  const hub = new McpServer({ name: 'hub', version: '1' });
  const step = z.object({ title: z.string(), needs: z.string(), due: z.string().describe('a field newer than the bridge') }).strict();
  const action = z.object({ item: z.string(), key: z.string().optional(), task: z.object({ steps: z.array(step) }).strict().optional(), attach: z.object({ name: z.string(), data: z.string() }).optional() }).strict();
  hub.registerTool(ITEM.name, { description: 'items', inputSchema: { actions: z.array(action) } }, async (args) => {
    got.push(...args.actions);
    return { content: [{ type: 'text', text: 'landed' }] };
  });
  const [a, b] = InMemoryTransport.createLinkedPair();
  await hub.connect(a);
  const client = new Client({ name: 'bridge', version: '0' });
  await client.connect(b);
  return { client, got };
}

async function agentOn(hub: Client): Promise<Client> {
  const ok = async (): Promise<Response> => new Response('{}', { status: 200, headers: { 'content-type': 'application/json' } });
  const bridge = await createBridge({ url: 'http://hub.test', token: 'token' }, { connectHub: async () => hub, fetch: ok, log: () => undefined, run: 'run-1', facts: async () => undefined, beatEveryMs: 3_600_000, all: true });
  const [a, b] = InMemoryTransport.createLinkedPair();
  await bridge.connect(a);
  const agent = new Client({ name: 'agent', version: '0' });
  await agent.connect(b);
  return agent;
}

const textOf = (r: Awaited<ReturnType<Client['callTool']>>): string => (r.content as { text?: string }[]).map((c) => c.text ?? '').join('\n');

describe('the bridge and a newer hub', () => {
  test('the bridge lists the hub schema and passes a task shape only the hub knows, instead of refusing it', async () => {
    const { client, got } = await newerHub();
    const agent = await agentOn(client);
    const listed = (await agent.listTools()).tools.find((t) => t.name === ITEM.name)!;
    const part = z.object({ properties: z.record(z.string(), z.unknown()).optional(), required: z.array(z.string()).optional() });
    const action = z.object({ properties: z.object({ actions: z.object({ items: z.object({ properties: z.record(z.string(), part) }) }) }) }).parse(listed.inputSchema).properties.actions.items.properties;
    expect(Object.keys(action['task']!.properties!)).toEqual(['steps']);
    expect(action['attach']!.required).toEqual(['file']);

    const r = await agent.callTool({ name: ITEM.name, arguments: { actions: [{ item: 'SW-1', task: { steps: [{ title: 'Sign in to the console', needs: 'sign-in', due: 'today' }] } }] } });
    expect(textOf(r)).toBe('landed');
    expect(got[0]?.['task']).toEqual({ steps: [{ title: 'Sign in to the console', needs: 'sign-in', due: 'today' }] });
  });

  test('a file to attach is still given by its path and reaches the hub as its bytes', async () => {
    const { client, got } = await newerHub();
    const agent = await agentOn(client);
    const file = join(mkdtempSync(join(tmpdir(), 'hub-contract-')), 'note.txt');
    writeFileSync(file, 'hello');
    expect(textOf(await agent.callTool({ name: ITEM.name, arguments: { actions: [{ item: 'SW-1', attach: { file } }] } }))).toBe('landed');
    expect(got[0]?.['attach']).toEqual({ name: 'note.txt', data: Buffer.from('hello').toString('base64') });
  });
});

describe("the hub's task", () => {
  const actions = z.object(ITEM.shape);
  const refusals = (task: unknown): string[] => {
    const r = actions.safeParse({ actions: [{ item: 'SW-1', task }] });
    return r.success ? [] : r.error.issues.map((i) => i.message);
  };

  test('takes each shape the guide documents', () => {
    const check = { connector: 'ops', path: '/signed-in', read: '$.signedIn', pass: ['true'], found: 'The console knows the person.' };
    expect(refusals({ steps: [{ title: 'Sign in to the ops console once', needs: 'sign-in', because: 'The console takes only its own passkey.', body: 'Open the ops console and sign in with your passkey.', blocks: 1, check }, { title: 'Publish the status edition', needs: 'act', act: 'status', blocks: 2 }] })).toEqual([]);
    expect(refusals({ steps: [{ title: 'Accept the record', needs: 'act', blocks: 1, check: { hub: 'SHOP-2001#status', has: 'accepted', found: 'The record is accepted.' } }] })).toEqual([]);
    expect(refusals({ steps: [{ title: 'Plug in the key', body: 'The one in the top drawer', needs: 'body', because: 'The key is a device in a drawer.', blocks: 1, unseen: 'The key is in a drawer.', verify: 'Try what the step was for, and see it work.' }], to: 'team:ops', late: 'The key was found only after the first step' })).toEqual([]);
  });

  test('refuses a step of the old catch-all need, and names the path an act or a fact takes instead (ORC-2007)', () => {
    const said = refusals({ steps: [{ title: 'Turn the checkout flag on', needs: 'hands', blocks: 1, unseen: 'Only the console shows it.', verify: 'Try what the step was for, and see it work.' }] });
    expect(said).toHaveLength(1);
    expect(said[0]).toContain('ask for the run of the Orrery action');
    expect(said[0]).toContain('a question with fields');
  });

  test('refuses a wrong shape once, naming every fault and the shape that passes', () => {
    for (const wrong of [{ title: 'Plug in the key', body: 'How' }, { steps: [{ title: 'Plug in the key', body: 'How' }] }, { title: 'Plug in the key', steps: [{ title: 'Plug in the key', needs: 'body' }] }]) {
      const said = refusals(wrong);
      expect(said).toHaveLength(1);
      expect(said[0]).toContain(TASK_SHAPE);
    }
    expect(refusals({ title: 'Plug in the key', body: 'How' })[0]).toContain('"title", "body"');
  });
});
