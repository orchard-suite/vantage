/** The read models (VAN-3123): what they fold, that one worker folds each stretch, a rebuild, two processes, a reader's own write, and the lag. */
import { describe, expect, test } from 'bun:test';
import { settleModels, testApp, type TestApp } from '../testing.ts';
import { createHubApp } from '../web/app.ts';
import { follow } from './model.ts';
import { kindCounts } from './kind-counts.ts';
import { createAgent } from '../auth/agents.ts';
import { createToken } from '../auth/tokens.ts';

const RUN = 'x-vantage-run';

/** A workspace of ada's with one kind of work, and a way to file items in it. */
async function shop(t: TestApp) {
  const ada = await t.bearer('ada', { admin: true });
  const ws = ((await t.json('/api/v1/workspaces', { headers: ada.headers })).body['workspaces'] as { slug: string }[])[0]!;
  await t.json(`/api/v1/workspaces/${ws.slug}/documents`, { method: 'POST', headers: ada.headers, body: JSON.stringify({ yaml: 'title: Shop work\nkind: { prefix: SW, name: Shop work, base: work-item }\nviews: []\n' }) });
  const file = async (title: string, headers: Record<string, string> = ada.headers): Promise<void> => {
    const r = await t.json('/api/v1/items', { method: 'PUT', headers: { 'idempotency-key': crypto.randomUUID(), ...headers }, body: JSON.stringify({ kind: 'SW', title, owner: 'ada@example.com' }) });
    expect(r.status).toBeLessThan(300);
  };
  const owned = async (headers: Record<string, string> = ada.headers): Promise<number> => ((await t.json('/api/v1/items?list=mine', { headers })).body as { owned: { total: number } }).owned.total;
  return { ada, ws, file, owned };
}

const counted = async (t: TestApp): Promise<{ kept: number; real: number }> => {
  const kept = await t.ctx.db.query<{ n: number }>("select coalesce(sum(n), 0)::int as n from kind_counts c join item_kinds k on k.id = c.kind_id where k.id = (select kind_id from key_codes where code = 'SW')");
  const real = await t.ctx.db.query<{ n: number }>("select count(*)::int as n from items i join item_kinds k on k.id = i.kind_id where k.id = (select kind_id from key_codes where code = 'SW')");
  return { kept: kept[0]!.n, real: real[0]!.n };
};

describe('counts by space and kind', () => {
  test('a fold moves each count by the items it touched, one worker folds each stretch, and a rebuild agrees', async () => {
    const t = await testApp();
    const { file } = await shop(t);
    await settleModels(t.ctx);
    for (const title of ['Cache the prices', 'Warm the cache', 'Warm the plates']) await file(title);
    // Two workers at once: one moves the bookmark and folds, the other finds it moved.
    const [a, b] = await Promise.all([follow(t.ctx.db, kindCounts), follow(t.ctx.db, kindCounts)]);
    expect([a, b].filter((n) => n > 0)).toHaveLength(1);
    expect(await counted(t)).toEqual({ kept: 3, real: 3 });
    // Folding the same stretch again changes nothing.
    const at = Number((await t.ctx.db.query<{ position: string }>("select position from feed_bookmarks where name = 'kind-counts'"))[0]!.position);
    await t.ctx.db.query("update feed_bookmarks set position = 0 where name = 'kind-counts'");
    await follow(t.ctx.db, kindCounts);
    await t.ctx.db.query("update feed_bookmarks set position = $1 where name = 'kind-counts'", [at]);
    expect(await counted(t)).toEqual({ kept: 3, real: 3 });
    // A model whose shape moved is thrown away and built again.
    await t.ctx.db.query("update feed_bookmarks set version = -1 where name = 'kind-counts'");
    await t.ctx.db.query('update kind_counts set n = 99');
    await settleModels(t.ctx);
    expect(await counted(t)).toEqual({ kept: 3, real: 3 });
  });
});

