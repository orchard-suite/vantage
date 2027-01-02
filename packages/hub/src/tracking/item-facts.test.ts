/** Kept item facts (VAN-3123 point 1): they equal facts worked out from nothing after writers at once, a save sees its own at once, an older result never lands on a newer one, and a save never waits on another item's row. */
import { describe, expect, test } from 'bun:test';
import type { AppContext } from '../context.ts';
import type { Db } from '../db/db.ts';
import type { Principal } from '../auth/principal.ts';
import { connectPostgres } from '../db/postgres.ts';
import { migrate } from '../db/migrate.ts';
import { silentLogger } from '../log.ts';
import { settleModels, testUser, world } from '../testing.ts';
import { personalWorkspace } from '../text/workspace-at.ts';
import { saveDocument } from '../documents/save.ts';
import { listsFor } from './projects.ts';
import { link, move, note, put } from './write.ts';
import { startItem } from './start.ts';
import { follow } from '../models/model.ts';
import { factsPass, itemFacts, savedFacts, workOut } from './item-facts.ts';
import { READINESS, READINESS_RULE } from './facts.ts';
import { find } from './read.ts';
import { newWork, within } from '../load/work.ts';

const SHOP = 'title: Shop work\nkind: { prefix: SW, name: Shop work, base: work-item, parts: [SW] }\nviews: []\n';

const shop = world(async (t) => {
  const ada = await t.bearer('ada');
  const own = ((await t.json('/api/v1/workspaces', { headers: ada.headers })).body['workspaces'] as { id: string; slug: string; kind: string }[]).find((w) => w.kind === 'personal')!;
  await listsFor(t.ctx, own.id);
  expect((await t.json(`/api/v1/workspaces/${own.slug}/documents`, { method: 'POST', headers: ada.headers, body: JSON.stringify({ yaml: SHOP }) })).status).toBe(201);
  await settleModels(t.ctx);
  return { ada: ada.headers, p: ada.principal, own: own.slug };
});

/** Every kept row, and every row worked out again from nothing, without the positions they were worked out at. */
async function keptAndFresh(db: Db): Promise<{ kept: unknown[]; fresh: unknown[] }> {
  const read = async (): Promise<unknown[]> =>
    Promise.all([
      db.query('select item_id, org_id, scope, program, held, ready, due_at, workspace_id, horizon from item_facts order by item_id'),
      db.query('select item_id, part, org_id, scope, program from item_parts order by item_id, part'),
      db.query('select item_id, above_id, depth from item_above order by item_id, above_id'),
      db.query('select item_id, thing, ref from item_fact_reads order by item_id, thing, ref'),
    ]);
  const kept = await read();
  await db.transaction((tx) => itemFacts.rebuild(tx, 0));
  return { kept, fresh: await read() };
}

/** A save as a request makes it: the write, then its kept facts before it answers. */
async function saved<T>(db: Db, write: () => Promise<T>): Promise<T> {
  const work = newWork('test', 'people', 'person:test', 'people');
  const out = await within(work, write);
  if (work.items) await savedFacts(db, work.items);
  return out;
}

