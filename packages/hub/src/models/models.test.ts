/** The read models (VAN-3123): a fold counts right once however many workers run it, two web processes agree, and a reader's own write is never lost from what it reads next. */
import { describe, expect, test } from 'bun:test';
import { settleModels, world, type TestApp } from '../testing.ts';
import { createHubApp } from '../web/app.ts';
import { foldPass, follow, waitFor } from './model.ts';
import { channelName } from '../db/db.ts';
import { PERSON_CHANNEL_PREFIX } from '../tracking/store.ts';
import { kindCounts } from './kind-counts.ts';
import { createAgent } from '../auth/agents.ts';
import { createToken } from '../auth/tokens.ts';

const RUN = 'x-vantage-run';
const BROWSER = { 'x-forwarded-user': 'ada', 'x-forwarded-email': 'ada@example.com' };

/** A workspace of ada's with one kind of work, that grace may read. */
const shop = world(async (t) => {
  const ada = await t.bearer('ada', { admin: true });
  const grace = await t.bearer('grace');
  const ws = ((await t.json('/api/v1/workspaces', { headers: ada.headers })).body['workspaces'] as { slug: string }[])[0]!;
  await t.json(`/api/v1/workspaces/${ws.slug}/documents`, { method: 'POST', headers: ada.headers, body: JSON.stringify({ yaml: 'title: Shop work\nkind: { prefix: SW, name: Shop work, base: work-item, parts: [SW] }\nviews: []\n' }) });
  await t.json(`/api/v1/workspaces/${ws.slug}/grants`, { method: 'POST', headers: ada.headers, body: JSON.stringify({ role: 'viewer', subjectKind: 'user', subjectId: grace.principal.userId }) });
  await settleModels(t.ctx);
  return { ada: ada.headers, adaId: ada.principal.userId, org: ada.principal.orgId, grace: grace.headers, graceId: grace.principal.userId, ws: ws.slug };
});

async function seeded() {
  const t = await shop();
  const file = async (title: string, headers: Record<string, string> = t.made.ada): Promise<void> => {
    const r = await t.json('/api/v1/items', { method: 'PUT', headers: { 'idempotency-key': crypto.randomUUID(), ...headers }, body: JSON.stringify({ kind: 'SW', title, owner: 'ada@example.com' }) });
    expect(r.status).toBeLessThan(300);
  };
  const owned = async (headers: Record<string, string> = t.made.ada): Promise<number> => ((await t.json('/api/v1/items?list=mine', { headers })).body as { owned: { total: number } }).owned.total;
  return { t, ...t.made, file, owned };
}

const counted = async (t: TestApp): Promise<{ kept: number; real: number }> => {
  const kept = await t.ctx.db.query<{ n: number }>("select coalesce(sum(n), 0)::int as n from kind_counts c join item_kinds k on k.id = c.kind_id where k.id = (select kind_id from key_codes where code = 'SW')");
  const real = await t.ctx.db.query<{ n: number }>("select count(*)::int as n from items i join item_kinds k on k.id = i.kind_id where k.id = (select kind_id from key_codes where code = 'SW')");
  return { kept: kept[0]!.n, real: real[0]!.n };
};

