import { expect, test } from 'bun:test';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { join } from 'node:path';
import { createMcpServer } from './server.ts';

const shop = join(import.meta.dir, '..', '..', '..', 'examples', 'shop', 'shop.vantage.yaml');

async function connect(opts?: Parameters<typeof createMcpServer>[0]): Promise<Client> {
  const client = new Client({ name: 'test', version: '0' });
  const [a, b] = InMemoryTransport.createLinkedPair();
  await createMcpServer(opts).connect(a);
  await client.connect(b);
  return client;
}

test('the local server answers each tool in the shape an agent reads: text, a picture with its notes, a file as a resource', async () => {
  const client = await connect();
  expect((await client.listTools()).tools.map((t) => t.name).sort()).toEqual(['vantage_explore', 'vantage_export', 'vantage_icons', 'vantage_import', 'vantage_outline', 'vantage_read', 'vantage_render', 'vantage_validate']);
  const call = async (name: string, args: Record<string, unknown>) => {
    const r = await client.callTool({ name, arguments: args });
    return { isError: r.isError, content: r.content as { type: string; mimeType?: string; text?: string; resource?: { mimeType?: string; blob?: string; text?: string } }[] };
  };
  expect((await call('vantage_validate', { file: shop })).content[0]!.text).toContain('ok: 22 nodes');
  expect((await call('vantage_validate', { text: 'nodes: [' })).isError).toBe(true);
  const png = (await call('vantage_render', { file: shop, view: 'context', scale: 1 })).content;
  expect([png[0]!.type, png[0]!.mimeType]).toEqual(['image', 'image/png']);
  expect(png[1]!.text).toContain('score');
  const pdf = (await call('vantage_render', { file: shop, view: 'context', format: 'pdf' })).content[0]!;
  expect([pdf.type, pdf.resource!.mimeType, Buffer.from(pdf.resource!.blob!, 'base64').subarray(0, 4).toString()]).toEqual(['resource', 'application/pdf', '%PDF']);
  expect((await call('vantage_render', { file: shop, view: 'context', format: 'drawio' })).content[0]!.resource!.text).toContain('<mxfile');
  const imported = await call('vantage_import', { file: join(import.meta.dir, '..', '..', 'import', 'fixtures', 'flat.drawio') });
  expect(imported.isError).toBe(false);
  expect(imported.content[0]!.text).toContain('name: Browser');
  expect(imported.content[1]!.text).toContain('Order Flow: 7 shapes');
  await client.close();
});

test('a server without file access offers no tool that reads a path', async () => {
  const client = await connect({ files: false });
  expect((await client.listTools()).tools.map((t) => t.name)).not.toContain('vantage_import');
  await client.close();
});

test('the export says where a deck goes to be shared with a link, with file access or without', async () => {
  for (const files of [true, false]) {
    const client = await connect({ files });
    const exp = (await client.listTools()).tools.find((t) => t.name === 'vantage_export');
    expect(exp?.description).toContain('files/new/<name>.pptx');
    await client.close();
  }
});
