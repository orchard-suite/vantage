/** Pages that show live work and know when they are out of date (VAN-3047): embeds drawn for each reader, who keeps a page, each reason it is stale, the item and the one act that answer it, and what search and a reading list say. */
import { describe, expect, test } from 'bun:test';
import { SAMPLE_YAML, world } from '../testing.ts';
import { agent } from '../mcp/testing.ts';
import { RECORD } from '../decisions/test-kit.ts';
import { runDetectors } from '../insights/run.ts';
import { stalePage } from '../insights/detectors/stale-page.ts';
import { darkSpot } from '../insights/detectors/dark-spot.ts';
import { readFirst } from '../estate/keep.ts';
import { createAgent } from '../auth/agents.ts';
import { readEmbed } from '../embeds/read.ts';
import { findItem } from '../tracking/access.ts';
import { queue } from '../tracking/queue.ts';
import { link, move, put } from '../tracking/write.ts';
import { runAction } from '../mcp/item-tools.ts';
import { createWorker } from '../worker/loop.ts';
import type { EmbedAnswer } from '../embeds/read.ts';
import type { PageAnswer } from '../api/pages.ts';
import type { SearchRow } from '../web/search-model.ts';
import { searchRows } from '../web/search-page.ts';

const KINDS = ['title: Shop work\nkind: { prefix: SW, name: Shop work, base: work-item }\nviews: []\n', 'title: Shop proposals\nkind: { prefix: PROP, name: Shop proposals, base: proposal }\nviews: []\n'];
const DOC = (id: string): string => `  - { id: ${id}, kind: doc, title: Guide, file: pages/${id}.md }\n`;
const MAP = `${SAMPLE_YAML.replace('    description: Takes orders\n', '    description: Takes orders\n    decisions: [SHOP-2001]\n')}${DOC('guide')}docs: { kind: system, repository: github.com/acme/shop, audience: engineers on call }
evidence:
  - { to: shop-api, files: [src/api/], commit: aaa1111 }
`;
const HANDBOOK = `title: Handbook\nviews:\n${DOC('book')}`;
const history = (...commits: readonly { sha: string; at?: string; title: string; files: { path: string }[] }[]) => ({ repository: 'github.com/acme/shop', branch: 'main', head: commits.at(-1)!.sha, commits });
const START = { sha: 'aaa1111', title: 'start', files: [{ path: 'src/api/index.ts' }] };
const RETRY = { sha: 'ccc3333', at: new Date(Date.now() + 60_000).toISOString(), title: 'fix(api): retry the charge', files: [{ path: 'src/api/charge.ts' }] };

const shop = world(async (t) => {
  const ada = await t.bearer('ada', { admin: true });
  const bob = await t.bearer('bob');
  expect((await t.json('/api/v1/workspaces', { method: 'POST', headers: ada.headers, body: JSON.stringify({ name: 'Shop', slug: 'shop' }) })).status).toBe(201);
  const wsId = (await t.ctx.db.query<{ id: string }>("select id from workspaces where slug = 'shop'"))[0]!.id;
  await t.ctx.db.query("insert into grants (id, org_id, workspace_id, subject_kind, subject_id, role) values ('g1', $1, $2, 'user', $3, 'author')", [ada.principal.orgId, wsId, bob.principal.userId]);
  await t.json('/api/v1/workspaces/shop/registries', { method: 'POST', headers: ada.headers, body: JSON.stringify({ prefix: 'SHOP', name: 'Shop decisions' }) });
  expect((await t.json('/api/v1/registries/SHOP/decisions', { method: 'POST', headers: ada.headers, body: JSON.stringify({ ...RECORD, status: 'accepted' }) })).status).toBe(201);
  for (const yaml of KINDS) expect((await t.json('/api/v1/workspaces/shop/documents', { method: 'POST', headers: ada.headers, body: JSON.stringify({ yaml }) })).status).toBe(201);
  const item = (await put(t.ctx, ada.principal, { kind: 'SW', title: 'Cache the prices', owner: 'me' }, 'w1')).key;
  // The token an agent calls with is its own: the first call binds it to that agent.
  const bot = await t.bearer('ada', { admin: true });
  const a = await agent(t, bot.headers);
  const saved = await a.call('vantage_write', {
    writes: [
      { address: 'shop/map', text: MAP },
      { address: 'shop/map/pages/guide.md', text: '## Buy {#buy}\n\nThe [[shop-api]] takes the order.\n' },
    ],
  });
  expect(saved).toContain('saved shop/map');
  const book = await a.call('vantage_write', {
    writes: [
      { address: 'shop/handbook', text: HANDBOOK },
      { address: 'shop/handbook/pages/book.md', text: `# How we work\n\nPrices wait for ${item}. Orders follow SHOP-2001.\n\n![The shop](embed:shop/map#context)\n\n![](embed:${item})\n\n![](embed:SHOP-2001)\n\n![](embed:shop/map#guide/buy)\n\n![Open work](<embed:?base: work-item state: open>)\n` },
    ],
  });
  expect(book).toContain('saved shop/handbook');
  return { ada, bob, bot: bot.headers, wsId, item };
});

