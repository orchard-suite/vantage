/** What a call brings beside its answer: outside the answer's size limit, on the hub's door and on a bridge's before it. */
import { expect, test } from 'bun:test';
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { BUDGET } from './index.ts';
import { createFront, TOOL_DOOR, type FrontOptions } from './front.ts';

const LONG = 'a line of an answer\n'.repeat(BUDGET.answerChars / 10);
const takes = (name: string, arg: string) => ({ name, inputSchema: { type: 'object' as const, properties: { [arg]: { type: 'string' } } } });
const TOOLS = [takes('read', 'address'), takes('later', 'slug')];

/** A door in front of `behind`, as a client of it. */
async function door(behind: (name: string, args: Record<string, unknown>) => Promise<CallToolResult>, beside?: FrontOptions['beside']): Promise<Client> {
  const [a, b] = InMemoryTransport.createLinkedPair();
  await createFront({ listTools: async () => TOOLS, callTool: behind }, { name: 'door', version: '0', instructions: '', core: ['read'], beside }).connect(a);
  const client = new Client({ name: 'test', version: '0' });
  await client.connect(b);
  return client;
}
const texts = (r: unknown): string[] => (r as CallToolResult).content.map((c) => (c.type === 'text' ? c.text : ''));

test('a layer comes whole beside an answer that fills its limit, through a second door too', async () => {
  const layer = 'r'.repeat(16_000);
  const asked: unknown[] = [];
  const hub = await door(async () => ({ content: [{ type: 'text', text: LONG }] }), async (tool, args) => (asked.push([tool, args]), layer));
  const bridge = await door(async (name, args) => (await hub.callTool({ name, arguments: args })) as CallToolResult);
  for (const c of [hub, bridge]) {
    const got = texts(await c.callTool({ name: 'read', arguments: { address: 'shop' } }));
    expect(got.at(-1)).toBe(layer);
    expect(got[0]!.length).toBeLessThanOrEqual(BUDGET.answerChars + 500);
  }
  expect(asked[0]).toEqual(['read', { address: 'shop' }]);
  // A tool behind the door of every other tool is asked about by its own name and arguments.
  await hub.callTool({ name: TOOL_DOOR, arguments: { tool: 'later', arguments: { slug: 'shop' } } });
  expect(asked.at(-1)).toEqual(['later', { slug: 'shop' }]);
});

test('a refused call brings nothing beside it', async () => {
  const c = await door(async () => ({ content: [{ type: 'text', text: 'no' }], isError: true }), async () => 'layer');
  expect(texts(await c.callTool({ name: 'read', arguments: {} }))).toEqual(['no']);
});
