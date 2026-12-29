import { describe, expect, test } from 'bun:test';
import { person } from '../mcp/testing.ts';
import { bare, pageModel, workPage, world, type TestApp } from '../testing.ts';
import type { WorkView } from '../web/work-page.ts';
import { allOf, parseQuery, queryText, readsAsQuery } from './query.ts';

const KIND = `title: Shop work
kind:
  prefix: SW
  name: Shop work
  base: work-item
  labels:
    - { name: area, type: choice, choices: [api, web] }
    - { name: size, type: choice, choices: [S, M, L] }
  parts: [SW]
views: []
`;

const item = (title: string, labels: string, more = ''): string => `---\ntitle: ${title}\nowner: none\nlabels:\n${labels}\n${more}---\n\n${title} body.\n`;

const shop = world(async (t) => {
  const me = await t.bearer('author');
  const hub = await person(t, me.headers);
  expect(await hub.call('vantage_write', { writes: [{ address: '~/shop-work', text: KIND }] })).toContain('saved');
  await hub.call('vantage_write', { writes: [{ address: 'SW', text: item('Cache the price list', '  area: api\n  size: M') }] });
  await hub.call('vantage_write', { writes: [{ address: 'SW', text: item('Draw the basket', '  area: web', 'parent: AUTH-1\n') }] });
  await hub.call('vantage_write', { writes: [{ address: 'SW', text: item('Price the basket', '  area: api') }] });
  await hub.call('vantage_tool', { tool: 'vantage_item', arguments: { actions: [{ item: 'AUTH-3', link: { rel: 'waits-on', target: 'AUTH-1' } }, { item: 'AUTH-1', move: 'doing' }] } });
  return { me };
});

async function seeded() {
  const t = await shop();
  const { me } = t.made;
  const hub = await person(t, me.headers);
  const ask = async (q: string, headers = me.headers) => t.json(`/api/v1/items?query=${encodeURIComponent(q)}`, { headers });
  const keys = async (q: string, headers = me.headers): Promise<string[]> => ((await ask(q, headers)).body['rows'] as { key: string }[]).map((r) => r.key).sort();
  return { t, me, hub, ask, keys };
}