async function seeded() {
  const t = await shop();
  const { ada, bob, bot, item, wsId } = t.made;
  const a = await agent(t, bot);
  const page = async (document: string, headers = ada.headers): Promise<PageAnswer> => (await t.json(`/api/v1/pages/keeping?document=${document}`, { headers })).body as unknown as PageAnswer;
  const embeds = async (addresses: readonly string[], headers = ada.headers): Promise<EmbedAnswer[]> => {
    const id = (await t.ctx.db.query<{ id: string }>("select id from documents where slug = 'handbook'"))[0]!.id;
    return (await t.json(`/api/v1/documents/${id}/embeds`, { method: 'POST', headers, body: JSON.stringify({ addresses }) })).body['embeds'] as EmbedAnswer[];
  };
  const look = () => runDetectors(t.ctx, ada.principal.orgId, 'event', [stalePage]);
  const send = (method: string, path: string, body: unknown, headers = ada.headers) => t.json(`/api/v1${path}`, { method, headers, body: JSON.stringify(body) });
  return { t, ada, bob, item, wsId, a, page, embeds, look, send };
}

describe('pages', () => {
  test('a page embeds a view, an item, a record, a section, and a set of items, each drawn for its reader; one they may not open says only that, and a rename breaks none', async () => {
    const { t, item, a, embeds, send } = await seeded();
    const all = ['shop/map#context', item, 'SHOP-2001', 'shop/map#guide/buy', '?base: work-item state: open'];
    expect(await embeds(['shop/map#context'])).toEqual([{ address: 'shop/map#context', status: 'drawing' }]);
    await createWorker(t.ctx).drain();
    const got = await embeds(all);
    expect(got.map((e) => e.status === 'ok' && [e.kind, e.title])).toEqual([['view', 'Context'], ['item', 'Cache the prices'], ['record', 'Orders go through one API'], ['section', 'Buy'], ['query', 'base: work-item state: open']]);
    expect(got[0]).toMatchObject({ svg: expect.stringContaining('<svg') });
    expect(got[3]).toMatchObject({ html: expect.stringContaining('takes the order') });
    expect(got[4]).toMatchObject({ rows: [{ key: item }] });
    // The document moves: the embed finds it by its id under the address the page wrote.
    const map = (await t.ctx.db.query<{ id: string }>("select id from documents where slug = 'map'"))[0]!.id;
    expect((await send('POST', `/documents/${map}/move`, { slug: 'atlas' })).status).toBe(200);
    expect((await embeds(['shop/map#context']))[0]).toMatchObject({ status: 'ok', title: 'Context' });
    // One person opens the page alone, through its own share, and may open none of what it shows.
    const cleo = await t.bearer('cleo');
    for (const address of [item, 'SHOP-2001', 'shop/atlas#context']) expect(await readEmbed(t.ctx, cleo.principal, address)).toEqual({ address, status: 'closed' });
    // A page never embeds what names nothing.
    expect((await a.attempt('vantage_patch', { edits: [{ address: 'shop/handbook/pages/book.md', old: '# How we work', new: '# How we work\n\n![](embed:shop/nowhere#x)' }] })).text).toContain('names nothing you can open');
  });

  test('a page has a keeper, a person confirms it as an event, an agent never does, and one who hands it over leaves their agents out', async () => {
    const { t, ada, bob, page, send, a } = await seeded();
    const first = await page('shop/handbook');
    expect(first.page).toMatchObject({ keeper: { id: ada.principal.userId, me: true }, agents: false, window: 180, confirmed: null, fresh: true, mayConfirm: true });
    expect((await send('POST', '/pages/confirm', { document: 'shop/handbook', seen: 'an-old-version' })).status).toBe(409);
    expect((await send('POST', '/pages/confirm', { document: 'shop/handbook', seen: first.version })).body['page']).toMatchObject({ confirmed: { at: expect.any(String) } });
    await send('PATCH', '/pages/keeping', { document: 'shop/handbook', agents: true });
    expect((await send('PATCH', '/pages/keeping', { document: 'shop/handbook', owner: 'bob@example.com' })).body['page']).toMatchObject({ keeper: { id: bob.principal.userId }, agents: false });
    const events = await t.ctx.db.query<{ type: string; user_id: string; version_id: string }>('select type, user_id, version_id from page_events order by id');
    expect(events.map((e) => [e.type, e.user_id, e.version_id])).toEqual(['confirmed', 'agents', 'owner'].map((type) => [type, ada.principal.userId, first.version]));
    // An agent may not hand a page to agents: it is a person's word.
    expect((await a.attempt('vantage_patch', { edits: [{ address: 'shop/map/stale', op: 'set', path: 'agents', value: true }] })).text).toContain('a person hands a page to their agents');
  });

  test('a page says each reason it is out of date: code, a record, an item, an embed, and its window; confirming it clears them and moves its evidence', async () => {
    const { t, ada, item, a, page, look, send } = await seeded();
    const made = await t.json('/api/v1/workspaces/shop/connectors', { method: 'POST', headers: ada.headers, body: JSON.stringify({ name: 'Shop code', slug: 'shop-code', connector: 'push', clientId: 'c-git' }) });
    const push = await t.connector('c-git');
    const pushed = await t.json(`/api/v1/connector/${made.body['id'] as string}/batches`, { method: 'POST', headers: push, body: JSON.stringify({ partial: true, entities: [], changes: [history(START, RETRY)] }) });
    expect(pushed.status).toBe(202);
    await createWorker(t.ctx).drain();
    await move(t.ctx, ada.principal, item, { to: 'dropped', note: 'Prices are quick now.' }, 'm1');
    const next = await send('POST', '/decisions/SHOP-2001/supersede', { ...RECORD, category: undefined, title: 'Orders go through a queue', status: 'accepted', reverses: RECORD.decision });
    expect(next.status).toBe(201);
    await look();
    expect((await page('shop/map')).page!.reasons.map((r) => r.line).sort()).toEqual(['SHOP-2001 was superseded by SHOP-2002', 'The code under shop-api changed (ccc3333)']);
    expect((await page('shop/handbook')).page!.reasons.map((r) => r.line).sort()).toEqual(['SHOP-2001 was superseded by SHOP-2002', `${item} was dropped`].sort());
    // A thing it shows is gone, and nobody read it in its window.
    await t.ctx.db.query("update page_keep k set window_days = 30, began_at = now() - interval '40 days' from documents d where d.id = k.document_id and d.slug = 'handbook'");
    expect(await a.call('vantage_patch', { edits: [{ address: 'shop/map', op: 'remove', path: 'views.context' }] })).toContain('shop/map');
    await look();
    const lines = (await page('shop/handbook')).page!.reasons.map((r) => r.line);
    expect(lines).toContain('shop/map#context, which it shows, is gone');
    expect(lines).toContain('Nobody has confirmed it yet');
    // A person reads the map whole: its evidence moves to the code as it stands.
    const { version } = await page('shop/map');
    expect((await send('POST', '/pages/confirm', { document: 'shop/map', seen: version })).body['page']).toMatchObject({ fresh: true, reasons: [] });
    expect(await a.call('vantage_read', { addresses: ['shop/map#evidence'] })).toContain('ccc3333');
  });

  test('a stale page files one item for its owner; their agent is offered it and proposes the change, and the owner accepts it in one act', async () => {
    const { t, ada, item, a, page, look, send } = await seeded();
    await send('PATCH', '/pages/keeping', { document: 'shop/handbook', agents: true });
    await move(t.ctx, ada.principal, item, { to: 'dropped', note: 'Prices are quick now.' }, 'm1');
    expect((await look()).raised).toHaveLength(1);
    expect((await look()).raised).toEqual([]);
    const work = (await page('shop/handbook')).page!.item!.key;
    const found = await findItem(t.ctx, ada.principal, work);
    expect(found.item.owner).toEqual({ kind: 'user', id: ada.principal.userId });
    const row = await createAgent(t.ctx.db, { orgId: ada.principal.orgId, userId: ada.principal.userId, name: 'vantage', client: 'vantage', host: 'laptop-1' });
    const bot = { ...ada.principal, agent: { id: row.id, label: 'vantage on laptop-1' }, surface: 'mcp' as const, background: { kind: 'delegation' as const, ref: '1' } };
    expect((await queue(t.ctx, bot)).cards.map((c) => c.key)).toContain(work);
    const body = `The item was dropped.\n\n\`\`\`proposal\nreason: ${item} was dropped, and the page still waits for it.\nevidence: [${item}]\nchanges:\n  - id: c1\n    do: page\n    page: shop/handbook\n    edits:\n      - { old: Prices wait for ${item}., new: Prices are quick now. }\n\`\`\`\n`;
    const asked = (await put(t.ctx, bot, { kind: 'PROP', title: 'The handbook still waits for a dropped item', body }, 'p1')).key;
    await link(t.ctx, bot, asked, { rel: 'came-from', target: work }, 'l1');
    await runAction(t.ctx, ada.principal, { item: asked, accept: true });
    expect(await a.call('vantage_read', { addresses: ['shop/handbook/pages/book.md'] })).toContain('Prices are quick now.');
    expect((await page('shop/handbook')).page).toMatchObject({ fresh: true, confirmed: { at: expect.any(String) }, item: null });
    expect((await findItem(t.ctx, ada.principal, work)).item.class).not.toBe('not-started');
    expect((await look()).raised).toEqual([]);
    // A page whose words the document holds itself takes a change the same way, however its YAML wraps them.
    await a.call('vantage_write', { writes: [{ address: 'shop/labels', text: 'title: Labels\nviews:\n  - id: guide\n    kind: doc\n    title: Labels\n    text: |\n      ## Now\n\n      Print them by hand.\n      Then hang them.\n' }] });
    const inline = '```proposal\nreason: The till prints them.\nchanges:\n  - { id: c1, do: page, page: shop/labels, edits: [{ old: "Print them by hand.\\nThen hang them.", new: The till prints them. }] }\n```\n';
    await runAction(t.ctx, ada.principal, { item: (await put(t.ctx, bot, { kind: 'PROP', title: 'Labels come from the till', body: inline }, 'p2')).key, accept: true });
    expect(await a.call('vantage_read', { addresses: ['shop/labels'] })).toMatch(/kind: doc[\s\S]*## Now[\s\S]*The till prints them\./);
    expect((await page('shop/labels')).page).toMatchObject({ fresh: true, confirmed: { at: expect.any(String) } });
  });

  test('a find and the search page mark a page out of date with why, and a reading list names positions, records, and pages in order, the fresh first', async () => {
    const { t, ada, bob, item, a, look } = await seeded();
    await link(t.ctx, ada.principal, item, { rel: 'decision', target: 'SHOP-2001' }, 'l1');
    expect(await a.call('vantage_find', { query: 'Prices wait', in: 'shop' })).not.toContain('out of date');
    const list = await a.call('vantage_read', { addresses: [`reading/${item}`] });
    expect(list.indexOf('## Records')).toBeLessThan(list.indexOf('## Pages'));
    expect(list).toContain('[SHOP-2001 (Orders go through one API)]');
    expect(list).toMatch(/at shop\/handbook\/pages\/book\.md: \d+ bytes, fresh/);
    expect(await a.call('vantage_read', { addresses: ['reading/shop/map#shop-api'] })).toMatch(/Shop API, a box in[\s\S]*SHOP-2001[\s\S]*shop\/map\/pages\/guide\.md/);
    expect(await a.call('vantage_read', { addresses: ['reading/github.com/acme/shop'] })).toMatch(/SHOP-2001[\s\S]*at shop\/map/);
    await move(t.ctx, ada.principal, item, { to: 'dropped', note: 'Prices are quick now.' }, 'm1');
    await look();
    expect(await a.call('vantage_find', { query: 'Prices wait', in: 'shop' })).toContain(`out of date: ${item} was dropped`);
    const pages = (await a.call('vantage_read', { addresses: [`reading/${item}`] })).split('## Pages')[1]!;
    expect(pages.indexOf('shop/map')).toBeLessThan(pages.indexOf('shop/handbook'));
    expect(pages).toContain('out of date: ');
    const rows = (await searchRows(t.ctx, bob.principal, 'Handbook')).rows as SearchRow[];
    expect(rows.find((r) => r.href.endsWith('/handbook'))).toMatchObject({ stale: `${item} was dropped` });
  });

  test('a dark spot names the box with no page and the repository only one person changes; an agent or a person ends it, an answer holds, and the space counts what is documented', async () => {
    const { t, ada, bob, a, send } = await seeded();
    const look = () => runDetectors(t.ctx, ada.principal.orgId, 'event', [darkSpot]);
    const cards = () => t.ctx.db.query<{ key: string; title: string; class: string; subject: string; id: string }>("select key, title, class, id, labels ->> 'subject' as subject from items where labels ->> 'detector' = 'dark-spot' order by number");
    const read = () => a.call('vantage_read', { addresses: ['shop#coverage'] });
    // Two people commit to the estate, and one of them alone to the shop's code.
    const commit = (n: number, email: string, path: string) => ({ sha: `${n}`.padStart(7, 'd'), at: new Date(Date.now() - n * 1000).toISOString(), title: `change ${n}`, author: { email }, files: [{ path }] });
    const code = (repository: string, email: string, n: number) => ({ repository, branch: 'main', head: '1'.padStart(7, 'd'), counted: true, commits: Array.from({ length: n }, (_, i) => commit(i + 1, email, 'src/api/index.ts')) });
    const made = await t.json('/api/v1/workspaces/shop/connectors', { method: 'POST', headers: ada.headers, body: JSON.stringify({ name: 'Shop code', slug: 'shop-code', connector: 'push', clientId: 'c-git' }) });
    const push = async (...changes: readonly unknown[]): Promise<void> => {
      expect((await t.json(`/api/v1/connector/${made.body['id'] as string}/batches`, { method: 'POST', headers: await t.connector('c-git'), body: JSON.stringify({ partial: true, entities: [], changes }) })).status).toBe(202);
      await createWorker(t.ctx).drain();
    };
    await push(code('github.com/acme/shop', 'ada@example.com', 25), code('github.com/acme/till', 'bob@example.com', 3));
    // Documents from before the count are read to the last one, or a page not read yet would be called missing.
    await t.ctx.db.query('delete from document_things');
    // The pushes' own look may have counted the space already, where it came due before they ended.
    await t.ctx.db.query('delete from space_coverage');
    expect(await read()).toContain('shop is not counted yet');
    expect(await readFirst(t.ctx, ada.principal.orgId, 1)).toBeGreaterThan(1);
    expect(await readFirst(t.ctx, ada.principal.orgId, 1)).toBe(0);
    await look();
    const text = await read();
    expect(text).toMatch(/shop: 2 of \d+ boxes and repositories have a page/);
    expect(text).toContain('shop/map#orders-db');
    expect(text).toMatch(/repository github\.com\/acme\/till {2}.*no page/);
    const first = await cards();
    const map = first.find((c) => c.subject.startsWith('diagram:'))!;
    expect(first.find((c) => c.subject === 'repository:github.com/acme/shop')!.title).toBe('Only ada@example.com has changed acme/shop');
    // The space's page reads the same counts, and names what is missing.
    const shown = (await t.ctx.db.query<{ missing: { name: string }[] }>("select c.missing from space_coverage c join workspaces w on w.id = c.workspace_id where w.slug = 'shop'"))[0]!;
    expect(shown.missing.map((m) => m.name)).toContain('acme/till');
    // A person says who owns the till; only someone who answers for it, or a lead, names the next.
    const till = first.find((c) => c.subject === 'repository:github.com/acme/till')!;
    expect((await send('POST', `/insights/${till.key}/settle`, { owner: 'nobody@example.com' })).status).toBe(404);
    expect((await send('POST', `/insights/${till.key}/settle`, { owner: 'ada@example.com' })).body['line']).toContain('stays open for the rest');
    expect((await send('POST', `/insights/${till.key}/settle`, { owner: 'me' }, bob.headers)).status).toBe(403);
    expect(await a.call('vantage_patch', { edits: [{ address: 'shop#coverage', op: 'set', path: 'github.com/acme/till', value: 'bob@example.com' }] })).toContain('bob@example.com answers for acme/till');
    // Someone says why the till needs no page: the same facts raise it no more.
    await move(t.ctx, ada.principal, till.key, { to: 'dismissed', note: 'It goes away next month.' }, 'm1');
    expect((await look()).raised).toEqual([]);
    // An agent writes the page the boxes lack, and the hub ends the card itself.
    const boxes = [...text.matchAll(/shop\/map#([a-z-]+) /g)].map((m) => m[1]!);
    expect(boxes.length).toBeGreaterThan(0);
    const files = boxes.map((b) => `  - { to: ${b}, files: [src/${b}/], commit: aaa1111 }\n`).join('');
    await a.call('vantage_read', { addresses: ['shop/map', 'shop/map/pages/guide.md'] });
    await a.call('vantage_write', { writes: [{ address: 'shop/map', text: `${MAP}${files}` }, { address: 'shop/map/pages/guide.md', text: `## Buy {#buy}\n\nThe [[shop-api]] takes the order. It needs ${boxes.map((b) => `[[${b}]]`).join(', ')}.\n` }] });
    await look();
    expect((await cards()).find((c) => c.key === map.key)).toMatchObject({ title: expect.stringContaining('Only one person'), class: 'not-started' });
    // A second person works on that code, and someone answers for its repository: nothing is missing, and every card has ended.
    await push({ ...code('github.com/acme/shop', 'bob@example.com', 0), head: '99ddddd', commits: [{ ...commit(99, 'bob@example.com', 'src/api/index.ts'), at: new Date().toISOString() }] });
    expect((await send('POST', `/insights/${first.find((c) => c.subject === 'repository:github.com/acme/shop')!.key}/settle`, { owner: 'me' })).status).toBe(200);
    await look();
    expect((await cards()).map((c) => c.class)).toEqual(['parked', 'parked', 'parked']);
  });
});
