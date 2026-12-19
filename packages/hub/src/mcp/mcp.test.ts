/** The hub's agent door (VAN-0002): who may call it, what it lists, and the climb from outline to patch that every agent uses. */
import { describe, expect, test } from 'bun:test';
import { BUDGET, CORE, DOOR_HEADER, GROUPS, INSTRUCTIONS_LEAD, TOKEN_HEADER, TOOL_DOOR } from '@vantage/mcp';
import { world, SAMPLE_YAML } from '../testing.ts';
import { agent } from './testing.ts';
import { JOURNAL_TOOLS } from './journal-tools.ts';

const WITH_PAGE = `${SAMPLE_YAML}  - id: guide
    kind: doc
    title: Guide
    file: pages/guide.md
    beside: context
`;
const GUIDE = '# Guide\n\n## Orders\n\nThe [[shop-api]] takes orders.\n\n## Refunds\n\nNot yet.\n';

/** A hub with one agent's token and nothing written. */
const hub = world(async (t) => {
  const me = await t.bearer('agent');
  return { headers: me.headers, token: me.token };
});

describe('the agent door over http', () => {
  test('a bridge, old or new, reads the guide with the tools that work on files, and a direct connection never reads of them', async () => {
    const t = await hub();
    const reads = async (headers: Record<string, string>, query: string): Promise<boolean> =>
      (await (await agent(t, { ...t.made.headers, ...headers }, query)).call('vantage_find', { query: 'vantage_checkout', in: 'guide' })).includes('guide:');
    expect(await reads({ [DOOR_HEADER]: 'bridge' }, '?tools=all')).toBe(true);
    // A bridge from before the door header always asked for every tool; the plugin's direct wiring never does.
    expect(await reads({}, '?tools=all')).toBe(true);
    expect(await reads({}, '')).toBe(false);
    expect(await reads({ [DOOR_HEADER]: 'direct' }, '?tools=all')).toBe(false);
  });

  test('rejects without a bearer, lists the core and the tool door, and sends the climb', async () => {
    const t = await hub();
    const me = t.made;
    expect((await t.app.request('/mcp', { method: 'POST', body: '{}' })).status).toBe(401);
    const a = await agent(t, me.headers);
    const tools = (await a.client.listTools()).tools.map((x) => x.name);
    expect(tools).toEqual([...CORE, TOOL_DOOR]);
    const journal = (await (await agent(t, me.headers, '?tools=journal')).client.listTools()).tools.map((x) => x.name);
    expect(journal).toEqual([...CORE, ...JOURNAL_TOOLS, TOOL_DOOR]);
    expect(a.client.getInstructions()).toStartWith(INSTRUCTIONS_LEAD);
    expect(INSTRUCTIONS_LEAD.length).toBeLessThanOrEqual(BUDGET.standing.instructionsLead);
    // A host that loads tools on demand itself asks for every tool, and gets no door.
    const all = (await (await agent(t, me.headers, '?tools=all')).client.listTools()).tools.map((x) => x.name);
    expect(all).toContain('vantage_history');
    expect(all).not.toContain(TOOL_DOOR);
    expect(all).toContain('vantage_export');
    // Every tool is in the core or in exactly one group, so none is listed under "other".
    const grouped = Object.values(GROUPS).flatMap((g) => g.tools);
    expect(all.filter((n) => !CORE.includes(n) && grouped.filter((g) => g === n).length !== 1)).toEqual([]);
  });

  test('a token in the token header signs in, no token asks the client to sign in, and it wins over Authorization', async () => {
    const t = await hub();
    const me = t.made;
    const bare = await t.app.request('/mcp', { method: 'POST', body: '{}' });
    expect(bare.status).toBe(401);
    expect(bare.headers.get('www-authenticate')).toContain('resource_metadata="http://hub.test/.well-known/oauth-protected-resource/mcp"');
    expect((await t.app.request('/mcp', { method: 'POST', body: '{}', headers: { [TOKEN_HEADER]: '' } })).status).toBe(401);
    const a = await agent(t, { [TOKEN_HEADER]: me.token });
    expect((await a.client.listTools()).tools.map((x) => x.name)).toEqual([...CORE, TOOL_DOOR]);
    // The token the person set wins; one that fails still lets the client's own sign-in through.
    const both = await agent(t, { authorization: 'Bearer vt_revoked', [TOKEN_HEADER]: me.token });
    expect((await both.client.listTools()).tools.length).toBeGreaterThan(0);
    const stale = await agent(t, { ...me.headers, [TOKEN_HEADER]: 'vt_revoked' });
    expect((await stale.client.listTools()).tools.length).toBeGreaterThan(0);
  });

  test('write, outline, find, read a part, patch, and the tools on demand', async () => {
    const t = await hub();
    const me = t.made;
    const a = await agent(t, me.headers);
    const saved = await a.call('vantage_write', { writes: [{ address: '~/sample', text: WITH_PAGE }, { address: '~/sample/pages/guide.md', text: GUIDE }], message: 'from agent' });
    const ws = /saved (\S+)\/sample version/.exec(saved)![1]!;
    expect(saved).toContain(`http://hub.test/w/${ws}/sample`);

    const root = await a.call('vantage_outline', {});
    expect(root).toContain(`${ws}  `);
    expect(root).toContain('1 document');
    const doc = await a.call('vantage_outline', { address: `${ws}/sample` });
    expect(doc).toContain('views (2)');
    expect(doc).toContain('context  relation  Context');
    expect(doc).toContain('shoppers, shop-api, orders-db');
    expect(doc).toContain(`${ws}/sample/pages/guide.md`);
    expect(await a.call('vantage_outline', { address: `${ws}/sample/pages/guide.md` })).toContain('#refunds  Refunds  L7-9  20 chars');

    const found = await a.call('vantage_find', { query: 'takes orders', in: '~' });
    expect(found).toContain(`${ws}/sample  http://hub.test/w/${ws}/sample`);
    expect(found).toContain(`${ws}/sample:8:`);
    expect(found).toContain(`${ws}/sample/pages/guide.md:5: The [[shop-api]] takes orders.`);

    const view = await a.call('vantage_read', { addresses: [`${ws}/sample#views.context`, `${ws}/sample/pages/guide.md#refunds`] });
    expect(view).toContain('question: Who talks to whom?');
    expect(view).not.toContain('Shoppers');
    expect(view).toContain('## Refunds\n\nNot yet.');
    expect(view).not.toContain('## Orders');
    const version = /version (\S+)/.exec(view)![1]!;
    expect(await a.call('vantage_read', { addresses: [`${ws}/sample`], held: { [`${ws}/sample`]: version } })).toContain('unchanged');

    // One call changes the YAML by text, the YAML by path, and the page; it is one version.
    const patched = await a.call('vantage_patch', {
      edits: [
        { address: `${ws}/sample`, old: 'subtitle: node service', new: 'subtitle: bun service' },
        { address: `${ws}/sample`, op: 'set', path: 'views.context.title', value: 'The context' },
        { address: `${ws}/sample/pages/guide.md`, old: 'Not yet.', new: 'Within a day.' },
      ],
      message: 'three small changes',
    });
    expect(patched).toMatch(new RegExp(`^saved ${ws}/sample version \\S+\\.`));
    const history = await a.call(TOOL_DOOR, { tool: 'vantage_history', arguments: { address: `${ws}/sample` } });
    expect(history.split('\n').length).toBe(2);
    const after = await a.call('vantage_read', { addresses: [`${ws}/sample#nodes.shop-api`, `${ws}/sample/pages/guide.md#refunds`] });
    expect(after).toContain('subtitle: bun service');
    expect(after).toContain('Within a day.');

    // Reading a thing and writing the same text back changes nothing: no new version.
    const whole = async (address: string): Promise<string> => (await a.call('vantage_read', { addresses: [address] })).replace(/^===[^\n]*\n/, '');
    const back = await a.call('vantage_write', { writes: [{ address: `${ws}/sample`, text: await whole(`${ws}/sample`) }, { address: `${ws}/sample/pages/guide.md`, text: await whole(`${ws}/sample/pages/guide.md`) }] });
    expect(back).toContain('unchanged');
    expect((await a.call(TOOL_DOOR, { tool: 'vantage_history', arguments: { address: `${ws}/sample` } })).split('\n').length).toBe(2);

    // A patch that misses or matches twice saves nothing and says why.
    const miss = await a.attempt('vantage_patch', { edits: [{ address: `${ws}/sample`, old: 'subtitle: go service', new: 'x' }] });
    expect(miss.isError).toBe(true);
    expect(miss.text).toContain('old was not found');
    expect(miss.text).toContain('Nearest lines: L7: subtitle: bun service');
    const twice = await a.attempt('vantage_patch', { edits: [{ address: `${ws}/sample`, old: 'type:', new: 'kind:' }] });
    expect(twice.text).toContain('3 times');
    expect((await a.call(TOOL_DOOR, { tool: 'vantage_history', arguments: { address: `${ws}/sample` } })).split('\n').length).toBe(2);

    // A write with errors saves nothing.
    const bad = await a.attempt('vantage_write', { writes: [{ address: `${ws}/sample`, text: WITH_PAGE.replace('type: api', 'type: phone') }] });
    expect(bad.isError).toBe(true);
    expect(bad.text).toContain('unknown-type');

    // The door lists the rest by group, describes one, and calls it.
    expect(await a.call(TOOL_DOOR, {})).toContain('review: vantage_comments');
    expect(await a.call(TOOL_DOOR, { group: 'documents' })).toContain('vantage_diff: Unified diff between two versions');
    expect(await a.call(TOOL_DOOR, { tool: 'vantage_diff' })).toContain('- workspace (needed): text');
    await a.call(TOOL_DOOR, { tool: 'vantage_comment', arguments: { workspace: ws, document: 'sample', text: 'check the label', view: 'context', targets: ['shop-api'] } });
    const listed = await a.call(TOOL_DOOR, { tool: 'vantage_comments', arguments: { workspace: ws, document: 'sample' } });
    expect(listed).toContain('view=context boxes=shop-api');
    // Through the door or by its own name, a tool answers the same.
    expect(await a.call('vantage_comments', { workspace: ws, document: 'sample' })).toBe(listed);

    // The tool that checks takes the address; nothing is sent back to the hub.
    expect(await a.call('vantage_validate', { address: `${ws}/sample` })).toContain(`ok: ${ws}/sample version`);

    const surfaces = await t.ctx.db.query<{ surface: string }>("select distinct surface from audit where what = 'document.save'");
    expect(surfaces.map((s) => s.surface)).toEqual(['mcp']);
  });

  test('the guide and the schema are read by part, never whole', async () => {
    const t = await hub();
    const a = await agent(t, t.made.headers);
    const outline = await a.call('vantage_outline', { address: 'guide' });
    expect(outline).toContain('#relations  Relations');
    const topic = await a.call('vantage_read', { addresses: ['guide#relations'] });
    expect(topic).toContain('## Relations');
    expect(topic.length).toBeLessThan(8000);
    expect(await a.call('vantage_read', { addresses: ['guide'] })).toContain('read it by part');
    expect(await a.call('vantage_outline', { address: 'schema' })).toContain('#');
  });
});