describe('the Inbox and open work', () => {
  test('two web processes give the same answer at the same moment', async () => {
    const t = await testApp();
    const { file } = await shop(t);
    const other = createHubApp({ ...t.ctx });
    const browser = { 'x-forwarded-user': 'ada', 'x-forwarded-email': 'ada@example.com' };
    const badge = async (app: { request: (path: string, init: RequestInit) => Response | Promise<Response> }): Promise<string> => /<span class="rb-badge" aria-label="(\d+) wait on you">|<nav[^>]*class="rail/.exec(await (await app.request('/library', { headers: browser })).text())?.[0] ?? '';
    const open = async (app: { request: (path: string, init: RequestInit) => Response | Promise<Response> }): Promise<number> => ((await (await app.request('/api/v1/items?list=mine', { headers: browser })).json()) as { owned: { total: number } }).owned.total;
    await file('Cache the prices');
    // A first read, with no row yet, reads the sources, and the worker builds the row.
    expect(await open(t.app)).toBe(1);
    await settleModels(t.ctx);
    expect(await open(t.app)).toBe(1);
    expect(await open(other)).toBe(1);
    expect(await badge(t.app)).toBe(await badge(other));
    // Before the worker folds a change, both show the row; after it, both show the change.
    await file('Warm the cache', (await t.bearer('ada')).headers);
    expect([await open(t.app), await open(other)]).toEqual([1, 1]);
    await settleModels(t.ctx);
    expect([await open(t.app), await open(other)]).toEqual([2, 2]);
  });

  test("a read that follows the reader's own write waits for the model to reach it", async () => {
    const t = await testApp();
    const { ada, file, owned } = await shop(t);
    await file('Cache the prices');
    await owned();
    await settleModels(t.ctx);
    expect(await owned()).toBe(1);
    // An agent's run writes; a read under another run is a moment behind, and the run's own read waits for its write.
    const agent = await createAgent(t.ctx.db, { orgId: ada.principal.orgId, userId: ada.principal.userId, name: 'beacon', client: 'claude-code', host: 'laptop' });
    const { plaintext } = await createToken(t.ctx.db, { orgId: ada.principal.orgId, userId: ada.principal.userId, kind: 'personal', name: 'beacon on laptop', agentId: agent.id });
    const run = { authorization: `Bearer ${plaintext}`, [RUN]: 'run-1' };
    await file('Warm the cache', run);
    expect(await owned({ ...run, [RUN]: 'run-2' })).toBe(1);
    const began = performance.now();
    const settled = new Promise((r) => setTimeout(r, 150)).then(() => settleModels(t.ctx));
    expect(await owned(run)).toBe(2);
    await settled;
    expect(performance.now() - began).toBeLessThan(2_500);
    // A browser carries what it wrote to its next page.
    const browser = { 'x-forwarded-user': 'ada', 'x-forwarded-email': 'ada@example.com' };
    const wrote = await t.app.request('/api/v1/items', { method: 'PUT', headers: { ...browser, origin: 'http://hub.test', 'content-type': 'application/json', 'idempotency-key': crypto.randomUUID() }, body: JSON.stringify({ kind: 'SW', title: 'Warm the plates', owner: 'ada@example.com' }) });
    const cookie = /vantage_wrote=(\d+)/.exec(wrote.headers.get('set-cookie') ?? '')?.[0];
    expect(wrote.status).toBeLessThan(300);
    expect(cookie).toBeDefined();
    expect(await owned()).toBe(2);
    expect(await owned({ ...browser, cookie: cookie! })).toBe(3);
  });

  test('a mention marks the Inbox of whom it names, and the one who wrote it waits for their own', async () => {
    const t = await testApp();
    const { ada, ws } = await shop(t);
    const bob = await t.bearer('bob');
    const wsId = (await t.ctx.db.query<{ id: string }>('select id from workspaces where slug = $1', [ws.slug]))[0]!.id;
    await t.ctx.db.query("insert into grants (id, org_id, workspace_id, subject_kind, subject_id, role) values ('g1', $1, $2, 'user', $3, 'viewer')", [ada.principal.orgId, wsId, bob.principal.userId]);
    const doc = (await t.ctx.db.query<{ slug: string }>('select slug from documents where workspace_id = $1 limit 1', [wsId]))[0]!.slug;
    for (const who of [ada, bob]) await t.json('/api/v1/items?list=mine', { headers: who.headers });
    await settleModels(t.ctx);
    const r = await t.json(`/api/v1/workspaces/${ws.slug}/documents/${doc}/comments`, { method: 'POST', headers: ada.headers, body: JSON.stringify({ text: `<@${bob.principal.userId}> can you look?` }) });
    expect(r.status).toBe(201);
    const wanted = await t.ctx.db.query<{ user_id: string; own: boolean }>('select user_id, own from desk_wanted order by own');
    expect(wanted).toEqual([{ user_id: bob.principal.userId, own: false }, { user_id: ada.principal.userId, own: true }]);
  });
});

describe('the lag', () => {
  test('each model reports how far behind the feed it is', async () => {
    const t = await testApp();
    const { ada, file } = await shop(t);
    await settleModels(t.ctx);
    await file('Cache the prices');
    const load = async () => ((await t.json('/api/v1/admin/load?hours=24', { headers: ada.headers })).body['models'] as { model: string; behind: number; seconds: number }[]);
    const before = await load();
    expect(before.map((m) => m.model)).toEqual(['notices', 'kind-counts', 'desks', 'insights', 'event-keys', 'agent-acts', 'event-tallies', 'actor-events', 'stage-entries']);
    expect(before.every((m) => m.behind > 0)).toBe(true);
    await settleModels(t.ctx);
    expect((await load()).every((m) => m.behind === 0 && m.seconds === 0)).toBe(true);
  });
});