/** The writers: a tree of shop work under two tops, an order that holds one top, and writers that move, close, reopen, and open and close the order. */
async function writers(ctx: AppContext, p: Principal, own: string, rounds: number): Promise<void> {
  let n = 0;
  const k = () => `k${n++}`;
  const item = async (title: string, type = 'story') => (await put(ctx, p, { kind: 'SW', title, owner: 'me', labels: { type } }, k())).key;
  const [a, b] = [await item('Cache the prices'), await item('Warm the plates')];
  const parts: string[] = [];
  for (let i = 0; i < 6; i++) parts.push(await item(`Part ${i}`, i === 5 ? 'task' : 'story'));
  for (const [i, part] of parts.entries()) await link(ctx, p, part, { rel: 'part-of', target: i % 2 ? a : b }, k());
  await link(ctx, p, parts[5]!, { rel: 'part-of', target: parts[0]! }, k());
  await startItem(ctx, p, a, true, k(), 'Ship the price cache');
  const db = ctx.db;
  const lanes = [
    async () => {
      for (let r = 0; r < rounds; r++) {
        await saved(db, () => link(ctx, p, parts[0]!, { rel: 'part-of', target: r % 2 ? b : a, remove: false }, k()));
        await saved(db, () => link(ctx, p, parts[0]!, { rel: 'part-of', target: r % 2 ? a : b, remove: true }, k()));
      }
    },
    async () => {
      for (let r = 0; r < rounds; r++) {
        await saved(db, () => move(ctx, p, parts[1]!, { to: 'done', note: 'shipped' }, k()));
        await saved(db, () => move(ctx, p, parts[1]!, { to: 'doing', note: 'one more pass' }, k()));
      }
    },
    async () => {
      for (let r = 0; r < rounds; r++) {
        await saved(db, () => link(ctx, p, a, { rel: 'waits-on', target: b, remove: r % 2 === 1 }, k()));
        await saved(db, () => link(ctx, p, parts[2]!, { rel: 'waits-on', target: parts[3]!, remove: r % 2 === 1 }, k()));
      }
    },
    async () => {
      for (let r = 0; r < rounds * 4; r++) await follow(db, itemFacts);
    },
  ];
  await Promise.all(lanes.map((l) => l()));
}