describe('the item query', () => {
  test('a sentence with a colon is a question for Sprout, never a query the palette runs', () => {
    expect([readsAsQuery('state: ready space: platform'), readsAsQuery('-state: done'), readsAsQuery('Note: the cart breaks on checkout'), readsAsQuery('why is BCN-4 late')]).toEqual([true, true, false, false]);
  });
  test('reads fields, quoted values, a leading - , words, the answer fields, and a change after |', () => {
    const q = parseQuery('owner: me -state: done label: "size=M" price list sort: -age columns: parent,waits-on page: 2 | move: doing note: "all at once"');
    expect(q.clauses).toEqual([
      { field: 'owner', value: 'me', not: false },
      { field: 'state', value: 'done', not: true },
      { field: 'label', value: 'size=M', not: false },
    ]);
    expect(q.words).toEqual(['price', 'list']);
    expect(q.sort).toEqual({ by: 'age', desc: true });
    expect(q.columns).toEqual(['parent', 'waits-on']);
    expect(q.page).toBe(2);
    expect(q.change).toEqual([{ field: 'move', value: 'doing' }, { field: 'note', value: 'all at once' }]);
    expect(queryText(q, { page: 3 })).toBe('owner: me -state: done label: size=M price list sort: -age columns: parent,waits-on page: 3 | move: doing note: "all at once"');
    expect(() => parseQuery('colour: red')).toThrow('colour is not a field a query names');
    expect(() => parseQuery('state: open | colour: red')).toThrow('colour is not a change');
    expect(() => parseQuery('sort: biggest')).toThrow('sort is one of');
  });

  test('or makes alternatives and parentheses group them; or binds loosest, and the text reads back the same (VAN-3042)', () => {
    const q = parseQuery('kind: SW (label: area=api or state: done) sort: age');
    expect(q.clauses).toEqual([{ field: 'kind', value: 'SW', not: false }]);
    expect(q.any).toEqual([[{ clauses: [{ field: 'label', value: 'area=api', not: false }], words: [] }, { clauses: [{ field: 'state', value: 'done', not: false }], words: [] }]]);
    expect(queryText(q)).toBe('kind: SW (label: area=api or state: done) sort: age');
    const top = parseQuery('label: area=api label: size=M or parent: AUTH-1');
    expect(top.clauses).toEqual([]);
    expect(queryText(top)).toBe('(label: area=api label: size=M or parent: AUTH-1)');
    expect(parseQuery('(owner: me)').clauses).toEqual([{ field: 'owner', value: 'me', not: false }]);
    expect(parseQuery('"or" basket').words).toEqual(['or', 'basket']);
    expect(() => parseQuery('or state: open')).toThrow('or stands between two sets of clauses');
    expect(() => parseQuery('state: open or')).toThrow('or stands between two sets of clauses');
    expect(() => parseQuery('(state: open')).toThrow('a ( is never closed');
    expect(() => parseQuery('state: open)')).toThrow('a ) closes no group');
    expect(() => parseQuery('()')).toThrow('a group holds clauses');
    expect(() => parseQuery('(state: open sort: age)')).toThrow('sort shapes the answer; it stands outside parentheses');
    expect(() => parseQuery('(state: open | move: doing)')).toThrow('a group closes before the |');
    // Queries joined so each must hold keep their own alternatives to themselves.
    expect(allOf('kind: SW', 'label: area=api or state: done', 'owner: me')).toBe('kind: SW (label: area=api or state: done) owner: me');
    expect(allOf('kind: SW', undefined, ' ', 'state: open')).toBe('kind: SW state: open');
  });

  test('alternatives find what any one of them finds, within what the rest finds', async () => {
    const { keys } = await seeded();
    expect(await keys('kind: SW (label: area=web or state: doing)')).toEqual(['AUTH-1', 'AUTH-2']);
    expect(await keys('kind: SW label: area=api parent: none or label: area=web')).toEqual(['AUTH-1', 'AUTH-2', 'AUTH-3']);
    expect(await keys('kind: SW -state: doing (label: area=web or link: waits-on)')).toEqual(['AUTH-2', 'AUTH-3']);
    expect(await keys('kind: SW (label: area=web or label: size=M) (state: doing or parent: AUTH-1)')).toEqual(['AUTH-1', 'AUTH-2']);
    expect(await keys('kind: SW (label: area=web or basket)')).toEqual(['AUTH-2', 'AUTH-3']);
  });

  test('compiles every clause to the one filter: state and class, label, parent, link, owner none, words, and not', async () => {
    const { t, me, keys } = await seeded();
    expect(await keys('kind: SW')).toEqual(['AUTH-1', 'AUTH-2', 'AUTH-3']);
    expect(await keys('kind: SW state: open')).toEqual(['AUTH-1', 'AUTH-2', 'AUTH-3']);
    expect(await keys('kind: SW state: doing')).toEqual(['AUTH-1']);
    expect(await keys('kind: SW state: not-started')).toEqual(['AUTH-2', 'AUTH-3']);
    expect(await keys('kind: SW -state: doing')).toEqual(['AUTH-2', 'AUTH-3']);
    expect(await keys('kind: SW state: doing,not-started')).toEqual(['AUTH-1', 'AUTH-2', 'AUTH-3']);
    expect(await keys('label: area=api')).toEqual(['AUTH-1', 'AUTH-3']);
    expect(await keys('label: size=*')).toEqual(['AUTH-1']);
    expect(await keys('kind: SW label: size=')).toEqual(['AUTH-2', 'AUTH-3']);
    expect(await keys('-label: size=M kind: SW')).toEqual(['AUTH-2', 'AUTH-3']);
    // Type is on the work item itself (VAN-3211), so a kind built on it carries it with no label of its own, and a clause names it.
    await t.json('/api/v1/items', { method: 'PUT', headers: { ...me.headers, 'idempotency-key': 'type' }, body: JSON.stringify({ item: 'AUTH-3', labels: { type: 'bug' } }) });
    expect([await keys('kind: SW type: bug'), await keys('kind: SW type: Bug,task'), await keys('kind: SW type: none'), await keys('kind: SW -type: *')]).toEqual([['AUTH-3'], ['AUTH-3'], ['AUTH-1', 'AUTH-2'], ['AUTH-1', 'AUTH-2']]);
    // The stage line a report's list is drawn from names the same type as a list's badge, and none for work nobody gave one.
    const hub = await person(t, me.headers);
    const stage = async (key: string): Promise<string> => (await hub.call('vantage_read', { addresses: [`${key}#stage`] })).match(/ · (Work item.*?) · /)?.[1] ?? '';
    expect([await stage('AUTH-1'), await stage('AUTH-2'), await stage('AUTH-3')]).toEqual(['Work item, Epic', 'Work item', 'Work item, Bug']);
    expect(await keys('parent: AUTH-1')).toEqual(['AUTH-2']);
    expect(await keys('kind: SW parent: none')).toEqual(['AUTH-1', 'AUTH-3']);
    // An epic is the item at the top of what a piece of work is part of (VAN-3211): its work, work in any epic, and work in none, which leaves the epic itself out.
    expect([await keys('epic: AUTH-1'), await keys('kind: SW epic: *'), await keys('kind: SW epic: none')]).toEqual([['AUTH-2'], ['AUTH-2'], ['AUTH-3']]);
    expect(await keys('link: waits-on=AUTH-1')).toEqual(['AUTH-3']);
    expect(await keys('kind: SW proof: yes')).toEqual(['AUTH-1']);
    expect(await keys('kind: SW owner: none')).toEqual(['AUTH-1', 'AUTH-2', 'AUTH-3']);
    await t.json('/api/v1/items', { method: 'PUT', headers: { ...me.headers, 'idempotency-key': 'own' }, body: JSON.stringify({ item: 'AUTH-1', owner: 'me' }) });
    expect(await keys('kind: SW owner: none')).toEqual(['AUTH-2', 'AUTH-3']);
    expect(await keys('kind: SW owner: me')).toEqual(['AUTH-1']);
    expect(await keys('basket')).toEqual(['AUTH-2', 'AUTH-3']);
    expect(await keys('kind: SW created: -7d')).toEqual(['AUTH-1', 'AUTH-2', 'AUTH-3']);
    expect(await keys('kind: SW created: <2000-01-01')).toEqual([]);
    // The words an agent brings from other tools (VAN-5073): space for workspace, @me and @today.
    expect(await keys('kind: SW created: @today owner: @me')).toEqual(['AUTH-1']);
    expect(await keys('kind: SW created: yesterday')).toEqual([]);
    expect(parseQuery('space: shop').clauses[0]?.field).toBe('workspace');
    // The key an item keeps from the tracker it came from: exact, or every key that starts the same.
    expect((await t.json('/api/v1/items', { method: 'PUT', headers: { ...me.headers, 'idempotency-key': 'ref' }, body: JSON.stringify({ kind: 'SW', ref: 'OPS-12', title: 'Charge the card' }) })).status).toBe(201);
    expect(await keys('ref: OPS-12')).toEqual(['AUTH-4']);
    expect(await keys('ref: OPS-1')).toEqual([]);
    expect(await keys('ref: OPS-*')).toEqual(['AUTH-4']);
  });

  test('a tag its space does not list is refused, a tag is found by tag:, kept in the list order, and set by text, PUT, and a command (VAN-3219)', async () => {
    const { t, me, hub, keys } = await seeded();
    const list = [
      { name: 'performance', hint: 'Makes a page or a call answer sooner.' },
      { name: 'security', hint: 'Keeps a shopper safe.' },
    ];
    const set = await hub.call('vantage_workspaces', { action: 'tags', slug: '~', tags: list });
    expect(set).toMatch(/tags it keeps: performance \(.*; security/);
    const slug = set.split(' ')[0]!;
    const put = (item: string, tags: string[], key: string) => t.json('/api/v1/items', { method: 'PUT', headers: { ...me.headers, 'idempotency-key': key }, body: JSON.stringify({ item, tags }) });
    expect((await put('AUTH-1', ['Security', 'performance', 'security'], 't1')).status).toBeLessThan(300);
    const refused = await put('AUTH-1', ['fast'], 't2');
    expect([refused.status, JSON.stringify(refused.body)]).toEqual([400, expect.stringContaining('performance')]);
    await hub.call('vantage_patch', { edits: [{ address: 'AUTH-3', old: '  area: api\n', new: '  area: api\ntags: [security]\n' }] });
    expect(await hub.call('vantage_read', { addresses: ['AUTH-1', 'AUTH-3'] })).toMatch(/tags:\s*(\[|- )performance, security|tags:\n\s*- performance\n\s*- security/);
    expect([await keys('tag: security'), await keys('tag: performance'), await keys('kind: SW tag: none'), await keys('tag: *')]).toEqual([['AUTH-1', 'AUTH-3'], ['AUTH-1'], ['AUTH-2'], ['AUTH-1', 'AUTH-3']]);
    // A command adds one tag and takes another off, each item its own event.
    const cmd = (command: string) => hub.call('vantage_tool', { tool: 'vantage_item', arguments: { actions: [{ command }] } });
    await cmd('key: AUTH-3 | tag: performance');
    await cmd('key: AUTH-1 | tag: -security');
    expect([await keys('tag: performance'), await keys('tag: security')]).toEqual([['AUTH-1', 'AUTH-3'], ['AUTH-3']]);
    // A tag taken off the list stays on the items that carry it, and a change that keeps it is not refused.
    expect((await t.json(`/api/v1/workspaces/${slug}`, { method: 'PATCH', headers: me.headers, body: JSON.stringify({ settings: { tags: [list[1]] } }) })).status).toBeLessThan(300);
    expect((await put('AUTH-3', ['performance', 'security'], 't3')).status).toBeLessThan(300);
    expect((await put('AUTH-2', ['performance'], 't4')).status).toBe(400);
    expect(await keys('tag: performance')).toEqual(['AUTH-1', 'AUTH-3']);
  });
  test('answers a page with its total and the query that reads the next, and the columns it asks for', async () => {
    const { ask } = await seeded();
    const first = (await ask('kind: SW sort: key limit: 2 columns: parent,epic,waits-on,parts')).body;
    expect(first['total']).toBe(3);
    expect(first['pages']).toBe(2);
    expect(first['next']).toBe('kind: SW sort: key columns: parent,epic,waits-on,parts limit: 2 page: 2');
    expect((first['rows'] as { key: string; columns: Record<string, string> }[]).map((r) => [r.key, r.columns])).toEqual([
      ['AUTH-1', { parent: 'none', epic: 'none', 'waits-on': 'none', parts: '0/1 done' }],
      ['AUTH-2', { parent: 'AUTH-1', epic: 'AUTH-1', 'waits-on': 'none', parts: 'none' }],
    ]);
    const second = (await ask(first['next'] as string)).body;
    expect((second['rows'] as { key: string }[]).map((r) => r.key)).toEqual(['AUTH-3']);
    expect(second['next']).toBeUndefined();
  });

  test('never answers an item its reader may not see', async () => {
    const { t, keys } = await seeded();
    const stranger = await t.bearer('stranger');
    expect(await keys('kind: SW', stranger.headers)).toEqual([]);
    expect(await keys('basket', stranger.headers)).toEqual([]);
  });

  test("space: ~ is the reader's own space, and a space no one has is refused, never answered as no items (VAN-3207)", async () => {
    const { ask, keys } = await seeded();
    expect(await keys('space: ~ state: open')).toEqual(['AUTH-1', 'AUTH-2', 'AUTH-3']);
    const nowhere = await ask('space: nowhere state: open');
    expect([nowhere.status, nowhere.body['error']]).toEqual([400, expect.stringContaining('nowhere')]);
  });

  test('a saved query has a name, an owner, and a link; anyone opens it as themselves; only its owner changes it', async () => {
    const { t, me, keys } = await seeded();
    const saved = await t.json('/api/v1/queries/api-work', { method: 'PUT', headers: me.headers, body: JSON.stringify({ name: 'API work', query: 'kind: SW label: area=api' }) });
    expect(saved.status).toBe(201);
    expect(saved.body['url']).toBe('http://hub.test/queries/api-work');
    expect(await keys('saved: api-work')).toEqual(['AUTH-1', 'AUTH-3']);
    expect(await keys('saved: api-work state: doing')).toEqual(['AUTH-1']);
    const other = await t.bearer('other');
    expect(await keys('saved: api-work', other.headers)).toEqual([]);
    expect((await t.json('/api/v1/queries/api-work', { headers: other.headers })).body['query']).toMatchObject({ name: 'API work', mine: false });
    expect((await t.json('/api/v1/queries/api-work', { method: 'PUT', headers: other.headers, body: JSON.stringify({ query: 'kind: SW' }) })).status).toBe(403);
    expect((await t.json('/api/v1/queries/loop', { method: 'PUT', headers: me.headers, body: JSON.stringify({ query: 'saved: loop' }) })).status).toBe(201);
    expect((await t.json(`/api/v1/items?query=${encodeURIComponent('saved: loop')}`, { headers: me.headers })).status).toBe(400);
  });

  test('a roadmap view of a kind is narrowed by a query', async () => {
    const { t, me } = await seeded();
    const r = await t.json(`/api/v1/kinds/SW/roadmap?query=${encodeURIComponent('label: area=api')}`, { headers: me.headers });
    expect((r.body['items'] as { key: string }[]).map((i) => i.key).sort()).toEqual(['AUTH-1', 'AUTH-3']);
  });
});

describe('the command form', () => {
  const command = (t: TestApp, headers: Record<string, string>, text: string, key: string = crypto.randomUUID()) => t.json('/api/v1/items/command', { method: 'POST', headers: { ...headers, 'idempotency-key': key }, body: JSON.stringify({ command: text }) });

  test('changes each item it found through the gate, and says what changed and what was refused', async () => {
    const { t, me, keys } = await seeded();
    const r = (await command(t, me.headers, 'kind: SW label: area=api | label: size=L')).body;
    expect(r).toMatchObject({ total: 2, changed: 2, refused: 0 });
    expect(await keys('label: size=L')).toEqual(['AUTH-1', 'AUTH-3']);
    const started = (await command(t, me.headers, 'kind: SW | move: doing')).body;
    expect(started).toMatchObject({ changed: 2, unchanged: 1, refused: 0 });
    // Starting took each one; let go, they go back to Open, where only a holder, or the owner with a note, finishes (VAN-3136).
    expect((await command(t, me.headers, 'kind: SW | release: me')).body).toMatchObject({ refused: 0 });
    const moved = (await command(t, me.headers, 'kind: SW | move: done')).body;
    expect(moved['refused']).toBe(3);
    expect((moved['lines'] as string[])[0]).toStartWith('AUTH-1 refused: AUTH-1 did not move');
  });

  test('sent twice with one key, makes each change once', async () => {
    const { t, me, hub } = await seeded();
    await command(t, me.headers, 'key: AUTH-2 | note: "seen twice"', 'k1');
    await command(t, me.headers, 'key: AUTH-2 | note: "seen twice"', 'k1');
    expect((await hub.call('vantage_read', { addresses: ['AUTH-2#notes'] })).match(/seen twice/g)?.length).toBe(1);
  });

  test('a command past its page names the command that changes the next', async () => {
    const { t, me } = await seeded();
    for (let i = 0; i < 50; i++) await t.json('/api/v1/items', { method: 'PUT', headers: { ...me.headers, 'idempotency-key': `n${i}` }, body: JSON.stringify({ kind: 'SW', title: `More ${i}` }) });
    const r = (await command(t, me.headers, 'kind: SW | label: area=web')).body;
    expect(r['total']).toBe(53);
    expect(r['next']).toBe('kind: SW after: AUTH-50 | label: area=web');
    const rest = (await command(t, me.headers, r['next'] as string)).body;
    expect(rest).toMatchObject({ total: 3 });
    expect(rest['next']).toBeUndefined();
  });

  test('never reports done on a kind its proof moves', async () => {
    const t = await bare();
    const me = await t.bearer('author');
    const hub = await person(t, me.headers);
    await hub.call('vantage_write', { writes: [{ address: '~/plan', text: 'title: Plan\nkind:\n  prefix: PL\n  name: Plan\n  base: roadmap-item\nviews: []\n' }] });
    await hub.call('vantage_write', { writes: [{ address: 'PL', text: '---\ntitle: The shop opens for the spring sale\n---\n\nBody.\n' }] });
    const card = await hub.call('vantage_read', { addresses: ['AUTH-1'] });
    const report = /report done → (\S+)/.exec(card)?.[1];
    expect(report).toBeDefined();
    const r = (await command(t, me.headers, `kind: PL | move: ${report} note: "done"`)).body;
    expect(r['refused']).toBe(1);
    expect((r['lines'] as string[])[0]).toContain('a command never reports it done');
  });
});

describe('queries in the text space', () => {
  test('a query sent under another argument name is taken as the call it meant, never answered as the space list', async () => {
    const { hub } = await seeded();
    const r = await hub.attempt('vantage_outline', { query: '?kind: SW limit: 3' });
    expect(r.isError).toBeFalsy();
    expect(r.text).toContain('3 items');
    expect(r.text).toContain('(taken as vantage_outline {"address":"?kind: SW limit: 3"})');
    const through = await hub.attempt('vantage_tool', { tool: 'vantage_item', arguments: { actions: [{ item: 'AUTH-1', note: 'x' }], where: 'SW' } });
    expect(through.isError).toBe(true);
    expect(through.text).toContain('vantage_item has no argument where');
    expect(await hub.call('vantage_outline', { address: '?kind: SW limit: 3' })).toContain('3 items');
  });

  test('?<query> reads a page of rows with its columns, and names the read of the next page', async () => {
    const { hub } = await seeded();
    const first = await hub.call('vantage_outline', { address: '?kind: SW sort: key limit: 2 columns: parent' });
    expect(first).toContain('3 items, page 1 of 2');
    expect(first).toContain('[AUTH-2 (Draw the basket)](http://hub.test/w/author/work/AUTH-2)  open');
    expect(first).toContain('parent: AUTH-1');
    expect(first).toContain('more: vantage_outline "?kind: SW sort: key columns: parent limit: 2 page: 2"');
    expect(await hub.call('vantage_outline', { address: '?kind: SW sort: key columns: parent limit: 2 page: 2' })).toContain('[AUTH-3 (Price the basket)](http://hub.test/w/author/work/AUTH-3)  open');
  });

  test('a saved query is written, read, patched, outlined as its items, and listed', async () => {
    const { hub } = await seeded();
    expect(await hub.call('vantage_write', { writes: [{ address: 'queries/web-work', text: '---\nname: Web work\n---\n\nkind: SW label: area=web\n' }] })).toContain('saved queries/web-work');
    expect(await hub.call('vantage_read', { addresses: ['queries/web-work'] })).toContain('kind: SW label: area=web');
    expect(await hub.call('vantage_outline', { address: 'queries/web-work' })).toContain('[AUTH-2 (Draw the basket)](http://hub.test/w/author/work/AUTH-2)  open');
    expect(await hub.call('vantage_patch', { edits: [{ address: 'queries/web-work', old: 'area=web', new: 'area=api' }] })).toContain('saved queries/web-work');
    expect(await hub.call('vantage_outline', { address: 'queries/web-work' })).toContain('[AUTH-3 (Price the basket)](http://hub.test/w/author/work/AUTH-3)  open');
    expect(await hub.call('vantage_outline', { address: 'queries' })).toContain('queries/web-work  Web work  yours');
  });

  test('a command is an action on vantage_item, and answers what changed', async () => {
    const { hub } = await seeded();
    const r = await hub.call('vantage_tool', { tool: 'vantage_item', arguments: { actions: [{ command: 'label: area=api | label: size=S' }] } });
    expect(r).toContain('2 items matched; 2 changed, 0 unchanged, 0 refused');
  });

  test('vantage_find over a kind looks first where the search index finds the words; a pattern pages through the kind and says the call for the rest', async () => {
    const { t, me, hub } = await seeded();
    for (let i = 0; i < 60; i++) await t.json('/api/v1/items', { method: 'PUT', headers: { ...me.headers, 'idempotency-key': `f${i}` }, body: JSON.stringify({ kind: 'SW', title: `Filler ${i}` }) });
    const words = await hub.call('vantage_find', { query: 'basket', in: 'SW' });
    expect(words).toContain('AUTH-2:');
    expect(words).toContain('AUTH-3:');
    expect(words).not.toContain('more items not looked through');
    const first = await hub.call('vantage_find', { query: 'bas+ket', regex: true, in: 'SW' });
    expect(first).toContain("items 1-60 of 63 in SW's order");
    expect(first).toContain('3 more items not looked through. more: vantage_find in: SW#page-2');
    const second = await hub.call('vantage_find', { query: 'bas+ket', regex: true, in: 'SW#page-2' });
    expect(second).toContain("items 61-63 of 63 in SW's order");
    expect(second).toContain('AUTH-2:');
  });
});

describe('queries on the pages', () => {
  test('the board narrows by the query in its bar, an old filter link reads as one, and a saved query opens by its link', async () => {
    const { t, me } = await seeded();
    const work = (path: string) => workPage(t, path, me.headers);
    const titles = (w: WorkView): string[] => (w.list?.source.rows ?? []).map((r) => r.title);
    const tab = await work(`/w/author?tab=work&kind=SW&view=board&query=${encodeURIComponent('label: area=web')}`);
    expect(titles(tab)).toContain('Draw the basket');
    expect(titles(tab)).not.toContain('Price the basket');
    // A kind is a clause of the query like any other (VAN-5073): an old kind link adds its clause.
    expect(tab.filter.query).toBe('label: area=web kind: author/shop-work');
    const old = await work('/w/author?tab=work&kind=SW&view=board&label=area:web');
    expect(old.filter.query).toBe('label: area=web kind: author/shop-work');
    expect(titles(old)).not.toContain('Price the basket');
    const refused = await work(`/w/author?tab=work&kind=SW&view=board&query=${encodeURIComponent('colour: red')}`);
    expect(refused.filter.error).toContain('colour is not a field a query names');
    expect(titles(refused)).toContain('Price the basket');
    await t.json('/api/v1/queries/web-work', { method: 'PUT', headers: me.headers, body: JSON.stringify({ name: 'Web work', query: 'kind: SW label: area=web' }) });
    expect((await work('/w/author?tab=work&kind=SW&view=board')).views.saved.map((q) => q.text)).toEqual(['Web work']);
    // Shared with the space, it lists for everyone who opens the space's Work tab.
    await t.json('/api/v1/queries/web-work', { method: 'PUT', headers: me.headers, body: JSON.stringify({ name: 'Web work', query: 'kind: SW label: area=web', space: 'author' }) });
    expect((await work('/w/author?tab=work&kind=SW&view=board')).views.saved.map((q) => [q.text, q.shared])).toEqual([['Web work', true]]);
    expect((await work(`/w/author?tab=work&kind=SW&view=board&query=${encodeURIComponent('label: area=web')}`)).filter.tokens.map((x) => [x.field, x.value])).toEqual([['label', 'area=web'], ['kind', 'author/shop-work']]);
    // Its page is the Work list of what it holds: its text in the bar, as its reader may see it.
    const saved = (await pageModel(t, '/queries/web-work', me.headers, 'query')).view;
    expect([saved.list?.display.view, saved.filter.query, saved.save]).toEqual(['list', 'kind: SW label: area=web', undefined]);
    expect(saved.list?.source.rows.map((r) => r.title)).toContain('Draw the basket');
    expect(saved.list?.source.rows.map((r) => r.title)).not.toContain('Price the basket');
    expect(saved.board).toContain(encodeURIComponent('saved: web-work'));
    // A link made before to its roadmap opens its timeline.
    const roadmap = (await pageModel(t, '/queries/web-work?look=roadmap', me.headers, 'query')).view;
    expect([roadmap.list?.display.view, roadmap.list?.source.mount?.timeline?.query]).toEqual(['timeline', { query: 'kind: SW label: area=web' }]);
    // Its owner changes the bar and saves the change as the query.
    const changed = (await pageModel(t, `/queries/web-work?query=${encodeURIComponent('kind: SW')}`, me.headers, 'query')).view;
    expect(changed.list?.source.rows.map((r) => r.title)).toContain('Price the basket');
    expect(changed.save).toEqual({ name: 'Web work', query: 'kind: SW', space: 'author' });
  });
});
