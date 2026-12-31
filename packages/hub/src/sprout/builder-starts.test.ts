/**
 * The builder an item starts as (ORC-0080): the one a person named, else
 * the nearest default: its area's, its space's, its department's, and only
 * then the template its kind names. It runs on that builder's template,
 * and its run keeps its name, which its instructions and tools follow.
 */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { bare, type TestApp } from '../testing.ts';
import { agent, type Agent } from '../mcp/testing.ts';
import { runAction } from '../mcp/item-tools.ts';
import { itemPart } from '../text/items.ts';
import { openToAll, tell } from '../templates/fixture.ts';
import { fakeShed } from '../toolshed/testing.ts';
import { findItem } from '../tracking/access.ts';
import { itemTransaction } from '../tracking/feed.ts';
import { goPass } from '../tracking/go-check.ts';
import { listsFor } from '../tracking/projects.ts';
import { append, HUB, stateById } from '../tracking/store.ts';
import { move, put } from '../tracking/write.ts';
import { endConversation } from './end-conversation.ts';
import { startOnItem } from './item-start.ts';

const SHED = fakeShed([
  { name: 'technology', unit: 'Technology', layer: 'technology' },
  { name: 'platform', under: 'technology', unit: 'Platform', layer: 'platform', builders: [{ name: 'platform-builder', template: 'code-fixer' }] },
  { name: 'finance', unit: 'Finance', layer: 'finance', builders: [{ name: 'finance-builder', template: 'brief-writer' }, { name: 'audit-builder', template: 'secret-writer' }] },
]);
const KIND = `title: Work
kind: { prefix: SW, name: Work, base: work-item, template: brief-writer }
views: []
`;

