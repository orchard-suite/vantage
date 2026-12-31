import { describe, expect, test } from 'bun:test';
import { bare } from '../testing.ts';
import { agent } from '../mcp/testing.ts';
import { createWorker } from '../worker/loop.ts';

const PLAN = 'title: Shop roadmap\nkind: { prefix: PLAN, name: Shop roadmap, base: roadmap-item }\nviews: []\n';
const RECORD = (title: string, body: string) =>
  `---\ntitle: ${title}\nstatus: accepted\ncategory: 2\ndecided: 2026-11-01\ndeciders: [ada@example.com]\nsaid: [decide it as written]\n---\n\n## Context\n\n${body}\n\n## Decision\n\nOne API writes orders.\n\n## Consequences\n\n### Benefits\n\nOne writer.\n\n### Costs\n\nOne hop.\n\n## Alternatives considered\n\n### Shared database\n\nTwo writers drift.\n`;
const MAP = 'title: Shop map\nnodes:\n  - name: Orders API\n    type: api\n  - name: Shoppers\n    type: users\nrelations:\n  - { from: shoppers, to: orders-api, label: buys, tags: [context] }\nviews:\n  - id: context\n    title: Context\n    include: { tags: [context] }\n';
const GUIDE = 'title: Guide\nnodes:\n  - name: Inbox\n    type: users\nviews:\n  - id: guide\n    kind: doc\n    title: Guide\n    file: pages/guide.md\n';

type Linked = { sources: { address: string; kind: string; places: string[] }[]; hidden: number };

