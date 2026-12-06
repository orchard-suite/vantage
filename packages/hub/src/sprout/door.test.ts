import { describe, expect, test } from 'bun:test';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { sproutDoor } from '../mcp/index.ts';
import { personPrincipal } from '../models/desk.ts';
import { SAMPLE_YAML, testApp } from '../testing.ts';
import { SPROUT_AGENT } from './principal.ts';
import { createConversation, deleteConversations } from './store.ts';

describe("Sprout's door into the hub", () => {
  test("offers the hub's own tools as the person, and a version Sprout saves names the conversation that asked for it", async () => {
    const t = await testApp();
    const me = await t.bearer('author');
    const ws = ((await t.json('/api/v1/workspaces', { headers: me.headers })).body['workspaces'] as { slug: string }[])[0]!.slug;
    const owner = { orgId: me.principal.orgId, userId: me.principal.userId };
    const c = await createConversation(t.ctx.db, owner, '');
    const person = (await personPrincipal(t.ctx.db, owner.userId))!;
    const door = sproutDoor(t.ctx, { ...person, surface: 'mcp', agent: SPROUT_AGENT, conversation: c.id }, [], async () => 'never asked');
    const [client, server] = InMemoryTransport.createLinkedPair();
    await door.server.connect(server);
    const mcp = new Client({ name: 'test', version: '0' });
    await mcp.connect(client);

    const tools = (await mcp.listTools()).tools.map((x) => x.name);
    expect(tools).toContain('vantage_write');
    expect(tools.every((n) => n.startsWith('vantage_'))).toBe(true);

    const r = await mcp.callTool({ name: 'vantage_write', arguments: { writes: [{ address: `${ws}/sample`, text: SAMPLE_YAML }] } });
    expect(r.isError).not.toBe(true);
    const versionsOf = () => t.ctx.db.query<{ author_user_id: string; surface: string; conversation_id: string | null }>("select v.author_user_id, v.surface, v.conversation_id from versions v join documents d on d.id = v.document_id where d.slug = 'sample'");
    expect(await versionsOf()).toEqual([{ author_user_id: owner.userId, surface: 'mcp', conversation_id: c.id }]);

    // The version outlives the conversation; it only stops naming it.
    await deleteConversations(t.ctx.db, owner, [c.id]);
    expect(await versionsOf()).toEqual([{ author_user_id: owner.userId, surface: 'mcp', conversation_id: null }]);
    await mcp.close();
    await door.close();
    await t.ctx.db.close();
  });
});