describe('kept item facts', () => {
  test('after saves that move, close, reopen, link, and hold started work, the kept rows equal rows worked out from nothing', async () => {
    const t = await shop();
    const ada = t.made.p;
    await writers(t.ctx, ada, t.made.own, 3);
    await settleModels(t.ctx);
    const { kept, fresh } = await keptAndFresh(t.ctx.db);
    expect(kept).toEqual(fresh);
    expect((kept[0] as unknown[]).length).toBeGreaterThan(7);
    // A list narrowed to where items stand, across the organization or in one space, finds the items the rule finds.
    const space = (await t.ctx.db.query<{ id: string }>('select id from workspaces where slug = $1', [t.made.own]))[0]!.id;
    const byRule = (spaces: string[]): Promise<string[][]> =>
      Promise.all(READINESS.map(async (r) => (await t.ctx.db.query<{ key: string }>(`select i.key from items i join item_kinds k on k.id = i.kind_id where i.org_id = $1 and ${READINESS_RULE} = $2 and ($3::text[] = '{}' or i.workspace_id = any($3::text[])) order by i.key`, [ada.orgId, r, spaces])).map((x) => x.key)));
    const byFacts = (spaces: string[]): Promise<string[][]> =>
      Promise.all(READINESS.map(async (r) => (await find(t.ctx, ada, { readiness: [r], ...(spaces.length ? { workspaces: spaces } : {}), limit: 100 })).rows.map((x) => x.key).sort()));
    expect(await byFacts([])).toEqual(await byRule([]));
    expect(await byFacts([space])).toEqual(await byRule([space]));
    expect((await byRule([space])).flat().length).toBeGreaterThan(7);
  });

  test('a save sees its own change at once, before the pass, and an older result never replaces a newer one', async () => {
    const t = await shop();
    const ada = t.made.p;
    const [a, b] = [(await put(t.ctx, ada, { kind: 'SW', title: 'Cache the prices', owner: 'me' }, 'a')).key, (await put(t.ctx, ada, { kind: 'SW', title: 'Warm the cache', owner: 'me' }, 'b')).key];
    await settleModels(t.ctx);
    const id = async (key: string) => (await t.ctx.db.query<{ id: string }>('select id from items where key = $1', [key]))[0]!.id;
    const [aId, bId] = [await id(a), await id(b)];
    const above = async () => (await t.ctx.db.query<{ above_id: string }>('select above_id from item_above where item_id = $1', [bId])).map((r) => r.above_id);
    // Through the hub's door, so the request works its facts out before it answers.
    expect((await t.json(`/api/v1/items/${b}/links`, { method: 'POST', headers: { ...t.made.ada, 'idempotency-key': 'l1' }, body: JSON.stringify({ rel: 'part-of', target: a }) })).status).toBeLessThan(300);
    expect(await above()).toEqual([aId]);
    const at = Number((await t.ctx.db.query<{ position: string }>('select position from item_facts where item_id = $1', [bId]))[0]!.position);
    await t.ctx.db.query('delete from item_above where item_id = $1', [bId]);
    // A save of an older event, or of the same one, loses to what is kept; the pass wins a tie.
    expect(await workOut(t.ctx.db, [bId], at - 1, 'save')).toEqual([]);
    expect(await workOut(t.ctx.db, [bId], at, 'save')).toEqual([]);
    expect(await above()).toEqual([]);
    expect(await workOut(t.ctx.db, [bId], at, 'pass')).toEqual([bId]);
    expect(await above()).toEqual([aId]);
    expect(await workOut(t.ctx.db, [bId], at - 1, 'pass')).toEqual([]);
  });

  test('a save that waits for a row the pass is adding holds no row the pass still needs, so neither loses a deadlock', async () => {
    const t = await shop();
    const { db } = t.ctx;
    const keys = [(await put(t.ctx, t.made.p, { kind: 'SW', title: 'Cache the prices', owner: 'me' }, 'a')).key, (await put(t.ctx, t.made.p, { kind: 'SW', title: 'Warm the cache', owner: 'me' }, 'b')).key];
    await settleModels(t.ctx);
    const ids = (await db.query<{ id: string }>('select id from items where key = any($1::text[]) order by id', [keys])).map((r) => r.id) as [string, string];
    await db.query('delete from item_facts where item_id = $1', [ids[0]]);
    const at = Number((await db.query<{ position: string }>('select position from item_facts where item_id = $1', [ids[1]]))[0]!.position) + 1;
    let save: Promise<string[]> | undefined;
    await db.transaction(async (tx) => {
      expect(await workOut(tx, [ids[0]], at, 'pass')).toEqual([ids[0]]);
      save = workOut(db, ids, at, 'save');
      // Each look is a transaction of its own: one never sees the wait change, and a plain read may queue behind the save.
      while (!(await db.transaction((look) => look.query("select 1 from pg_stat_activity where datname = current_database() and wait_event_type = 'Lock'"))).length);
      expect(await workOut(tx, [ids[1]], at, 'pass')).toEqual([ids[1]]);
    });
    expect(await save).toEqual([ids[1]]);
  });

  test('a day come, a kind changed, and a row deleted reach the facts that read them with no event on the feed', async () => {
    const t = await shop();
    const ada = t.made.p;
    const later = (await put(t.ctx, ada, { kind: 'SW', title: 'Start the sale', owner: 'me', labels: { start: '2999-01-01' } }, 'a')).key;
    // Filed long ago, so no part's clock (item-parts.ts) comes before the day it starts.
    await t.ctx.db.query("update item_rows set created_at = '2000-01-01', state_since = '2000-01-01', active_at = '2000-01-01' where key = $1", [later]);
    await settleModels(t.ctx);
    const row = async () => (await t.ctx.db.query<{ ready: string; due_at: Date | null }>('select f.ready, f.due_at from item_facts f join items i on i.id = f.item_id where i.key = $1', [later]))[0]!;
    expect((await row()).ready).toBe('blocked');
    expect((await row()).due_at?.toISOString().slice(0, 10)).toBe('2999-01-01');
    // The day it starts comes: a clock no event names.
    await t.ctx.db.query("update item_facts set due_at = now() - interval '1 second' where item_id = (select id from items where key = $1)", [later]);
    await t.ctx.db.query("update item_rows set labels = labels - 'start' where key = $1", [later]);
    expect((await factsPass(t.ctx.db)).rows).toBeGreaterThan(0);
    expect(await row()).toEqual({ ready: 'ready', due_at: null });
    // A kind's change leaves a mark, and the pass reads it.
    await t.ctx.db.query("update item_rows set labels = labels || '{\"start\": \"2999-01-01\"}' where key = $1", [later]);
    await t.ctx.db.query("update item_kinds set definition = definition || '{}'::jsonb || jsonb_build_object('touched', true) where id = (select kind_id from items where key = $1)", [later]);
    expect((await t.ctx.db.query('select thing from item_fact_marks')).map((m) => (m as { thing: string }).thing)).toContain('kind');
    await factsPass(t.ctx.db);
    expect((await row()).ready).toBe('blocked');
    expect(await t.ctx.db.query('select 1 from item_fact_marks')).toEqual([]);
    // A mark that reaches more rows than one pass takes leaves the rest to the next, and loses none.
    const more = [];
    for (const n of ['b', 'c', 'd']) more.push((await put(t.ctx, ada, { kind: 'SW', title: `Sweep ${n}`, owner: 'me' }, n)).key);
    await settleModels(t.ctx);
    await t.ctx.db.query("update item_facts set ready = 'stale'");
    await t.ctx.db.query("update item_kinds set definition = definition || jsonb_build_object('touched', 2) where id = (select kind_id from items where key = $1)", [later]);
    const first = await factsPass(t.ctx.db, 1);
    expect(first).toMatchObject({ rows: 1, more: true });
    let passes = 1;
    while ((await factsPass(t.ctx.db, 1)).more) passes++;
    expect(passes).toBeGreaterThanOrEqual(more.length);
    expect(await t.ctx.db.query("select f.item_id from item_facts f join items i on i.id = f.item_id where f.ready = 'stale' and i.kind_id = (select kind_id from items where key = $1)", [later])).toEqual([]);
    // An item's row deleted takes its facts with it, with no key to cascade.
    await t.ctx.db.transaction(async (tx) => {
      const [{ id }] = (await tx.query<{ id: string }>('select id from item_rows where key = $1', [later])) as [{ id: string }];
      await tx.query('delete from item_events where item_id = $1', [id]);
      await tx.query('delete from item_rows where id = $1', [id]);
    });
    await factsPass(t.ctx.db);
    const { kept, fresh } = await keptAndFresh(t.ctx.db);
    expect(kept).toEqual(fresh);
  });
});

