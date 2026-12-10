/** The move from a prefix for each kind to a code for each space (VAN-3144): a dry run, the pass, and its check. */
import { afterEach, describe, expect, test } from 'bun:test';
import { pageModel, testApp, type TestApp } from '../testing.ts';
import type { Db } from '../db/db.ts';
import { createWorker } from '../worker/loop.ts';
import { findItem } from './access.ts';
import { itemPart } from '../text/items.ts';
import { rekeyCheck, rekeyDryRun, rekeySpace } from './rekey.ts';
import { put } from './write.ts';

const opened: TestApp[] = [];
afterEach(async () => {
  for (const t of opened.splice(0)) await t.ctx.db.close();
});

const kind = (prefix: string, name: string) => `title: ${name}\nkind: { name: ${name}, base: work-item }\nviews: []\n# ${prefix}\n`;

/**
 * Puts a space back as it stood while each kind kept numbers of its own:
 * every kind under its own code and series, its items numbered there in
 * the order they were made, and the space with no series.
 */
async function asBefore(db: Db, workspace: string, codes: Readonly<Record<string, string>>): Promise<void> {
  const ws = (await db.query<{ id: string; series_id: string | null }>('select id, series_id from workspaces where slug = $1', [workspace]))[0]!;
  for (const [slug, code] of Object.entries(codes)) {
    const k = (await db.query<{ id: string }>('select id from item_kinds where address = $1', [`${workspace}/${slug}`]))[0]!;
    await db.query('insert into key_series (id, org_id, workspace_id) select id, org_id, workspace_id from item_kinds where id = $1', [k.id]);
    await db.query('insert into key_codes (org_id, code, series_id, home_id, kind_id) select org_id, $2, id, id, id from item_kinds where id = $1', [k.id, code]);
    await db.query('update item_kinds set series_id = id where id = $1', [k.id]);
    await db.query('update item_rows i set series_id = $1, number = r.n from (select id, row_number() over (order by created_at, id)::int as n from item_rows where kind_id = $1) r where r.id = i.id', [k.id]);
    await db.query('update key_series set next_number = (select count(*) + 1 from item_rows where kind_id = $1) where id = $1', [k.id]);
  }
  await db.query('update workspaces set series_id = null where id = $1', [ws.id]);
  if (ws.series_id) await db.query('delete from key_series where id = $1', [ws.series_id]);
}

async function world() {
  const t = await testApp();
  opened.push(t);
  const ada = await t.bearer('ada', { admin: true });
  const p = ada.principal;
  const send = (path: string, body: unknown) => t.json(path, { method: 'POST', headers: { ...ada.headers, 'idempotency-key': crypto.randomUUID() }, body: JSON.stringify(body) });
  expect((await send('/api/v1/workspaces', { name: 'Shop' })).status).toBe(201);
  for (const [space, yaml] of [['shop', kind('SW', 'Shop work')], ['shop', kind('PLAN', 'Shop plan')], ['ada', kind('TD', 'Chores')]] as const) expect((await send(`/api/v1/workspaces/${space}/documents`, { yaml })).status).toBe(201);
  // Made in this order: a plan, three pieces of work, then two chores.
  const titles: [string, string][] = [['shop/shop-plan', 'Open the shop'], ['shop/shop-work', 'Stock the shelves'], ['shop/shop-work', 'Price the stock'], ['shop/shop-work', 'Paint the sign'], ['ada/chores', 'Water the plants'], ['ada/chores', 'Sort the mail']];
  for (const [at, [k, title]] of titles.entries()) await put(t.ctx, p, { kind: k, title }, `p${at}`);
  await asBefore(t.ctx.db, 'shop', { 'shop-work': 'SW', 'shop-plan': 'PLAN' });
  await asBefore(t.ctx.db, 'ada', { chores: 'TD' });
  const keys = async () => (await t.ctx.db.query<{ key: string; title: string }>('select key, title from item_rows order by created_at, id')).map((r) => `${r.key} ${r.title}`);
  const title = async (key: string) => (await findItem(t.ctx, p, key)).item.title;
  return { t, ada, p, send, keys, title };
}

