/** An approved item pins what it rests on, and reads stale when that moves (VAN-3111). */
import { afterEach, describe, expect, test } from 'bun:test';
import { citingYaml, seeded as hubWithRegistry } from '../decisions/test-kit.ts';
import { updateDecision } from '../decisions/write.ts';
import type { HttpError } from '../http.ts';
import { readThing } from '../text/things.ts';
import { parseAddress } from '../text/address.ts';
import { itemPart } from '../text/items.ts';
import { headVersionOf, type TestApp } from '../testing.ts';
import { findItem } from './access.ts';
import { rechecked } from './footing.ts';
import { isStale } from './footing-read.ts';
import { queue } from './queue.ts';
import { find } from './read.ts';
import { replay, type ItemEvent } from './state.ts';
import { claim } from './work.ts';
import { link, move, put } from './write.ts';

const TEAM = 'title: Team work\nkind: { prefix: TW, name: Team work, base: agentic-work, parts: [TW] }\nviews: []\n';
const SPINE = 'title: Spine\nviews:\n  - { id: spine, kind: doc, title: The Spine, file: pages/spine.md }\n';

const opened: TestApp[] = [];
afterEach(async () => {
  for (const t of opened.splice(0)) await t.ctx.db.close();
});

const refusal = (run: Promise<unknown>): Promise<HttpError> => run.then(() => { throw new Error('not refused'); }, (e: unknown) => e as HttpError);

/** A published edition of a scope's standard, with what it changed. */
const edition = (t: TestApp, orgId: string, scope: string, version: number, changes: unknown[]) =>
  t.ctx.db.query("insert into standard_editions (org_id, scope, version, state, hash, body, manifest, changes) values ($1, $2, $3, 'published', $4, '{}', '{}', $5::jsonb)", [orgId, scope, version, `sha256:${version}`, JSON.stringify(changes)]);

/** A registry with two records, a document whose Shop API box cites the first, and TW-2 approved under TW-1, resting on both records and the box. */
async function approved(opts: { standards?: boolean } = {}) {
  const s = await hubWithRegistry();
  opened.push(s.t);
  const { t, me, ws } = s;
  const one = await s.create();
  const two = await s.create({ title: 'Prices are cached for a minute' });
  expect((await s.save(one.ref)).status).toBe(201);
  expect((await t.json(`/api/v1/workspaces/${ws.slug}/documents`, { method: 'POST', headers: me.headers, body: JSON.stringify({ yaml: TEAM }) })).status).toBe(201);
  const p = me.principal;
  await put(t.ctx, p, { kind: 'TW', title: 'Prices load fast', owner: 'me', body: 'Done when a price shows in a second.' }, 'p1');
  await put(t.ctx, p, { kind: 'TW', title: 'Cache the prices', owner: 'me', parent: 'TW-1', delegate: true }, 'p2');
  await link(t.ctx, p, 'TW-1', { rel: 'decision', target: one.ref }, 'l1');
  await link(t.ctx, p, 'TW-2', { rel: 'decision', target: two.ref }, 'l2');
  await link(t.ctx, p, 'TW-2', { rel: 'changes', target: `${ws.slug}/shop#shop-api` }, 'l3');
  if (opts.standards) await edition(t, p.orgId, 'elsewhere', 1, []);
  await move(t.ctx, p, 'TW-2', { to: 'shaping' }, 'm1');
  const ok = await move(t.ctx, p, 'TW-2', { to: 'ready' }, 'm2');
  expect(ok.line).toContain('shaping → ready');
  const stale = async () => (await find(t.ctx, p, { kinds: ['TW'], fact: 'stale' })).rows.map((r) => r.key);
  const item = async () => (await findItem(t.ctx, p, 'TW-2')).item;
  return { ...s, one, two, p, stale, item };
}