describe('the read models', () => {
  test('a fold pass that found nothing new still folds the next write', async () => {
    const { t, file } = await seeded();
    const pass = foldPass(t.ctx.db, [kindCounts]);
    await file('Cache the prices');
    expect(await pass()).toBeGreaterThan(0);
    // Caught up: the next pass reads the feed's end, finds it where it was, and folds nothing.
    expect(await pass()).toBe(0);
    await file('Warm the cache');
    expect(await pass()).toBeGreaterThan(0);
    expect(await counted(t)).toEqual({ kept: 2, real: 2 });
  });

  test('a fold counts each item once: two workers at once, a stretch folded again, and a model rebuilt after its shape moved', async () => {
    const { t, file } = await seeded();
    for (const title of ['Cache the prices', 'Warm the cache', 'Warm the plates']) await file(title);
    const [a, b] = await Promise.all([follow(t.ctx.db, kindCounts), follow(t.ctx.db, kindCounts)]);
    expect([a, b].filter((n) => n > 0)).toHaveLength(1);
    expect(await counted(t)).toEqual({ kept: 3, real: 3 });
    const at = Number((await t.ctx.db.query<{ position: string }>("select position from feed_bookmarks where name = 'kind-counts'"))[0]!.position);
    await t.ctx.db.query("update feed_bookmarks set position = 0 where name = 'kind-counts'");
    await follow(t.ctx.db, kindCounts);
    await t.ctx.db.query("update feed_bookmarks set position = $1 where name = 'kind-counts'", [at]);
    expect(await counted(t)).toEqual({ kept: 3, real: 3 });
    await t.ctx.db.query("update feed_bookmarks set version = -1 where name = 'kind-counts'");
    await t.ctx.db.query('update kind_counts set n = 99');
    await settleModels(t.ctx);
    expect(await counted(t)).toEqual({ kept: 3, real: 3 });
  });

  test('the kept open work counts each leaf once: a part in its own place hides its parent until the part closes, folded and rebuilt alike', async () => {
    const { t, ada, file } = await seeded();
    for (const title of ['Cache the prices', 'Warm the cache']) await file(title);
    await settleModels(t.ctx);
    const keys = (await t.ctx.db.query<{ key: string }>('select i.key from open_leaves o join items i on i.id = o.item_id order by i.created_at')).map((r) => r.key);
    const write = { 'idempotency-key': crypto.randomUUID(), ...ada };
    const part = await t.json('/api/v1/items', { method: 'PUT', headers: write, body: JSON.stringify({ kind: 'SW', title: 'Pick the cache', owner: 'ada@example.com', parent: keys[0] }) });
    expect(part.status).toBeLessThan(300);
    const leaves = async (): Promise<number> => (await t.ctx.db.query<{ n: number }>('select coalesce(sum(n), 0)::int as n from open_counts'))[0]!.n;
    const home = async (): Promise<string[]> => (await t.ctx.db.query<{ key: string }>('select i.key from open_leaves o join items i on i.id = o.item_id where o.home')).map((r) => r.key);
    await settleModels(t.ctx);
    expect([await leaves(), await home()]).toEqual([2, [keys[0]!]]);
    const partKey = (part.body as { key: string }).key;
    const moved = await t.json(`/api/v1/items/${partKey}/move`, { method: 'POST', headers: { 'idempotency-key': crypto.randomUUID(), ...ada }, body: JSON.stringify({ to: 'dropped', note: 'Not needed.' }) });
    expect(moved.status).toBeLessThan(300);
    await settleModels(t.ctx);
    expect([await leaves(), await home()]).toEqual([2, []]);
    await t.ctx.db.query("update feed_bookmarks set version = -1 where name = 'open-leaves'");
    await t.ctx.db.query('update open_counts set n = 99');
    await settleModels(t.ctx);
    expect([await leaves(), await home()]).toEqual([2, []]);
  });

  test('what a place holds, folded through parts, moves, and a part taken away, equals what is worked out from nothing', async () => {
    const { t, ada, file } = await seeded();
    for (const title of ['Cache the prices', 'Warm the cache', 'Warm the plates']) await file(title);
    await settleModels(t.ctx);
    const keys = (await t.ctx.db.query<{ key: string }>('select key from items order by created_at, number')).map((r) => r.key);
    const send = async (path: string, method: string, body: unknown): Promise<void> => {
      const r = await t.json(path, { method, headers: { 'idempotency-key': crypto.randomUUID(), ...ada }, body: JSON.stringify(body) });
      expect([path, r.status < 300 ? 'ok' : r.body]).toEqual([path, 'ok']);
    };
    const kept = async (): Promise<unknown> => [
      await t.ctx.db.query('select workspace_id, place, kind_id, n, changed from place_open where n <> 0 order by 1, 2, 3'),
      await t.ctx.db.query('select workspace_id, place, kind_id, hour, top, leaf, n from place_shipped where n <> 0 order by 1, 2, 3, 4, 5, 6'),
    ];
    const agrees = async (): Promise<{ open: number; shipped: number }> => {
      await settleModels(t.ctx);
      const folded = await kept();
      await t.ctx.db.query("update feed_bookmarks set version = -1 where name = 'place-work'");
      await t.ctx.db.query('update place_open set n = 99');
      await settleModels(t.ctx);
      expect(folded).toEqual(await kept());
      return (await t.ctx.db.query<{ open: number; shipped: number }>('select (select coalesce(sum(n), 0)::int from place_open) as open, (select coalesce(sum(n) filter (where leaf), 0)::int from place_shipped) as shipped'))[0]!;
    };
    expect(await agrees()).toEqual({ open: 3, shipped: 0 });
    await send(`/api/v1/items/${keys[2]}/links`, 'POST', { rel: 'part-of', target: keys[1] });
    for (const key of [keys[1], keys[0]]) await send(`/api/v1/items/${key}/move`, 'POST', { to: 'done', note: 'Shipped.' });
    // The second still has a part under it, so only the first is work with nothing under it.
    expect(await agrees()).toEqual({ open: 1, shipped: 1 });
    await send(`/api/v1/items/${keys[2]}/links`, 'POST', { rel: 'part-of', target: keys[1], remove: true });
    expect(await agrees()).toEqual({ open: 1, shipped: 2 });
  });

  test('two web processes give the same open work at the same moment, before and after the worker folds a change', async () => {
    const { t, file } = await seeded();
    const other = createHubApp({ ...t.ctx });
    const open = async (app: { request: (path: string, init: RequestInit) => Response | Promise<Response> }): Promise<number> => ((await (await app.request('/api/v1/items?list=mine', { headers: BROWSER })).json()) as { owned: { total: number } }).owned.total;
    await file('Cache the prices');
    // A first read, with no row yet, reads the sources.
    expect(await open(t.app)).toBe(1);
    await settleModels(t.ctx);
    expect([await open(t.app), await open(other)]).toEqual([1, 1]);
    await file('Warm the cache');
    expect([await open(t.app), await open(other)]).toEqual([1, 1]);
    await settleModels(t.ctx);
    expect([await open(t.app), await open(other)]).toEqual([2, 2]);
  });

  test("a read that follows the reader's own write sees it: an agent's run waits for the fold, and a browser's page reads the row as kept, and is told when it is built", async () => {
    const { t, ada, adaId, org, file, owned } = await seeded();
    await file('Cache the prices');
    await owned();
    await settleModels(t.ctx);
    const agent = await createAgent(t.ctx.db, { orgId: org, userId: adaId, name: 'beacon', client: 'claude-code', host: 'laptop' });
    const { plaintext } = await createToken(t.ctx.db, { orgId: org, userId: adaId, kind: 'personal', name: 'beacon on laptop', agentId: agent.id });
    const run = { authorization: `Bearer ${plaintext}`, [RUN]: 'run-1' };
    await file('Warm the cache', run);
    expect(await owned({ ...run, [RUN]: 'run-2' })).toBe(1);
    const own = owned(run);
    await settleModels(t.ctx);
    expect(await own).toBe(2);
    const wrote = await t.app.request('/api/v1/items', { method: 'PUT', headers: { ...BROWSER, origin: 'http://hub.test', 'content-type': 'application/json', 'idempotency-key': crypto.randomUUID() }, body: JSON.stringify({ kind: 'SW', title: 'Warm the plates', owner: 'ada@example.com' }) });
    expect(wrote.status).toBeLessThan(300);
    const cookie = /vantage_wrote=(\d+)/.exec(wrote.headers.get('set-cookie') ?? '')?.[0];
    expect(await owned(ada)).toBe(2);
    // A page never makes its reader wait on a whole build in its request: it reads the row as kept, and hears when a worker built it.
    const page = { ...BROWSER, cookie: cookie! };
    expect(await owned(page)).toBe(2);
    const told: string[] = [];
    const stop = await t.ctx.db.listen(channelName(PERSON_CHANNEL_PREFIX, adaId), (words) => void told.push(words));
    await t.ctx.db.query('update feed_bookmarks set position = $1 where name = $2', [(await t.ctx.db.query<{ p: string }>('select last_value as p from item_events_position_seq'))[0]!.p, 'notices']);
    await settleModels(t.ctx);
    expect(await owned(page)).toBe(3);
    await waitFor(async () => told.length > 0);
    expect(told).toEqual(['{"items":true}']);
    await stop();
  });

  test('a mention marks the Inbox of whom it names, and the one who wrote it waits for their own', async () => {
    const { t, ada, adaId, grace, graceId, ws } = await seeded();
    const doc = (await t.ctx.db.query<{ slug: string }>('select d.slug from documents d join workspaces w on w.id = d.workspace_id where w.slug = $1 limit 1', [ws]))[0]!.slug;
    for (const who of [ada, grace]) await t.json('/api/v1/items?list=mine', { headers: who });
    await settleModels(t.ctx);
    expect((await t.json(`/api/v1/workspaces/${ws}/documents/${doc}/comments`, { method: 'POST', headers: ada, body: JSON.stringify({ text: `<@${graceId}> can you look?` }) })).status).toBe(201);
    expect(await t.ctx.db.query('select user_id, own from desk_wanted order by own')).toEqual([{ user_id: graceId, own: false }, { user_id: adaId, own: true }]);
  });
});