const url = process.env['VANTAGE_TEST_DATABASE_URL'];

describe.if(Boolean(url))('kept item facts on a real Postgres', () => {
  async function onPostgres() {
    const base = (await shop()).ctx;
    const db = connectPostgres(url!, silentLogger, { max: 12 });
    await db.exec('drop schema public cascade; create schema public;');
    await migrate(db, silentLogger);
    const ctx = { ...base, db, dbRead: db };
    const me = (await testUser(ctx, 'author')).principal;
    const ws = await personalWorkspace(ctx, me, 'author');
    await listsFor(ctx, ws.id);
    await saveDocument(ctx, { orgId: me.orgId, workspaceId: ws.id, yaml: SHOP, authorUserId: me.userId, who: me.userId, surface: 'api' });
    await settleModels(ctx);
    return { db, ctx, me, ws };
  }

  test('with writers on several connections at once, the kept rows equal rows worked out from nothing', async () => {
    const { db, ctx, me, ws } = await onPostgres();
    await writers(ctx, me, ws.slug, 6);
    await settleModels(ctx);
    const { kept, fresh } = await keptAndFresh(db);
    expect(kept).toEqual(fresh);
    await db.close();
  }, 120_000);

  test('a save to an item under one whose save is held open still ends', async () => {
    const { db, ctx, me } = await onPostgres();
    const top = (await put(ctx, me, { kind: 'SW', title: 'Cache the prices', owner: 'me' }, 'a')).key;
    const under = (await put(ctx, me, { kind: 'SW', title: 'Warm the cache', owner: 'me' }, 'b')).key;
    await link(ctx, me, under, { rel: 'part-of', target: top }, 'l');
    await settleModels(ctx);
    let release = (): void => undefined;
    const held = new Promise<void>((r) => (release = r));
    let opened = (): void => undefined;
    const isOpen = new Promise<void>((r) => (opened = r));
    // Every kept row is held, as a save of the top that works out its own facts and those under it would hold them.
    const open = db.transaction(async (tx) => {
      await tx.query('select item_id from item_facts for update');
      opened();
      await held;
    });
    await isOpen;
    // A save that waited on the held rows would never end, and the test with it.
    await saved(db, () => note(ctx, me, under, 'the cache warms in the night', 'n'));
    release();
    await open;
    await settleModels(ctx);
    const { kept, fresh } = await keptAndFresh(db);
    expect(kept).toEqual(fresh);
    await db.close();
  }, 60_000);
});