describe('one link index for every link between things (VAN-3045)', () => {
  test('a record, a box, and a page each show what links to them: pages, records, and items', async () => {
    const t = await bare();
    const me = await t.bearer('ada');
    const a = await agent(t, me.headers);
    const home = ((await t.json('/api/v1/workspaces', { headers: me.headers })).body['workspaces'] as { slug: string }[])[0]!.slug;
    await a.call('vantage_registries', { action: 'create', workspace: home, prefix: 'SHOP', name: 'Shop' });
    await a.call('vantage_write', { writes: [{ address: 'SHOP', text: RECORD('Orders go through one API', 'Two writers drift.') }] });
    await a.call('vantage_write', { writes: [{ address: 'SHOP', text: RECORD('Prices come from the API', 'It follows SHOP-2001.') }] });
    await a.call('vantage_write', { writes: [{ address: `${home}/shop-map`, text: MAP }] });
    await a.call('vantage_write', { writes: [{ address: `${home}/guide`, text: GUIDE }, { address: `${home}/guide/pages/guide.md`, text: '## Orders {#orders}\n\nThe [[shop-map>orders-api]] writes orders, as [[decision:SHOP-2001]] says.\n' }] });
    await a.call('vantage_write', { writes: [{ address: `${home}/shop-roadmap`, text: PLAN }] });
    await a.call('vantage_write', { writes: [{ address: 'PLAN', text: '---\ntitle: Cache prices\n---\n\nFast prices.\n' }] });
    await a.call('vantage_item', { actions: [{ item: 'ADA-1', link: { rel: 'decision', target: 'SHOP-2001' } }, { item: 'ADA-1', link: { rel: 'box', target: `${home}/shop-map#orders-api` } }] });

    const linked = async (address: string): Promise<Linked> => ((await t.json(`/api/v1/things?address=${encodeURIComponent(address)}`, { headers: me.headers })).body['linkedFrom'] as Linked);
    const record = await linked('SHOP-2001');
    expect(record.sources.map((s) => s.address).sort()).toEqual(['ADA-1', 'SHOP-2002', `${home}/guide`]);
    expect(record.sources.find((s) => s.address === `${home}/guide`)?.places).toEqual(['page guide cites']);
    const box = await linked(`${home}/shop-map#orders-api`);
    expect(box.sources.map((s) => s.address).sort()).toEqual(['ADA-1', `${home}/guide`]);
    const map = await linked(`${home}/shop-map`);
    expect(map.sources.map((s) => s.address)).toContain(`${home}/guide`);

    // A reader who cannot open a source sees a count, never its name.
    await a.call('vantage_workspaces', { action: 'create', name: 'Desk' });
    await a.call('vantage_move', { address: `${home}/shop-roadmap`, to: 'desk' });
    const other = await t.bearer('grace');
    await t.json(`/api/v1/workspaces/${home}/grants`, { method: 'POST', headers: me.headers, body: JSON.stringify({ role: 'viewer', subjectKind: 'user', subjectId: other.principal.userId }) });
    const seen = (await t.json('/api/v1/things?address=SHOP-2001', { headers: other.headers })).body['linkedFrom'] as Linked;
    expect(seen.sources.map((x) => x.address).sort()).toEqual(['SHOP-2002', `${home}/guide`]);
    expect(seen.hidden).toBe(1);
  });

  test('a page, an item, a person, and a term each list what names them, for what the reader may open, and the list follows links made and taken away elsewhere (VANW-267)', async () => {
    const t = await bare();
    const me = await t.bearer('ada');
    const a = await agent(t, me.headers);
    const home = ((await t.json('/api/v1/workspaces', { headers: me.headers })).body['workspaces'] as { slug: string }[])[0]!.slug;
    const other = await t.bearer('grace');
    await t.json(`/api/v1/workspaces/${home}/grants`, { method: 'POST', headers: me.headers, body: JSON.stringify({ role: 'viewer', subjectKind: 'user', subjectId: other.principal.userId }) });
    const page = (doc: string, title: string, text: string, glossary = '') => [{ address: `${home}/${doc}`, text: `title: ${title}\nviews:\n  - id: ${doc}\n    kind: doc\n    title: ${title}${glossary}\n    file: pages/${doc}.md\n` }, { address: `${home}/${doc}/pages/${doc}.md`, text }];
    const pass = async (): Promise<void> => {
      await t.ctx.db.query('update jobs set run_at = now()');
      await createWorker(t.ctx).drain();
    };
    // The runbook names an item nobody filed yet and a term nobody defined yet.
    await a.call('vantage_write', { writes: page('guide', 'Guide', '## Orders\n\nHow orders move.\n') });
    await a.call('vantage_write', { writes: page('runbook', 'Runbook', `## Night\n\nRead [the guide](${t.ctx.config.PUBLIC_URL}/w/${home}/guide#guide) first, as Ada Shipwright says. ADA-1 fixes the lights, and CP is the price. Code \`CP\` is not it.\n`) });
    await a.call('vantage_write', { writes: [{ address: '~/journal/2026-11-30', text: '# Monday\n\n## The lights\n\nADA-1 is why the quay was dark. CP rose.\n' }] });
    await a.call('vantage_write', { writes: page('words', 'Words', '## Cost Plus\n\nThe cost and a markup.\n\nOther names: CP\n', '\n    glossary: true') });
    await a.call('vantage_write', { writes: [{ address: `${home}/shop-roadmap`, text: PLAN }] });
    await a.call('vantage_write', { writes: [{ address: 'PLAN', text: '---\ntitle: Fix the lights\n---\n\nLight the quay.\n' }] });
    // The person takes the name after the runbook said it.
    await t.ctx.db.query("update users set display_name = 'Ada Shipwright' where id = $1", [me.principal.userId]);
    await pass();

    type List = { in: { kind: string; title: string; part?: string; url: string }[]; more: number };
    type Answer = { from: List; words: Record<string, { url: string; title: string }>; terms: Record<string, List> };
    const doc = async (slug: string) => (await t.ctx.db.query<{ id: string }>('select id from documents where slug = $1', [slug]))[0]!.id;
    const linked = async (slug: string, headers = me.headers) => (await t.json(`/api/v1/documents/${await doc(slug)}/linked?view=${slug}&opens=1`, { headers })).body as unknown as Answer;
    const titles = (l: List | undefined) => l?.in.map((x) => x.title);
    expect(titles((await linked('guide')).from)).toEqual(['Runbook']);
    // The runbook's word opens its definition, and the term lists the page and the passage that use it.
    expect((await linked('runbook')).words['CP']).toMatchObject({ url: expect.stringContaining('#words/cost-plus'), title: expect.stringContaining('Cost Plus') });
    expect(titles((await linked('words')).terms['cost-plus'])).toEqual(['Runbook', 'The lights']);
    // Someone who may read the space's pages reads the same list; the journal is its person's until they share it.
    const read = async (address: string, headers: Record<string, string>) => (await agent(t, headers)).call('vantage_read', { addresses: [address] });
    expect(await read(`glossary/${home}#CP`, me.headers)).toContain('[The lights]');
    // An item and a person say what names them, on their pages and to an agent.
    expect(await a.call('vantage_outline', { address: 'ADA-1' })).toMatch(/linked from: 2 things\n.*2026-11-30.*passage The lights names\n.*runbook \(Runbook\): page runbook names/);
    expect(await read('people/@me', me.headers)).toContain('[Runbook]');
    // A stranger to the space learns nothing of what is in it.
    const far = await t.bearer('linus');
    expect((await t.json(`/api/v1/documents/${await doc('guide')}/linked?view=guide`, { headers: far.headers })).status).toBe(403);
    expect(await read(`people/${me.principal.userId}`, far.headers)).not.toContain('Runbook');

    // The link goes, and the guide's list with it, with no edit to the guide.
    await a.call('vantage_patch', { edits: [{ address: `${home}/runbook/pages/runbook.md`, old: `[the guide](${t.ctx.config.PUBLIC_URL}/w/${home}/guide#guide)`, new: 'the guide' }] });
    const said = () => t.ctx.db.query<{ since: Date }>("select since from links where rel = 'names' and target_ref = 'ADA-1' and source_kind = 'document'");
    const first = await said();
    expect(titles((await linked('guide')).from)).toEqual([]);
    // A page that shows the guide, or the item, links to it. What a page named before is as old as it was, so it still goes out of date.
    await a.call('vantage_write', { writes: page('board', 'Board', `![](embed:${home}/guide#guide)\n\n![](embed:ADA-1)\n`) });
    expect(titles((await linked('guide')).from)).toEqual(['Board']);
    expect(await a.call('vantage_outline', { address: 'ADA-1' })).toContain('board (Board): page board embeds');
    await a.call('vantage_patch', { edits: [{ address: `${home}/runbook/pages/runbook.md`, old: '## Night', new: '## Late' }] });
    expect(await said()).toEqual(first);
  });
});
