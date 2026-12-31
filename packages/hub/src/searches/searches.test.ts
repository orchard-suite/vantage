/** What people and agents searched for (VAN-3127): kept with no asker, read only by who may open the place, raised when it keeps missing, and cleared by the space's own rule. */
import { describe, expect, test } from 'bun:test';
import { world } from '../testing.ts';
import type { Principal } from '../auth/principal.ts';
import { createAgent } from '../auth/agents.ts';
import { replaceScopes, setWorkspaceScope } from '../scopes/repo.ts';
import { find } from '../text/find.ts';
import { analyticsThing } from '../analytics/text.ts';
import { runDetectors } from '../insights/run.ts';
import { dayOf } from '../day.ts';
import { pruneSearches } from './rules.ts';
import { keepSearch } from './keep.ts';

const DOC = 'title: Refunds\nnodes:\n  - name: Refund desk\n    type: users\n    tags: [all]\nviews:\n  - id: v\n    title: Refunds\n    question: Who refunds?\n    include: { tags: [all] }\n';

/** Ada's space with a document, shared with bob; carol opens neither; boss reads the estate. */
const shop = world(async (t) => {
  const ada = await t.bearer('ada', { admin: false });
  const bob = await t.bearer('bob', { admin: false });
  const carol = await t.bearer('carol', { admin: false });
  const boss = await t.bearer('boss', { admin: true });
  const org = ada.principal.orgId;
  expect((await t.json('/api/v1/workspaces', { method: 'POST', headers: boss.headers, body: JSON.stringify({ slug: 'shop', name: 'Shop' }) })).status).toBe(201);
  const id = (await t.ctx.db.query<{ id: string }>("select id from workspaces where slug = 'shop'"))[0]!.id;
  await t.ctx.db.query("update workspaces set level = 'internal', owner_user_id = $2 where id = $1", [id, ada.principal.userId]);
  await t.ctx.db.query("insert into grants (id, org_id, workspace_id, subject_kind, subject_id, role) values ('g1', $1, $2, 'user', $3, 'author'), ('g2', $1, $2, 'user', $4, 'author')", [org, id, ada.principal.userId, bob.principal.userId]);
  expect((await t.json('/api/v1/workspaces/shop/documents', { method: 'POST', headers: ada.headers, body: JSON.stringify({ yaml: DOC }) })).status).toBe(201);
  expect((await t.json('/api/v1/workspaces/shop/documents', { method: 'POST', headers: ada.headers, body: JSON.stringify({ yaml: 'title: Shop insights\nkind: { prefix: INS, name: Shop insights, base: insight }\nviews: []\n' }) })).status).toBe(201);
  await replaceScopes(t.ctx.db, org, 'hub', [{ id: 'payments', name: 'Payments', kind: 'team', steward: 'ada@example.com', facets: [], profile: {}, topics: {} }]);
  await setWorkspaceScope(t.ctx.db, org, id, 'payments');
  const a = await createAgent(t.ctx.db, { orgId: org, userId: ada.principal.userId, name: 'ada-agent', client: 'claude-code', host: 'laptop-1' });
  const agent: Principal = { ...ada.principal, agent: { id: a.id, label: 'ada-agent on laptop-1' }, surface: 'mcp', run: 'run-ada-1' };
  return { ada, bob, carol, boss, agent, id, org };
});