describe("the move to a space's key code", () => {
  test('a dry run lists, per space, the code it would take and each old key beside its new one, and moves nothing', async () => {
    const { t, p, keys } = await world();
    const before = await keys();
    expect(before).toEqual(['PLAN-1 Open the shop', 'SW-1 Stock the shelves', 'SW-2 Price the stock', 'SW-3 Paint the sign', 'TD-1 Water the plants', 'TD-2 Sort the mail']);
    const dry = await rekeyDryRun(t.ctx.db, p.orgId);
    expect(dry.items).toBe(6);
    expect(dry.spaces.map((s) => [s.workspace, s.code, s.retired, s.kept, s.moved.map((m) => `${m.from} ${m.to}`)])).toEqual([
      // A person's space takes the code grown from their name; a team's takes the code of the kind that holds most of its items.
      ['ada', 'ADA', ['TD'], 0, ['TD-1 ADA-1', 'TD-2 ADA-2']],
      ['shop', 'SW', ['PLAN'], 3, ['PLAN-1 SW-4']],
    ]);
    expect(await keys()).toEqual(before);
  });

  test('two spaces that grow the same code show, in a dry run, the codes the pass gives them', async () => {
    const { t, p, send } = await world();
    for (const name of ['Depot', 'Depots']) {
      expect((await send('/api/v1/workspaces', { name })).status).toBe(201);
      expect((await send(`/api/v1/workspaces/${name.toLowerCase()}/documents`, { yaml: kind('X', `${name} work`) })).status).toBe(201);
    }
    await asBefore(t.ctx.db, 'depot', { 'depot-work': 'DPW' });
    await asBefore(t.ctx.db, 'depots', { 'depots-work': 'DSW' });
    const codes = Object.fromEntries((await rekeyDryRun(t.ctx.db, p.orgId)).spaces.map((s) => [s.workspace, s.code]));
    expect([codes['depot'], codes['depots']]).toEqual(['DEPO', 'DEPOT']);
    // It wrote nothing: neither space holds a code yet.
    expect((await t.ctx.db.query("select 1 from workspaces where slug in ('depot', 'depots') and series_id is not null")).length).toBe(0);
  });

  test('an item under its space\'s code keeps its number, every other takes the next in the order it was made, its history says so, and each old key still finds it', async () => {
    const { t, ada, p, send, keys, title } = await world();
    const dry = await rekeyDryRun(t.ctx.db, p.orgId);
    expect((await send('/api/v1/admin/rekey', { dryRun: false })).body).toEqual({ dryRun: false, queued: 2 });
    await createWorker(t.ctx).drain();
    expect(await keys()).toEqual(['SW-4 Open the shop', 'SW-1 Stock the shelves', 'SW-2 Price the stock', 'SW-3 Paint the sign', 'ADA-1 Water the plants', 'ADA-2 Sort the mail']);
    // The pass did what the dry run said.
    for (const m of dry.spaces.flatMap((s) => s.moved)) expect((await findItem(t.ctx, p, m.from)).item.key).toBe(m.to);
    expect(await itemPart(t.ctx, p, 'SW-4', 'history')).toContain('took the key SW-4; it was PLAN-1');
    // An old key finds its item, by the verbs and on its page.
    expect([await title('PLAN-1'), await title('TD-2'), await title('SW-2')]).toEqual(['Open the shop', 'Sort the mail', 'Price the stock']);
    expect((await t.app.request('/w/shop/work/PLAN-1', { headers: ada.headers })).headers.get('location')).toBe('/w/shop/work/SW-4');
    // A new item of any kind takes the space's next number, and a kind's old prefix still names its list.
    expect((await put(t.ctx, p, { kind: 'PLAN', title: 'Hire a clerk' }, 'n1')).line).toContain('created SW-5');
    expect((await put(t.ctx, p, { kind: 'ada/chores', title: 'Mow the lawn' }, 'n2')).line).toContain('created ADA-3');

    const check = await t.json('/api/v1/admin/rekey', { headers: ada.headers });
    expect(check.body).toEqual({ items: 8, old: 3, wrong: [], ended: 0, twice: 0, pending: 0 });
    // Shop takes PLAN again: PLAN-1 now names its first item, ended on purpose, never wrong.
    expect((await t.json('/api/v1/workspaces/shop/code', { method: 'PUT', headers: ada.headers, body: JSON.stringify({ code: 'PLAN', release: true }) })).body).toMatchObject({ code: 'PLAN', ended: 1 });
    expect(await title('PLAN-1')).toBe('Stock the shelves');
    expect(await rekeyCheck(t.ctx.db, p.orgId)).toEqual({ items: 8, old: 3, wrong: [], ended: 1, twice: 0, pending: 0 });
  });

  test('the pass stops and goes on without moving an item twice', async () => {
    const { t, p, keys } = await world();
    const shop = (await t.ctx.db.query<{ id: string }>("select id from workspaces where slug = 'shop'"))[0]!.id;
    expect((await rekeySpace(t.ctx, shop))?.moved.map((m) => m.to)).toEqual(['SW-4']);
    expect((await rekeyCheck(t.ctx.db, p.orgId)).pending).toBe(1);
    // The space already moved has nothing left; the pass goes on with the rest.
    expect((await rekeySpace(t.ctx, shop))?.moved).toEqual([]);
    const dry = await rekeyDryRun(t.ctx.db, p.orgId);
    expect(dry.spaces.map((s) => s.workspace)).toEqual(['ada']);
    const ada = (await t.ctx.db.query<{ id: string }>("select id from workspaces where slug = 'ada'"))[0]!.id;
    await rekeySpace(t.ctx, ada);
    await rekeySpace(t.ctx, ada);
    expect(await keys()).toEqual(['SW-4 Open the shop', 'SW-1 Stock the shelves', 'SW-2 Price the stock', 'SW-3 Paint the sign', 'ADA-1 Water the plants', 'ADA-2 Sort the mail']);
    expect(await rekeyCheck(t.ctx.db, p.orgId)).toEqual({ items: 6, old: 3, wrong: [], ended: 0, twice: 0, pending: 0 });
  });

  test("a space that mirrors a tracker keeps its keys", async () => {
    const { t, p, keys } = await world();
    await t.ctx.db.query("insert into workspace_mirrors (workspace_id, org_id, tracker, site, project, kind_id, mapping, live) select w.id, w.org_id, 'jira', 'https://tracker.example.com', 'SW', k.id, '', true from workspaces w join item_kinds k on k.address = 'shop/shop-work' where w.slug = 'shop'");
    const dry = await rekeyDryRun(t.ctx.db, p.orgId);
    expect(dry.spaces.map((s) => s.workspace)).toEqual(['ada']);
    const shop = (await t.ctx.db.query<{ id: string }>("select id from workspaces where slug = 'shop'"))[0]!.id;
    expect(await rekeySpace(t.ctx, shop)).toBeUndefined();
    expect((await keys()).slice(0, 4)).toEqual(['PLAN-1 Open the shop', 'SW-1 Stock the shelves', 'SW-2 Price the stock', 'SW-3 Paint the sign']);
  });

  test('the Keys and secrets room lists each space still to move with what it will touch, and moves them from there', async () => {
    const { t, ada, keys } = await world();
    const r = (await pageModel(t, '/admin/keys?tab=rekey', ada.headers, 'admin-keys')).view.rekey!;
    expect([r.pending, r.say]).toEqual([2, "2 spaces still keep the old keys. Moving gives each item its space's code; every old key still finds its item."]);
    expect(r.spaces.map((x) => [x.workspace, x.line, x.sample])).toEqual([
      ['ada', '2 items move to ADA, 0 keep their keys; TD retires', ['TD-1 becomes ADA-1', 'TD-2 becomes ADA-2']],
      ['shop', '1 item moves to SW, 3 keep their keys; PLAN retires', ['PLAN-1 becomes SW-4']],
    ]);
    expect((await t.json('/api/v1/admin/rekey', { method: 'POST', headers: { ...ada.headers, 'idempotency-key': crypto.randomUUID() }, body: JSON.stringify({ dryRun: false }) })).body).toEqual({ dryRun: false, queued: 2 });
    await createWorker(t.ctx).drain();
    expect((await keys()).at(-1)).toBe('ADA-2 Sort the mail');
    expect((await pageModel(t, '/admin/keys?tab=rekey', ada.headers, 'admin-keys')).view.rekey!.pending).toBe(0);
  });
});