describe('the pin an approval keeps', () => {
  test('holds the item above, every record the chain links, the boxes it changes, each with its version', async () => {
    const s = await approved();
    const f = (await s.item()).footing!;
    const parent = (await findItem(s.t.ctx, s.p, 'TW-1')).item;
    expect(f.items).toEqual([{ id: parent.id, v: parent.bodyId }]);
    expect(f.records.map((r) => r.id).sort()).toEqual([s.one.id, s.two.id].sort());
    expect(f.records.every((r) => typeof r.v === 'string' && r.v.length > 0)).toBe(true);
    expect(f.boxes).toHaveLength(1);
    expect(f.boxes[0]!.v).toMatch(/^[0-9a-f]{16}$/);
    expect(await s.stale()).toEqual([]);
    expect(await itemPart(s.t.ctx, s.p, 'TW-2', 'history')).toContain('kept what it rests on');
  });

  test('a kind with no approval pins nothing', async () => {
    const s = await approved();
    expect((await findItem(s.t.ctx, s.p, 'TW-1')).item.footing).toBeNull();
  });
});

describe('stale means the footing moved', () => {
  test('a record changed in substance makes it stale, and a minor fix does not', async () => {
    const s = await approved();
    await updateDecision(s.t.ctx, s.p, s.one.ref, { decision: 'Only the Shop API writes orders, always.', minor: true });
    expect(await s.stale()).toEqual([]);
    await updateDecision(s.t.ctx, s.p, s.one.ref, { decision: 'Orders go through a queue now.', message: 'orders queue first' });
    expect(await s.stale()).toEqual(['TW-2']);
    const card = (await readThing(s.t.ctx, s.p, parseAddress('TW-2'))).text;
    expect(card).toContain(`${s.one.ref} changed: orders queue first`);
    expect(card).toContain(`/decisions/${s.one.ref}`);
    expect(await itemPart(s.t.ctx, s.p, 'TW-2', 'footing')).toContain('moved since:');
  });

  test('a parent whose text changed, or a box that says something new, makes it stale', async () => {
    const s = await approved();
    await put(s.t.ctx, s.p, { item: 'TW-1', body: 'Done when a price shows at once.' }, 'b1');
    expect(await s.stale()).toEqual(['TW-2']);
    expect((await readThing(s.t.ctx, s.p, parseAddress('TW-2'))).text).toContain('TW-1 its text changed since the approval');

    const t2 = await approved();
    const yaml = citingYaml(t2.one.ref).replace('description: Takes orders', 'description: Takes orders and refunds');
    expect((await t2.t.json(`/api/v1/workspaces/${t2.ws.slug}/documents/shop`, { method: 'PUT', headers: t2.me.headers, body: JSON.stringify({ yaml, expectedVersion: await headVersionOf(t2.t, t2.ws.slug, 'shop') }) })).status).toBe(200);
    expect(await t2.stale()).toEqual(['TW-2']);
    expect((await readThing(t2.t.ctx, t2.p, parseAddress('TW-2'))).text).toContain('box shop-api says something new');
  });

  test('a record newly accepted on a seam of a pinned record makes it stale, until the item links it', async () => {
    const s = await approved();
    const third = await s.create({ title: 'Refunds go through the Shop API', status: 'proposed' });
    const page = `# The spine\n\n- **Orders** sit on [[decision:${s.one.ref}]] and [[decision:${third.ref}]].\n`;
    expect((await s.t.json(`/api/v1/workspaces/${s.ws.slug}/documents`, { method: 'POST', headers: s.me.headers, body: JSON.stringify({ name: 'spine', yaml: SPINE, pages: { 'pages/spine.md': page } }) })).status).toBe(201);
    expect(await s.stale()).toEqual([]);
    await updateDecision(s.t.ctx, s.p, third.ref, { status: 'accepted', changes: 'none' });
    expect(await s.stale()).toEqual(['TW-2']);
    expect((await readThing(s.t.ctx, s.p, parseAddress('TW-2'))).text).toContain(`${third.ref} was accepted on the seam Orders, beside ${s.one.ref}`);
    await link(s.t.ctx, s.p, 'TW-2', { rel: 'decision', target: third.ref }, 'l9');
    expect(await s.stale()).toEqual([]);
  });

  test('a later edition of its standard makes it stale only when a line changed', async () => {
    const s = await approved({ standards: true });
    const pin = (await s.item()).footing!.standard!;
    expect(pin.v).toBe(0);
    await edition(s.t, s.p.orgId, pin.scope, 1, [{ what: 'page', change: 'added', page: 'shop/guide' }]);
    expect(await s.stale()).toEqual([]);
    await edition(s.t, s.p.orgId, pin.scope, 2, [{ what: 'line', change: 'changed', ref: 'SHOP-2001', line: 'Only the Shop API writes orders.' }]);
    expect(await s.stale()).toEqual(['TW-2']);
    const card = (await readThing(s.t.ctx, s.p, parseAddress('TW-2'))).text;
    expect(card).toContain('lines moved since edition 0: SHOP-2001 changed');
    expect(card).toContain(`/w/${s.ws.slug}/standard`);
  });

  test('an item moved back to be shaped is not stale, and the next approval pins the new footing', async () => {
    const s = await approved();
    await updateDecision(s.t.ctx, s.p, s.two.ref, { decision: 'Prices are cached for an hour.' });
    expect(await s.stale()).toEqual(['TW-2']);
    await move(s.t.ctx, s.p, 'TW-2', { to: 'shaping', note: 'The cache rule changed.' }, 'back');
    expect(await s.stale()).toEqual([]);
    await move(s.t.ctx, s.p, 'TW-2', { to: 'ready' }, 'again');
    expect(await s.stale()).toEqual([]);
  });

  test('the old fact is quiet, and a stale item can be quiet too', async () => {
    const s = await approved();
    await s.t.ctx.db.query("update item_rows set updated_at = now() - interval '20 days' where key = 'TW-2'");
    expect((await find(s.t.ctx, s.p, { kinds: ['TW'], fact: 'quiet' })).rows.map((r) => r.key)).toEqual(['TW-2']);
    expect(await s.stale()).toEqual([]);
  });
});