describe('searches', () => {
  test('every door keeps its words, its place, and its day, and never who asked; words fold and a pattern stands as written', async () => {
    const t = await shop();
    const { ada, agent } = t.made;
    await find(t.ctx, agent, { query: 'Gift Card', in: 'shop/refunds' });
    await find(t.ctx, agent, { query: 'card gift', in: 'shop/refunds' });
    await find(t.ctx, agent, { query: 'Card|gift.*x', in: 'shop', regex: true });
    await find(t.ctx, { ...agent, bridge: true }, { query: 'refund', in: 'shop' });
    await find(t.ctx, { ...agent, conversation: 'c1' }, { query: 'loyalty points' });
    await t.json('/api/v1/search?q=returns%20rota', { headers: ada.headers });
    expect((await t.json('/api/v1/searches', { method: 'POST', headers: ada.headers, body: JSON.stringify({ words: 'opening hours', found: false }) })).status).toBe(200);
    // An admin's look at the hub as someone else is no search of theirs.
    await keepSearch(t.ctx, { ...ada.principal, viewAs: { userId: t.made.boss.principal.userId } as unknown as NonNullable<Principal['viewAs']> }, { door: 'web', query: 'seen as', found: false, at: { kind: 'root' } });
    const rows = await t.ctx.db.query<Record<string, unknown>>('select * from search_counts order by id');
    const day = dayOf();
    expect(rows.map((r) => [r['door'], r['who'], r['words'], r['pattern'], r['searches'], r['misses'], !!r['workspace_id'], !!r['document_id']])).toEqual([
      ['tools', 'agent', 'card gift', false, 2, 2, false, true],
      ['tools', 'agent', 'Card|gift.*x', true, 1, 1, true, false],
      ['cli', 'agent', 'refund', false, 1, 0, true, false],
      ['sprout', 'agent', 'loyalty points', false, 1, 1, false, false],
      ['api', 'person', 'returns rota', false, 1, 1, false, false],
      ['web', 'person', 'hours opening', false, 1, 1, false, false],
    ]);
    expect((await t.ctx.db.query<{ d: string }>("select distinct to_char(day, 'YYYY-MM-DD') as d from search_counts")).map((r) => r.d)).toEqual([day]);
    // Nothing a row holds says who: no id of the person, their agent, or the run.
    const kept = JSON.stringify(rows);
    for (const who of [ada.principal.userId, 'ada', agent.agent!.id, 'run-ada-1', 'c1', '@example.com']) expect(kept).not.toContain(who);
  });

  test("words open only to who may open their place: a space's to its readers, the hub's at the estate zoom, a person's own to them alone", async () => {
    const t = await shop();
    const { ada, bob, carol, boss } = t.made;
    await find(t.ctx, ada.principal, { query: 'gift card', in: 'shop/refunds' });
    await find(t.ctx, ada.principal, { query: 'whole hub words' });
    await find(t.ctx, ada.principal, { query: 'my own secret', in: 'ada' });
    const read = (p: Principal, at: string): Promise<string> => analyticsThing(t.ctx, p, at, undefined);
    const inShop = await read(bob.principal, 'shop');
    expect(inShop).toContain('## Misses, searches that found nothing (1)\n\n- "gift card": 1 time on 1 day');
    expect(inShop).not.toContain('whole hub');
    expect(await read(carol.principal, 'payments')).not.toContain('gift card');
    await expect(read(carol.principal, 'shop')).rejects.toThrow('neither a scope nor a space');
    const estate = await read(boss.principal, 'estate');
    expect(estate).toContain('gift card');
    expect(estate).toContain('whole hub words');
    expect(estate).not.toContain('my own secret');
    expect(await read(ada.principal, 'ada')).toContain('my own secret');
    expect(await read(ada.principal, '~')).not.toContain('whole hub');
    // Another reader the person let in still never reads them, nor does an admin.
    await t.ctx.db.query("insert into grants (id, org_id, workspace_id, subject_kind, subject_id, role) select 'g3', org_id, id, 'user', $1, 'author' from workspaces where slug = 'ada'", [bob.principal.userId]);
    expect(await read(bob.principal, 'ada')).not.toContain('my own secret');
    expect(await read(boss.principal, 'ada')).not.toContain('my own secret');
    // A document that moves takes its words with it.
    await t.ctx.db.query("update documents set workspace_id = (select id from workspaces where slug = 'ada') where slug = 'refunds'");
    expect(await read(bob.principal, 'shop')).not.toContain('gift card');
    // The table and the Health room hold no person's own words either.
    const table = await t.json('/api/v1/analytics/tables/vantage_searches_weekly', { headers: boss.headers });
    const words = (table.body['rows'] as unknown[][]).map((r) => r[1]);
    expect(words).toEqual(['whole hub words']);
    expect((await t.json('/api/v1/analytics/tables/vantage_searches_weekly', { headers: bob.headers })).body['rows']).toEqual([]);
    const room = await (await t.app.request('/admin/health', { headers: { ...boss.headers, accept: 'text/html' } })).text();
    expect(room).toContain('whole hub words');
    expect(room).not.toContain('my own secret');
  });

  test("words that keep missing raise one insight at the space's line, and it ends once they find something", async () => {
    const t = await shop();
    const { ada, org } = t.made;
    expect((await t.json('/api/v1/workspaces/shop', { method: 'PATCH', headers: ada.headers, body: JSON.stringify({ settings: { searchMisses: 2 } }) })).status).toBe(200);
    const open = async (): Promise<string[]> => {
      await runDetectors(t.ctx, org, 'net');
      return (await t.ctx.db.query<{ s: string }>("select labels ->> 'subject' as s from items where labels ->> 'detector' = 'search-misses' and class = 'not-started'")).map((r) => r.s);
    };
    const search = () => find(t.ctx, ada.principal, { query: 'gift card', in: 'shop' });
    await search();
    expect(await open()).toEqual([]);
    await search();
    expect(await open()).toEqual(['shop:searches']);
    // The insight's own card holds the words, and is no answer to them.
    expect(await search()).toContain('keeps finding nothing');
    expect(await open()).toEqual(['shop:searches']);
    // The words found: the misses before no longer count.
    expect((await t.json('/api/v1/workspaces/shop/documents', { method: 'POST', headers: ada.headers, body: JSON.stringify({ yaml: DOC.replaceAll('Refunds', 'Gift cards').replace('Refund desk', 'Gift card desk') }) })).status).toBe(201);
    await search();
    expect(await open()).toEqual([]);
  });

  test("a search falls away under its space's rule, and under the hub's where the space sets none", async () => {
    const t = await shop();
    const { ada, id, org } = t.made;
    await find(t.ctx, ada.principal, { query: 'gift card', in: 'shop' });
    await find(t.ctx, ada.principal, { query: 'whole hub words' });
    await t.ctx.db.query('update search_counts set day = day - 7');
    expect(await pruneSearches(t.ctx.db, org, 8)).toBe(0);
    await t.ctx.db.query(`update workspaces set settings = settings || '{"searchDays": 7}' where id = $1`, [id]);
    expect(await pruneSearches(t.ctx.db, org, 8)).toBe(1);
    expect((await t.ctx.db.query<{ words: string }>('select words from search_counts')).map((r) => r.words)).toEqual(['hub whole words']);
    expect(await pruneSearches(t.ctx.db, org, 7)).toBe(1);
  });
});
