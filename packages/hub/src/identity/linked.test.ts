import { describe, expect, test } from 'bun:test';
import { testApp } from '../testing.ts';
import { agent } from '../mcp/testing.ts';

const PLAN = 'title: Shop roadmap\nkind: { prefix: PLAN, name: Shop roadmap, base: roadmap-item }\nviews: []\n';
const RECORD = (title: string, body: string) =>
  `---\ntitle: ${title}\nstatus: accepted\ncategory: 2\ndecided: 2026-11-01\ndeciders: [person@example.com]\nsaid: [decide it as written]\n---\n\n## Context\n\n${body}\n\n## Decision\n\nOne API writes orders.\n\n## Consequences\n\n### Benefits\n\nOne writer.\n\n### Costs\n\nOne hop.\n\n## Alternatives considered\n\n### Shared database\n\nTwo writers drift.\n`;
const MAP = 'title: Shop map\nnodes:\n  - name: Orders API\n    type: api\n  - name: Shoppers\n    type: users\nrelations:\n  - { from: shoppers, to: orders-api, label: buys, tags: [context] }\nviews:\n  - id: context\n    title: Context\n    include: { tags: [context] }\n';
const GUIDE = 'title: Guide\nnodes:\n  - name: Inbox\n    type: users\nviews:\n  - id: guide\n    kind: doc\n    title: Guide\n    file: pages/guide.md\n';

type Linked = { sources: { address: string; kind: string; places: string[] }[]; hidden: number };

describe('one link index for every link between things (VAN-3045)', () => {
  test('a record, a box, and a page each show what links to them: pages, records, and items', async () => {
    const t = await testApp();
    const me = await t.bearer('author');
    const a = await agent(t, me.headers);
    const home = ((await t.json('/api/v1/workspaces', { headers: me.headers })).body['workspaces'] as { slug: string }[])[0]!.slug;
    await a.call('vantage_registries', { action: 'create', workspace: home, prefix: 'SHOP', name: 'Shop' });
    await a.call('vantage_write', { writes: [{ address: 'SHOP', text: RECORD('Orders go through one API', 'Two writers drift.') }] });
    await a.call('vantage_write', { writes: [{ address: 'SHOP', text: RECORD('Prices come from the API', 'It follows SHOP-2001.') }] });
    await a.call('vantage_write', { writes: [{ address: `${home}/shop-map`, text: MAP }] });
    await a.call('vantage_write', { writes: [{ address: `${home}/guide`, text: GUIDE }, { address: `${home}/guide/pages/guide.md`, text: '## Orders {#orders}\n\nThe [[shop-map>orders-api]] writes orders, as [[decision:SHOP-2001]] says.\n' }] });
    await a.call('vantage_write', { writes: [{ address: `${home}/shop-roadmap`, text: PLAN }] });
    await a.call('vantage_write', { writes: [{ address: 'PLAN', text: '---\ntitle: Cache prices\n---\n\nFast prices.\n' }] });
    await a.call('vantage_item', { actions: [{ item: 'AUTH-1', link: { rel: 'decision', target: 'SHOP-2001' } }, { item: 'AUTH-1', link: { rel: 'box', target: `${home}/shop-map#orders-api` } }] });

    const linked = async (address: string): Promise<Linked> => ((await t.json(`/api/v1/things?address=${encodeURIComponent(address)}`, { headers: me.headers })).body['linkedFrom'] as Linked);
    const record = await linked('SHOP-2001');
    expect(record.sources.map((s) => s.address).sort()).toEqual(['AUTH-1', 'SHOP-2002', `${home}/guide`]);
    expect(record.sources.find((s) => s.address === `${home}/guide`)?.places).toEqual(['page guide cites']);
    const box = await linked(`${home}/shop-map#orders-api`);
    expect(box.sources.map((s) => s.address).sort()).toEqual(['AUTH-1', `${home}/guide`]);
    const map = await linked(`${home}/shop-map`);
    expect(map.sources.map((s) => s.address)).toContain(`${home}/guide`);
    // The outline of a thing ends with its permanent address and what links to it.
    const outline = await a.call('vantage_outline', { address: 'SHOP-2001' });
    expect(outline).toMatch(/id: x\/\S+/);
    expect(outline).toContain('linked from: 3 things');

    // A reader who cannot open a source sees a count, never its name.
    await a.call('vantage_workspaces', { action: 'create', name: 'Desk' });
    await a.call('vantage_move', { address: `${home}/shop-roadmap`, to: 'desk' });
    const other = await t.bearer('other');
    await t.json(`/api/v1/workspaces/${home}/grants`, { method: 'POST', headers: me.headers, body: JSON.stringify({ role: 'viewer', subjectKind: 'user', subjectId: other.principal.userId }) });
    const seen = (await t.json('/api/v1/things?address=SHOP-2001', { headers: other.headers })).body['linkedFrom'] as Linked;
    expect(seen.sources.map((x) => x.address).sort()).toEqual(['SHOP-2002', `${home}/guide`]);
    expect(seen.hidden).toBe(1);
    await t.ctx.db.close();
  });
});
