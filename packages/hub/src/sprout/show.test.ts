import { expect, test } from 'bun:test';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { SHOW_LIMITS, SHOW_TOOLS } from './contract.ts';
import { GAP_TOOL } from './offer-tools.ts';
import { SECRET_TOOL, sproutServer, SPROUT_SERVER } from './tool-asks.ts';

const WORK = { makers: [], offer: async () => '', gap: async () => '' };

async function connect(admin: boolean): Promise<Client> {
  const [client, server] = InMemoryTransport.createLinkedPair();
  await sproutServer(admin, WORK).connect(server);
  const mcp = new Client({ name: 'test', version: '0' });
  await mcp.connect(client);
  return mcp;
}

const idOf = (name: string): string => `mcp__${SPROUT_SERVER}__${name}`;

test('every conversation can show the person words, a page, and a spot on their own page; only a Platform admin\'s can ask for a secret', async () => {
  const person = await connect(false);
  const names = (await person.listTools()).tools.map((t) => t.name);
  expect(names.map(idOf).sort()).toEqual([SHOW_TOOLS.page, SHOW_TOOLS.message, SHOW_TOOLS.act, idOf(GAP_TOOL)].sort());
  expect((await (await connect(true)).listTools()).tools.map((t) => t.name)).toContain(SECRET_TOOL);

  const sent = await person.callTool({ name: 'send_to_user', arguments: { message: 'Reading the till first.' } });
  expect(sent.content).toEqual([{ type: 'text', text: 'Shown to the person.' }]);
  const drawn = await person.callTool({ name: 'html_render', arguments: { html: '<p>Till</p>', title: 'Till by week' } });
  expect(drawn.content).toEqual([{ type: 'text', text: 'Shown to the person as "Till by week".' }]);
  // A page past its limit is refused, so the conversation never carries it.
  const big = await person.callTool({ name: 'html_render', arguments: { html: 'x'.repeat(SHOW_LIMITS.page + 1), title: 'Too big' } });
  expect(big.isError).toBe(true);
  const marked = await person.callTool({ name: 'show_on_page', arguments: { act: 'mark', target: 'berth four' } });
  expect(marked.content).toEqual([{ type: 'text', text: 'The page takes this now: mark "berth four". It leaves out only a target it does not have. Say in a few words what you showed, and never ask the person to check it for you.' }]);
  // A page of an app beside Sprout opens another of its pages, such as a form with its boxes filled.
  const form = 'https://catalog.example.com/actions/clean?input.host=node-1';
  expect((await person.callTool({ name: 'show_on_page', arguments: { act: 'open', target: form } })).isError).toBeFalsy();
  expect((await person.callTool({ name: 'show_on_page', arguments: { act: 'delete', target: 'HAR-12' } })).isError).toBe(true);
});
