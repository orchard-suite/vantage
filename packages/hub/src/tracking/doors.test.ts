import { describe, expect, test } from 'bun:test';
import { person } from '../mcp/testing.ts';
import { itemPage, world } from '../testing.ts';
import { put } from './write.ts';
import type { Principal } from '../auth/principal.ts';

const KIND = `title: Shop work
kind:
  prefix: SW
  name: Shop work
  base: work-item
  labels:
    - { name: area, type: choice, choices: [api, web] }
  parts: [SW]
views: []
`;

const base = world(async (t) => {
  const me = await t.bearer('author');
  const hub = await person(t, me.headers);
  const saved = await hub.call('vantage_write', { writes: [{ address: '~/shop-work', text: KIND }] });
  expect(saved).toContain('saved');
  return { me };
});

async function seeded() {
  const t = await base();
  const { me } = t.made;
  const hub = await person(t, me.headers);
  return { t, me, hub };
}

const ITEM = `---
title: Cache the price list
owner: none
labels:
  area: api
---

Checkout reads prices from one cache.

## Done when

The price list answers from the cache.
`;

describe('items through the doors', () => {
  test('an agent makes an item by writing at a kind, reads its card, patches its body, and lists the kind', async () => {
    const { hub } = await seeded();
    expect(await hub.call('vantage_write', { writes: [{ address: 'SW', text: ITEM }] })).toContain('created [AUTH-1 (Cache the price list)](');
    const card = await hub.call('vantage_read', { addresses: ['AUTH-1'] });
    expect(card).toContain('state: open (Open, not started');
    expect(card).toContain('start → doing');
    expect(card).toContain('The price list answers from the cache.');
    expect(await hub.call('vantage_patch', { edits: [{ address: 'AUTH-1', old: 'answers from the cache', new: 'answers from the cache in under 50 ms' }] })).toBe('saved AUTH-1 (body) http://hub.test/w/author/work/AUTH-1');
    const refused = (await hub.attempt('vantage_patch', { edits: [{ address: 'AUTH-1', old: 'state: open (Open', new: 'state: done (Open' }] })).text;
    expect(refused).toContain('a state changes by a move');
    const outline = await hub.call('vantage_outline', { address: 'SW' });
    expect(outline).toContain('author/work/shop-work: Shop work  1 item');
    expect(outline).toContain('open (not-started) 1');
    expect(outline).toContain('[AUTH-1 (Cache the price list)](http://hub.test/w/author/work/AUTH-1)  open');
    expect(await hub.call('vantage_find', { query: '50 ms', in: 'SW' })).toContain('AUTH-1:');
  });

  test('an agent working by itself files no work item: a run that holds an order or runs in the background is refused, with the way to propose (VAN-3201)', async () => {
    const { t, me } = await seeded();
    const p = { ...me.principal, surface: 'mcp' as const };
    const refused = async (as: Principal, key: string) => {
      const err = await put(t.ctx, as, { kind: 'SW', title: 'Cache the price list' }, key).then(() => undefined, (e: Error) => e.message);
      expect(err).toContain('an agent working by itself files no work item');
    };
    await refused({ ...p, run: 'job-1', background: { kind: 'delegation', ref: '1' } }, 'b1');
    // Refused before its title is weighed: a better title would be refused the same, so no turn goes to rewriting it.
    const unfit = await put(t.ctx, { ...p, run: 'job-1', background: { kind: 'delegation', ref: '1' } }, { kind: 'SW', title: `SW-12 ${'waits on the price list '.repeat(5)}` }, 'b2').then(() => '', (e: Error) => e.message);
    expect(unfit).toContain('an agent working by itself files no work item');
    await t.ctx.db.query(`insert into runs (org_id, id, user_id, started_at, last_at, events, handout) values ($1, 'order-1', $2, now(), now(), 0, '{"words":"Build the price cache"}')`, [p.orgId, p.userId]);
    await refused({ ...p, run: 'order-1' }, 'o1');
    // The same agent in a conversation its person opened files on their word.
    expect((await put(t.ctx, { ...p, run: 'talk-1' }, { kind: 'SW', title: 'Cache the price list' }, 's1')).line).toContain('created');
  });

  test("an agent adds a task to its person's own list at ~/work/<list>, with who and from; a key under a list reads; an item written at the list's own document is a new item on it (VAN-3201)", async () => {
    const { hub } = await seeded();
    if (!(await hub.attempt('vantage_outline', { address: '~/work/tasks' })).text.includes('Tasks')) await hub.call('vantage_write', { writes: [{ address: '~/tasks', text: 'title: Tasks\nkind: { name: Tasks, base: task }\nviews: []\n' }] });
    const task = '---\ntitle: Send the supplier the new price list\nlabels:\n  who: Cy\n  from: the Monday call\n---\n';
    const made = await hub.call('vantage_write', { writes: [{ address: '~/work/tasks', text: task }] });
    const key = /created \[([A-Z]+-\d+) /.exec(made)![1]!;
    const space = /w\/([^/]+)\/work\//.exec(made)![1]!;
    expect(await hub.call('vantage_read', { addresses: [`${space}/work/${key}`] })).toContain('who: Cy');
    expect(await hub.call('vantage_write', { writes: [{ address: '~/tasks', text: task }] })).toMatch(new RegExp(`created \\[[A-Z]+-\\d+ .*w/${space}/work/`));
  });

  test('vantage_item moves, holds, and notes in one call, each landing alone; a move named by its label or kind of state is the one open move it fits', async () => {
    const { hub } = await seeded();
    await hub.call('vantage_write', { writes: [{ address: 'SW', text: ITEM }] });
    const r = await hub.call('vantage_tool', { tool: 'vantage_item', arguments: { actions: [{ item: 'AUTH-1', move: 'start' }, { item: 'AUTH-1', hold: 'me' }, { item: 'AUTH-1', move: 'complete' }, { item: 'AUTH-1', note: 'Cached behind the API.' }] } });
    expect(r.split('\n')).toEqual(['[AUTH-1 (Cache the price list)](http://hub.test/w/author/work/AUTH-1) moved open → doing (start); you hold it while you work it', 'unchanged: you already hold AUTH-1', 'AUTH-1 moved doing → done (finish), done, attested', 'noted on AUTH-1']);
    const refusal = (await hub.attempt('vantage_tool', { tool: 'vantage_item', arguments: { actions: [{ item: 'AUTH-1', move: 'review' }] } })).text;
    expect(refusal).toContain('draws no move from done to review');
    expect(refusal).toContain('reopen → doing (needs note)');
    expect(await hub.call('vantage_read', { addresses: ['AUTH-1#history'] })).toContain('marked it done');
    // Its fields change in an action of their own, as put changes them; a label it does not name stays.
    await hub.call('vantage_tool', { tool: 'vantage_item', arguments: { actions: [{ item: 'AUTH-1', title: 'The price list answers from one cache', owner: 'me' }, { item: 'AUTH-1', label: { area: 'web' } }] } });
    const card = await hub.call('vantage_read', { addresses: ['AUTH-1#card'] });
    expect(card).toContain('title: The price list answers from one cache');
    expect(card).toContain('area: web');
    expect(card).not.toContain('owner: none');
    expect((await hub.attempt('vantage_tool', { tool: 'vantage_item', arguments: { actions: [{ item: 'AUTH-1', title: 'Another', move: 'doing' }] } })).text).toContain('goes in its own action, apart from move');
  });

  test('over HTTP a write needs a key, a put by the owner\'s own key lands once, and the feed carries on from a bookmark', async () => {
    const { t, me } = await seeded();
    const h = { ...me.headers };
    const noKey = await t.json('/api/v1/items', { method: 'PUT', headers: h, body: JSON.stringify({ kind: 'SW', ref: 'forms/1842', title: 'From a module' }) });
    expect(noKey.status).toBe(400);
    const first = await t.json('/api/v1/items', { method: 'PUT', headers: { ...h, 'idempotency-key': 'a1' }, body: JSON.stringify({ kind: 'SW', ref: 'forms/1842', title: 'From a module' }) });
    expect(first.status).toBe(201);
    expect(first.body['key']).toBe('AUTH-1');
    const again = await t.json('/api/v1/items', { method: 'PUT', headers: { ...h, 'idempotency-key': 'a1' }, body: JSON.stringify({ kind: 'SW', ref: 'forms/1842', title: 'From a module' }) });
    expect(again.body).toEqual({ status: 'repeat', key: 'AUTH-1', line: first.body['line'] });
    const byOwnKey = await t.json(`/api/v1/items/${encodeURIComponent('SW:forms/1842')}`, { headers: h });
    expect((byOwnKey.body['card'] as { key: string }).key).toBe('AUTH-1');
    const moved = await t.json(`/api/v1/items/AUTH-1/move`, { method: 'POST', headers: { ...h, 'idempotency-key': 'a2' }, body: JSON.stringify({ to: 'done' }) });
    expect(moved.status).toBe(409);
    const batch = await t.json('/api/v1/items/batch', { method: 'POST', headers: h, body: JSON.stringify({ actions: [{ verb: 'move', item: 'AUTH-1', to: 'doing', key: 'b1' }, { verb: 'note', item: 'AUTH-1', text: 'on it', key: 'b2' }, { verb: 'move', item: 'AUTH-1', to: 'nowhere', key: 'b3' }] }) });
    expect((batch.body['results'] as { status: string }[]).map((r) => r.status)).toEqual(['done', 'done', 'refused']);
    const feed = await t.json('/api/v1/changes?limit=2', { headers: h });
    expect((feed.body['changes'] as { type: string }[]).map((c) => c.type)).toEqual(['created', 'moved']);
    const rest = await t.json(`/api/v1/changes?after=${feed.body['next']}`, { headers: h });
    expect((rest.body['changes'] as { type: string }[]).map((c) => c.type)).toEqual(['held', 'noted']);
    const counts = await t.json('/api/v1/items?count=state', { headers: h });
    expect(counts.body['counts']).toEqual({ doing: 1 });
  });

  test('over HTTP the nine verbs carry the agent work: claim and renew are holds, ask is a question on a move, finish is a release, the queue is a find, a roadmap is a put', async () => {
    const { t, me } = await seeded();
    const send = (path: string, method: string, key: string, body: unknown) => t.json(path, { method, headers: { ...me.headers, 'idempotency-key': key }, body: JSON.stringify(body) });
    await send('/api/v1/items', 'PUT', 'p1', { kind: 'SW', title: 'Cache the price list', owner: 'me', delegate: true });
    await send('/api/v1/items', 'PUT', 'p2', { kind: 'SW', title: 'Kept by its owner', owner: 'me' });
    expect((await t.json('/api/v1/items?list=queue', { headers: me.headers })).body['cards']).toEqual([expect.objectContaining({ key: 'AUTH-1' })]);
    expect((await send('/api/v1/items/AUTH-1/hold', 'POST', 'c1', { claim: 30 })).body['line']).toBe('AUTH-1 is claimed by you for 30 minutes; any call you make on it renews the claim; note only what a teammate needs (guide#notes-on-an-item)');
    expect((await send('/api/v1/items/AUTH-1/hold', 'POST', 'c2', { renew: true })).body['line']).toBe('AUTH-1 is claimed by you for 20 more minutes');
    await send('/api/v1/items/AUTH-1/move', 'POST', 'm1', { to: 'doing' });
    expect((await send('/api/v1/items/AUTH-1/move', 'POST', 'a1', { ask: 'Which region holds the cache?', header: 'A question', why: 'The work waits on it.', words: true })).body['line']).toBe('AUTH-1 asks a person; it stays in doing and waits on their answer');
    expect((await send('/api/v1/items/AUTH-1/answer', 'POST', 'a2', { text: 'Central US.' })).body['line']).toBe('AUTH-1 answered; it stays in doing');
    const done = await send('/api/v1/items/AUTH-1/release', 'POST', 'f1', { move: 'done', run: { summary: 'Cached it.', proof: ['commit abc1234'], handoff: 'Watch the miss rate.' } });
    expect(done.body['line']).toBe('AUTH-1 run recorded, moved doing → done, and released');
    const roadmap = await t.app.request('/api/v1/items/roadmap?kind=SW&dryRun=true', { method: 'PUT', headers: { ...me.headers, 'content-type': 'text/markdown' }, body: '## Now\n\n- Warm the cache on deploy\n' });
    expect(((await roadmap.json()) as { lines: string[] }).lines.join('\n')).toContain('Warm the cache on deploy');
  });

  test('get and find answer only the fields asked for, and get answers an item the caller holds as unchanged', async () => {
    const { t, me } = await seeded();
    await t.json('/api/v1/items', { method: 'PUT', headers: { ...me.headers, 'idempotency-key': 'p1' }, body: JSON.stringify({ kind: 'SW', title: 'Cache the price list', labels: { area: 'api' } }) });
    expect((await t.json('/api/v1/items/AUTH-1?fields=title,state', { headers: me.headers })).body).toEqual({ card: { key: 'AUTH-1', title: 'Cache the price list', state: 'open' } });
    expect((await t.json('/api/v1/items?kind=SW&fields=state', { headers: me.headers })).body['rows']).toEqual([{ key: 'AUTH-1', state: 'open' }]);
    const many = await t.json('/api/v1/items?keys=AUTH-1&fields=labels', { headers: me.headers });
    expect(many.body['items']).toEqual([{ card: { key: 'AUTH-1', labels: { area: 'api' } } }]);
    const version = ((await t.json('/api/v1/items/AUTH-1', { headers: me.headers })).body['card'] as { version: number }).version;
    expect((await t.json(`/api/v1/items?keys=AUTH-1&held=AUTH-1@${version}`, { headers: me.headers })).body['items']).toEqual([{ key: 'AUTH-1', unchanged: version }]);
    const bad = await t.json('/api/v1/items?kind=SW&fields=colour', { headers: me.headers });
    expect(bad.status).toBe(400);
  });

  test('put changes a body by edits, never the whole body, and an edit that does not match once saves nothing', async () => {
    const { t, me, hub } = await seeded();
    await hub.call('vantage_write', { writes: [{ address: 'SW', text: ITEM }] });
    const put = (key: string, body: unknown) => t.json('/api/v1/items', { method: 'PUT', headers: { ...me.headers, 'idempotency-key': key }, body: JSON.stringify(body) });
    expect((await put('e1', { item: 'AUTH-1', edits: [{ old: 'from the cache', new: 'from the cache in under 50 ms' }] })).body['line']).toBe('saved AUTH-1 (body)');
    expect((await t.json('/api/v1/items/AUTH-1?fields=body', { headers: me.headers })).body['body']).toContain('The price list answers from the cache in under 50 ms.');
    expect((await put('e2', { item: 'AUTH-1', edits: [{ old: 'not in the body', new: 'x' }] })).status).toBe(400);
    expect((await put('e3', { item: 'AUTH-1', body: 'whole', edits: [{ old: 'The', new: 'A' }] })).status).toBe(400);
  });

  test('an item page offers only the moves open to the reader, and a stranger finds no page', async () => {
    const { t, me, hub } = await seeded();
    await hub.call('vantage_write', { writes: [{ address: 'SW', text: ITEM }] });
    const ws = ((await t.json('/api/v1/workspaces', { headers: me.headers })).body['workspaces'] as { slug: string }[])[0]!.slug;
    const item = await itemPage(t, `/w/${ws}/work/AUTH-1`, me.headers);
    const moves = item.state.moves.map((o) => [o.to, o.label]);
    expect(moves).toContainEqual(['doing', 'Start, to Doing']);
    expect(moves).toContainEqual(['dropped', 'Drop, to Dropped']);
    expect(moves.map(([, l]) => l)).not.toContain('Finish, to Done');
    const stranger = await t.bearer('stranger');
    expect((await t.app.request(`/w/${ws}/work/AUTH-1`, { headers: stranger.headers })).status).toBe(404);
  });
  test('a patch judges the lines only the hub sets against the copy it read, so a forecast that moved since does not refuse it', async () => {
    const { t: app, hub } = await seeded();
    await hub.call('vantage_write', { writes: [{ address: 'SW', text: ITEM }] });
    const { commitItem, itemThing } = await import('../text/items.ts');
    const p = (await app.bearer('author')).principal;
    const now = (await itemThing(app.ctx, p, 'AUTH-1')).text;
    // The copy read held a forecast that has moved since, and how often it was carried; the edit touches only the title.
    const read = now.replace('\nmoves:', '\ncarried: carried once, unfinished when its sprint ended\nforecast: 50% by 2026-12-04, 85% by 2026-12-09; from 9 cycle times of all work\nmoves:');
    const edited = read.replace('title: Cache the price list', 'title: Cache the price list for a day');
    expect((await commitItem(app.ctx, p, { create: false, key: 'AUTH-1' }, edited, undefined, read)).status).toBe('saved');
    // A line the caller changed is still refused.
    const forged = edited.replace('85% by 2026-12-09', '85% by 2026-12-05');
    await expect(commitItem(app.ctx, p, { create: false, key: 'AUTH-1' }, forged, undefined, edited)).rejects.toThrow('forecast is not written');
  });
});
