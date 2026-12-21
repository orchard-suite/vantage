import { describe, expect, test } from 'bun:test';
import { world } from '../testing.ts';
import { person } from '../mcp/testing.ts';
import { grantAct } from '../grants/write.ts';
import { grantByNumber } from '../grants/store.ts';

const RECORD = (title: string, body: string) =>
  `---\ntitle: ${title}\nstatus: accepted\ncategory: 2\ndecided: 2026-11-01\ndeciders: [ada@example.com]\nsaid: [decide it as written]\n---\n\n## Context\n\n${body}\n\n## Decision\n\nOne API writes orders.\n\n## Consequences\n\n### Benefits\n\nOne writer.\n\n### Costs\n\nOne hop.\n\n## Alternatives considered\n\n### Shared database\n\nTwo writers drift.\n`;
const MAP = 'title: Shop map\nnodes:\n  - name: Orders API\n    type: api\n    decisions: [SHOP-2001]\n  - name: Shoppers\n    type: users\nrelations:\n  - { from: shoppers, to: orders-api, label: buys, tags: [context] }\nviews:\n  - id: context\n    title: Context\n    include: { tags: [context] }\n';
const GUIDE = 'title: Guide\nnodes:\n  - name: Inbox\n    type: users\nviews:\n  - id: guide\n    kind: doc\n    title: Guide\n    file: pages/guide.md\n';
const PAGE = '## Orders {#orders}\n\nThe [[shop-map>orders-api]] writes orders, as [[decision:SHOP-2001]] and [[decision:SHOP-2002]] say.\n';

/** Ada's own space with two records, a map that cites the first, and a guide page that links both and the map. */
const shop = world(async (t) => {
  const me = await t.bearer('ada');
  const a = await person(t, me.headers);
  const home = ((await t.json('/api/v1/workspaces', { headers: me.headers })).body['workspaces'] as { slug: string }[])[0]!.slug;
  await a.call('vantage_registries', { action: 'create', workspace: home, prefix: 'SHOP', name: 'Shop' });
  await a.call('vantage_write', { writes: [{ address: 'SHOP', text: RECORD('Orders go through one API', 'Two writers drift.') }] });
  await a.call('vantage_write', { writes: [{ address: 'SHOP', text: RECORD('Prices come from the API', 'It follows SHOP-2001.') }] });
  await a.call('vantage_write', { writes: [{ address: `${home}/shop-map`, text: MAP }] });
  await a.call('vantage_write', { writes: [{ address: `${home}/guide`, text: GUIDE }, { address: `${home}/guide/pages/guide.md`, text: PAGE }] });
  return { headers: me.headers, home };
});

type Report = { id: string | null; dryRun: boolean; moves: { from: string; to: string }[]; rewritten: { source: string }[]; cannot: { source: string; reason: string }[]; inverse: { steps: unknown[] } };