describe('a stale item is not offered', () => {
  test('the queue leaves it out, and a claim is refused with what moved', async () => {
    const s = await approved();
    const queued = async () => (await queue(s.t.ctx, s.p)).cards.map((c) => c.key);
    expect(await queued()).toContain('TW-2');
    await updateDecision(s.t.ctx, s.p, s.one.ref, { decision: 'Orders go through a queue now.' });
    expect(await isStale(s.t.ctx.db, (await s.item()).id)).toBe(true);
    expect(await queued()).not.toContain('TW-2');
    const no = await refusal(claim(s.t.ctx, s.p, 'TW-2', undefined, 'c1'));
    expect(no.status).toBe(409);
    expect(no.message).toContain('TW-2 is stale');
    expect(no.message).toContain(`${s.one.ref} changed`);
  });
});

describe('a verdict that it still holds', () => {
  test('moves the versions it judged forward, and adds a record it judged', () => {
    const at = '2026-12-01T00:00:00.000Z';
    const events: ItemEvent[] = [
      { position: 1, id: 'e1', itemId: 'i', at, data: { type: 'created', key: 'TW-2', number: 2, kindId: 'k', workspaceId: 'w', ref: null, title: 'Cache the prices', state: 'shaping', class: 'not-started', askerId: null, labels: {}, revision: null, bodyId: null } },
      { position: 2, id: 'e2', itemId: 'i', at, data: { type: 'moved', from: 'shaping', to: 'ready', class: 'not-started', pin: { items: [], records: [{ id: 'r1', v: 'a' }], boxes: [], standard: { scope: '', v: 3 } } } },
      { position: 3, id: 'e3', itemId: 'i', at, data: { type: 'rechecked', judged: { records: [{ id: 'r1', v: 'b' }, { id: 'r2', v: 'c' }], standard: { scope: '', v: 4 } }, note: 'Still holds.' } },
    ];
    const s = replay(events, 'o')!;
    expect(s.footing).toEqual({ at, items: [], records: [{ id: 'r1', v: 'b' }, { id: 'r2', v: 'c' }], boxes: [], standard: { scope: '', v: 4 } });
    expect(s.notes).toBe(1);
    expect(rechecked(s.footing!, {})).toEqual(s.footing!);
  });
});