describe('the builder an item starts as', () => {
  let t: TestApp;
  let ada: Awaited<ReturnType<TestApp['bearer']>>;
  let lead: Agent;
  let lee: Awaited<ReturnType<TestApp['bearer']>>;
  beforeAll(async () => {
    t = await bare(SHED.hub);
    ada = await t.bearer('ada', { admin: true });
    lead = await agent(t, ada.headers);
    await tell(t.ctx, ada.principal.orgId, { name: 'brief-writer' }, { name: 'code-fixer' }, { name: 'secret-writer' });
    await openToAll(t.ctx, ada.principal.orgId, 'brief-writer', 'code-fixer');
    await lead.call('vantage_tool', { tool: 'vantage_workspaces', arguments: { action: 'create', name: 'Shop', slug: 'shop' } });
    expect((await t.json('/api/v1/workspaces/shop/documents', { method: 'POST', headers: ada.headers, body: JSON.stringify({ yaml: KIND }) })).status).toBe(201);
    lee = await t.bearer('lee');
    await t.ctx.db.query("insert into grants (id, org_id, workspace_id, role, subject_kind, subject_id, starts) select 'g-lee', org_id, id, 'author', 'user', $1, true from workspaces where slug = 'shop'", [lee.principal.userId]);
    const text = (await t.json('/api/v1/text/read?address=sprout', { headers: ada.headers })).body['text'] as string;
    expect((await t.json('/api/v1/text/write', { method: 'POST', headers: ada.headers, body: JSON.stringify({ writes: [{ address: 'sprout', text: text.replace('shared: false', 'shared: true') }] }) })).status).toBe(200);
  });
  afterAll(async () => {
    SHED.stop();
    await t.ctx.db.close();
  });

  const work = async (title: string): Promise<string> => (await put(t.ctx, ada.principal, { kind: 'SW', title, owner: 'me' }, undefined)).key;
  const seated = async (key: string) => (await t.ctx.db.query<{ builder: string | null; template: string | null }>('select c.builder, c.template from sprout_conversations c join items i on i.id = c.item_id where i.key = $1 order by c.created_at desc limit 1', [key]))[0];
  const scopes = (platform: boolean) => t.json('/api/v1/scopes', { method: 'PUT', headers: ada.headers, body: JSON.stringify({ source: 'hub', scopes: [{ id: 'tech', name: 'Technology', kind: 'division' }, { id: 'plat', name: 'Platform', kind: 'department', parent: 'tech' }, { id: 'tills', name: 'Tills', kind: 'team', parent: 'plat' }], workspaces: platform ? { shop: 'tills' } : {} }) });

  test('with no builder declared for its space, it runs on the template its kind names', async () => {
    const key = await work('Before any builder');
    await startOnItem(t.ctx, ada.principal, key, {});
    expect(await seated(key)).toEqual({ builder: null, template: 'brief-writer' });
  });

  test("its department's builder comes before the kind's template, found from a team the shed has no entry for", async () => {
    expect((await scopes(true)).status).toBe(200);
    const key = await work("The department's");
    expect(await itemPart(t.ctx, ada.principal, key, 'templates')).toContain('platform-builder  platform-builder (code-fixer)  (the default)');
    expect(await startOnItem(t.ctx, ada.principal, key, {})).toMatchObject({ started: true, line: `${key} runs on platform-builder (code-fixer)` });
    expect(await seated(key)).toEqual({ builder: 'platform-builder', template: 'code-fixer' });
  });

  test("a space's own default comes first, and a person picks among those it takes", async () => {
    await lead.call('vantage_write', { writes: [{ address: 'instructions/shop', text: '---\nbuilder: finance-builder\nbuilders: [platform-builder, audit-builder]\n---\nCall orders tickets.' }] });
    const own = await work("The space's");
    await startOnItem(t.ctx, ada.principal, own, {});
    expect(await seated(own)).toEqual({ builder: 'finance-builder', template: 'brief-writer' });

    const picked = await work('One a person picked');
    const offer = (await t.json(`/api/v1/items/${picked}/templates`, { headers: lee.headers })).body as unknown as { picks: { builder?: string }[]; default?: { builder?: string } };
    // One on a template nobody gave them is not offered.
    expect(offer.picks.map((x) => x.builder)).toEqual(['finance-builder', 'platform-builder']);
    expect(offer.default?.builder).toBe('finance-builder');
    await runAction(t.ctx, ada.principal, { item: picked, delegate: 'platform-builder' });
    expect(await seated(picked)).toEqual({ builder: 'platform-builder', template: 'code-fixer' });
    await expect(startOnItem(t.ctx, ada.principal, await work('Not a builder here'), { builder: 'nobody-builder' })).rejects.toThrow('nobody-builder is not a place');
    // A template named alone is the builder that runs on it here.
    const named = await work('A template by name');
    await startOnItem(t.ctx, ada.principal, named, { template: 'code-fixer' });
    expect(await seated(named)).toEqual({ builder: 'platform-builder', template: 'code-fixer' });
  });

  test("a space's settings show whose default it is, and a header by itself sets the builder and leaves the words", async () => {
    const page = async () => ((await (await t.app.request('/settings/spaces/shop', { headers: { 'x-forwarded-user': 'ada', 'x-forwarded-email': 'ada@example.com', 'x-vantage-page': '1', accept: 'application/json' } })).json()) as { view: { sprout?: { text: string; builders?: unknown } } }).view.sprout;
    const before = await page();
    expect(before?.builders).toEqual({ own: 'finance-builder', takes: { name: 'finance-builder', from: 'shop' }, others: ['platform-builder', 'audit-builder'], all: ['audit-builder', 'finance-builder', 'platform-builder'] });
    await lead.call('vantage_write', { writes: [{ address: 'instructions/shop', text: '---\nbuilder: null\n---\n' }] });
    const after = await page();
    expect(after?.text).toBe('Call orders tickets.');
    expect(after?.builders).toMatchObject({ takes: { name: 'platform-builder', from: 'platform' }, others: ['platform-builder', 'audit-builder'] });
    await lead.call('vantage_write', { writes: [{ address: 'instructions/shop', text: '---\nbuilder: finance-builder\n---\n' }] });
  });

  test('a start the hub carries out later is the same builder', async () => {
    const key = await work('Started by the check');
    await runAction(t.ctx, ada.principal, { item: key, start: true });
    expect((await t.ctx.db.query<{ go: { seat?: string; builder?: string } }>('select go from items where key = $1', [key]))[0]!.go).toMatchObject({ seat: 'brief-writer', builder: 'finance-builder' });
    await goPass(t.ctx, ada.principal.orgId);
    expect(await seated(key)).toEqual({ builder: 'finance-builder', template: 'brief-writer' });
  });

  describe('however a start comes, it opens the same builder, though the process that carries it reads no Toolshed itself', () => {
    const FINANCE = { builder: 'finance-builder', template: 'brief-writer' };
    /** A worker whose settings name no Toolshed, beside a web whose settings do. */
    const pass = () => goPass({ ...t.ctx, config: { ...t.ctx.config, TOOLSHED_URL: undefined, TOOLSHED_TOKEN: undefined } }, ada.principal.orgId);
    const chats = async (key: string) => t.ctx.db.query<{ id: string; builder: string | null }>('select c.id, c.builder from sprout_conversations c join items i on i.id = c.item_id where i.key = $1 order by c.created_at', [key]);

    test("a press on the item's page", async () => {
      const key = await work('Pressed');
      expect((await t.json(`/api/v1/items/${key}/start`, { method: 'POST', headers: ada.headers, body: '{}' })).status).toBeLessThan(300);
      expect(await seated(key)).toEqual(FINANCE);
    });

    test('an agent, through the item tool', async () => {
      const key = await work('Started by an agent');
      await runAction(t.ctx, ada.principal, { item: key, start: true });
      expect(await chats(key)).toEqual([]);
      await pass();
      expect(await seated(key)).toEqual(FINANCE);
    });

    test('a plan that runs', async () => {
      const shop = (await t.ctx.db.query<{ id: string }>("select id from workspaces where slug = 'shop'"))[0]!.id;
      await listsFor(t.ctx, shop);
      const key = await work('In a plan');
      const plan = (await put(t.ctx, ada.principal, { kind: 'shop/plans', title: 'Sprint 1', owner: 'me' }, undefined)).key;
      await put(t.ctx, ada.principal, { item: key, plan }, undefined);
      await move(t.ctx, ada.principal, plan, { to: 'running' }, undefined);
      await pass();
      expect(await seated(key)).toEqual(FINANCE);
    });

    test.each([['in the same conversation, while that is there', false], ['in a new one, where that is gone', true]] as const)('the hub, after its run stopped: %s', async (_, gone) => {
      const key = await work(`Started again${gone ? ' anew' : ''}`);
      await runAction(t.ctx, ada.principal, { item: key, start: true });
      await pass();
      const { id } = (await findItem(t.ctx, ada.principal, key)).item;
      const [first] = await chats(key);
      if (gone) await endConversation(t.ctx, ada.principal.orgId, { id: first!.id, user_id: ada.principal.userId, turn: null });
      else {
        await t.ctx.db.query("update sprout_queue set state = 'dropped' where conversation_id = $1", [first!.id]);
        await t.ctx.db.query("update sprout_conversations set state = 'done' where id = $1", [first!.id]);
      }
      await itemTransaction(t.ctx.db, async (tx) => append(tx, { orgId: ada.principal.orgId, itemId: id, before: await stateById(tx, id, true), data: { type: 'released', userId: ada.principal.userId, how: 'exited' }, actor: HUB, key: undefined, answer: 'let go', named: () => [] }));
      await t.ctx.db.query("update item_events set at = at - interval '1 hour' where item_id = $1", [id]);
      await pass();
      const now = await chats(key);
      expect(now.map((c) => c.builder)).toEqual(gone ? ['finance-builder', 'finance-builder'] : ['finance-builder']);
      expect(await t.ctx.db.query("select 1 from sprout_queue where conversation_id = $1 and state = 'queued'", [now.at(-1)!.id])).toHaveLength(1);
    });

    test('a builder its space let go of since the start is the one that runs on its template there', async () => {
      const key = await work('Let go of');
      await startOnItem(t.ctx, ada.principal, key, { template: 'code-fixer', builder: 'retired-builder', checked: true });
      expect(await seated(key)).toEqual({ builder: 'platform-builder', template: 'code-fixer' });
    });
  });
});