describe('a library reorganizes in one act (VAN-3045)', () => {
  test('a plan of many things dry-runs, applies with every link rewritten and one audit entry, and undoes by its inverse', async () => {
    const t = await shop();
    const { home } = t.made;
    const me = { headers: t.made.headers };
    const a = await person(t, me.headers);
    const read = async (address: string): Promise<string> => (await t.json(`/api/v1/text/read?address=${encodeURIComponent(address)}`, { headers: me.headers })).body['text'] as string;
    const steps = [{ thing: 'SHOP-2001', category: 3 }, { thing: 'SHOP-2002', category: 3 }, { thing: `${home}/shop-map`, slug: 'atlas' }];

    // An agent drafts and dry-runs; only a person applies.
    const drafted = await a.call('vantage_move', { plan: steps.map(({ thing, ...rest }) => ({ thing, ...rest })), dryRun: true });
    expect(drafted).toContain('SHOP-2001 -> SHOP-3001');
    const refused = (await a.attempt('vantage_move', { plan: steps })).text;
    expect(refused).toContain('a person applies it');
    expect(refused).toContain('act: reorganize');
    expect(await read('SHOP-2001')).toContain('Orders go through one API');

    const dry = (await t.json('/api/v1/reorganizations', { method: 'POST', headers: me.headers, body: JSON.stringify({ steps, dryRun: true }) })).body as Report;
    expect(dry.id).toBeNull();
    expect(dry.moves.map((m) => `${m.from} -> ${m.to}`)).toEqual(['SHOP-2001 -> SHOP-3001', 'SHOP-2002 -> SHOP-3002', `${home}/shop-map -> ${home}/atlas`]);
    expect(dry.rewritten.map((r) => r.source).sort()).toEqual([`${home}/guide`, `${home}/shop-map`]);

    const done = await t.json('/api/v1/reorganizations', { method: 'POST', headers: me.headers, body: JSON.stringify({ steps, message: 'Category 3 holds the API records' }) });
    expect(done.status).toBe(200);
    const r = done.body as Report;
    expect(r.id).toBeString();
    expect(r.cannot).toEqual([]);
    // Every link is rewritten, once per source: the page cites the new numbers and names the renamed map.
    const page = await read(`${home}/guide/pages/guide.md`);
    expect(page).toContain('[[atlas>orders-api]]');
    expect(page).toContain('[[decision:SHOP-3001]] and [[decision:SHOP-3002]]');
    expect(await read(`${home}/atlas`)).toContain('decisions: [SHOP-3001]');
    expect(await read('SHOP-3002')).toContain('It follows SHOP-3001.');
    const guideVersions = await t.ctx.db.query<{ n: number }>("select count(*)::int as n from versions v join documents d on d.id = v.document_id where d.slug = 'guide'");
    expect(guideVersions[0]!.n).toBe(2);
    // Old addresses keep resolving.
    expect((await t.json('/api/v1/things?address=SHOP-2001', { headers: me.headers })).body['address']).toBe('SHOP-3001');
    expect((await t.json(`/api/v1/things?address=${home}/shop-map`, { headers: me.headers })).body['address']).toBe(`${home}/atlas`);
    // One audit entry names the act.
    const acts = await t.ctx.db.query<{ what: string }>("select what from audit where what in ('reorganize', 'document.move', 'decision.move.citations')");
    expect(acts.map((x) => x.what)).toEqual(['reorganize']);

    // The act undoes by its inverse.
    const undone = await t.json(`/api/v1/reorganizations/${r.id}/undo`, { method: 'POST', headers: me.headers, body: '{}' });
    expect(undone.status).toBe(200);
    expect((undone.body as Report).moves.map((m) => `${m.from} -> ${m.to}`)).toEqual([`${home}/atlas -> ${home}/shop-map`, 'SHOP-3002 -> SHOP-2002', 'SHOP-3001 -> SHOP-2001']);
    expect(await read(`${home}/guide/pages/guide.md`)).toBe(PAGE);
    expect(await read('SHOP-2002')).toContain('It follows SHOP-2001.');
    expect((await t.json(`/api/v1/reorganizations/${r.id}/undo`, { method: 'POST', headers: me.headers, body: '{}' })).status).toBe(409);

    // Once the person grants their agents the act, by their own hand, the agent applies it, and the grant writes it down (VAN-2041).
    const ada = await t.bearer('ada');
    const { grant } = await grantAct(t.ctx, { ...ada.principal, via: 'session', surface: 'browser' }, { act: 'reorganize' });
    expect(await a.call('vantage_move', { plan: steps, message: 'Category 3 holds the API records' })).toContain('SHOP-2001 -> SHOP-3003');
    expect(await read('SHOP-3003')).toContain('Orders go through one API');
    expect((await grantByNumber(t.ctx.db, ada.principal.orgId, grant.number))!.uses).toBe(1);
  });

  test('a plan that would reuse a number or a taken slug, or name a thing twice, saves nothing', async () => {
    const t = await shop();
    const { home } = t.made;
    const me = { headers: t.made.headers };
    const plan = (steps: unknown[]) => t.json('/api/v1/reorganizations', { method: 'POST', headers: me.headers, body: JSON.stringify({ steps }) });
    expect((await plan([{ thing: 'SHOP-2001', number: 3001 }, { thing: 'SHOP-2002', number: 3001 }])).status).toBe(400);
    expect((await plan([{ thing: `${home}/shop-map`, slug: 'guide' }])).status).toBe(409);
    expect((await plan([{ thing: 'SHOP-2001', category: 3 }, { thing: 'SHOP-2001', category: 4 }])).status).toBe(400);
    expect((await t.ctx.db.query('select 1 from reorganizations')).length).toBe(0);
    expect((await t.json('/api/v1/things?address=SHOP-2001', { headers: me.headers })).body['moved']).toBe(false);
  });
});
