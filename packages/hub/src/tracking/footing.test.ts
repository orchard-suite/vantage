/** An approved item pins what it rests on, and reads stale when that moves (VAN-3111). */
import { describe, expect, test } from 'bun:test';
import { citingYaml } from '../decisions/test-kit.ts';
import { updateDecision } from '../decisions/write.ts';
import { headVersionOf } from '../testing.ts';
import { findItem } from './access.ts';
import { rechecked } from './footing.ts';
import { isStale } from './footing-read.ts';
import { queue } from './queue.ts';
import { replay, type ItemEvent } from './state.ts';
import { claim } from './work.ts';
import { link, move, put } from './write.ts';
import { footingChanges } from './footing-changes.ts';
import { swapped } from './footing-words.ts';
import { holds } from './recheck.ts';
import { approved, edition, elsewhere, refusal, SHAPED, SPINE } from './footing-kit.ts';

describe('the pin an approval keeps', () => {
  test('holds the item above, every record the chain links, and the boxes it changes, each with its version; an item never approved pins nothing', async () => {
    const s = await approved();
    const f = (await s.item()).footing!;
    const parent = (await findItem(s.t.ctx, s.p, 'AUTH-1')).item;
    expect(f.items).toEqual([{ id: parent.id, v: parent.bodyId }]);
    expect(f.records.map((r) => r.id).sort()).toEqual([s.one.id, s.two.id].sort());
    expect(f.records.every((r) => typeof r.v === 'string' && r.v.length > 0)).toBe(true);
    expect(f.boxes.map((b) => b.v)).toEqual([expect.stringMatching(/^[0-9a-f]{16}$/)]);
    expect(await s.stale()).toEqual([]);
    expect(parent.footing).toBeNull();
  });
});

describe('build order holds the start, never the approval (VAN-3204)', () => {
  const later = async () => {
    const s = await approved();
    await put(s.t.ctx, s.p, { kind: 'TW', title: 'Warm the cache on deploy', owner: 'me', delegate: true, labels: { size: 'small' }, body: SHAPED }, 'b1');
    await put(s.t.ctx, s.p, { kind: 'TW', title: 'Show how old a price is', owner: 'me', delegate: true, labels: { size: 'small' }, body: SHAPED }, 'b2');
    await move(s.t.ctx, s.p, 'AUTH-3', { to: 'shaping' }, 'b3');
    await move(s.t.ctx, s.p, 'AUTH-4', { to: 'shaping' }, 'b4');
    await link(s.t.ctx, s.p, 'AUTH-4', { rel: 'waits-on', target: 'AUTH-3' }, 'b5');
    return s;
  };

  test('a wait on an item still being shaped holds the approval, and names it', async () => {
    const s = await later();
    expect((await refusal(move(s.t.ctx, s.p, 'AUTH-4', { to: 'ready' }, 'r1'))).message).toContain('approved, answered, done, or dropped first (AUTH-3)');
  });

  test('a wait on an approved item does not, the approval pins it, and a new body on it shakes the later item', async () => {
    const s = await later();
    await move(s.t.ctx, s.p, 'AUTH-3', { to: 'ready' }, 'r2');
    expect((await move(s.t.ctx, s.p, 'AUTH-4', { to: 'ready' }, 'r3')).line).toContain('shaping → ready');
    const first = await s.item('AUTH-3');
    expect((await s.item('AUTH-4')).footing!.items).toEqual([{ id: first.id, v: first.bodyId }]);
    expect(await s.stale()).toEqual([]);
    const body = '## Done when\n\n- A price shows in half a second.\n';
    await put(s.t.ctx, s.p, { item: 'AUTH-3', body, touches: { 'AUTH-4': 'reshape' } }, 'r5');
    expect((await s.item('AUTH-4')).state).toBe('shaping');
  });
});

describe('stale means the footing moved', () => {
  test('a record changed in substance makes it stale, and a minor fix does not', async () => {
    const s = await approved();
    await updateDecision(s.t.ctx, s.p, s.one.ref, { decision: 'Only the Shop API writes orders, always.', minor: true });
    expect(await s.stale()).toEqual([]);
    await s.ruled(s.one.ref, { decision: 'Orders go through a queue now.', message: 'orders queue first' });
    expect(await s.stale()).toEqual(['AUTH-2']);
  });

  test('a parent whose text changed in a space the reader only views makes it stale', async () => {
    const s = await approved();
    const e = await elsewhere(s);
    await e.change('Done when the whole shop answers at once.');
    expect(await s.stale()).toEqual(['AUTH-3']);
  });

  test('a box that says something new makes it stale', async () => {
    const s = await approved();
    const yaml = citingYaml(s.one.ref).replace('description: Takes orders', 'description: Takes orders and refunds');
    expect((await s.t.json(`/api/v1/workspaces/${s.ws.slug}/documents/shop`, { method: 'PUT', headers: s.me.headers, body: JSON.stringify({ yaml, expectedVersion: await headVersionOf(s.t, s.ws.slug, 'shop') }) })).status).toBe(200);
    expect(await s.stale()).toEqual(['AUTH-2']);
  });

  test('a record newly accepted on a seam of a pinned record makes it stale, until the item links it', async () => {
    const s = await approved();
    const third = await s.create({ title: 'Refunds go through the Shop API', status: 'proposed' });
    const page = `# The spine\n\n- **Orders** sit on [[decision:${s.one.ref}]] and [[decision:${third.ref}]].\n`;
    expect((await s.t.json(`/api/v1/workspaces/${s.ws.slug}/documents`, { method: 'POST', headers: s.me.headers, body: JSON.stringify({ name: 'spine', yaml: SPINE, pages: { 'pages/spine.md': page } }) })).status).toBe(201);
    expect(await s.stale()).toEqual([]);
    await s.ruled(third.ref, { status: 'accepted', changes: 'none' });
    expect(await s.stale()).toEqual(['AUTH-2']);
    await link(s.t.ctx, s.p, 'AUTH-2', { rel: 'decision', target: third.ref }, 'l9');
    expect(await s.stale()).toEqual([]);
  });

  test('a later edition of its standard makes it stale only when a line changed', async () => {
    const s = await approved({ standards: true });
    const pin = (await s.item()).footing!.standard!;
    expect(pin.v).toBe(0);
    await edition(s.t, s.p.orgId, pin.scope, 1, [{ what: 'page', change: 'added', page: 'shop/guide' }]);
    expect(await s.stale()).toEqual([]);
    await edition(s.t, s.p.orgId, pin.scope, 2, [{ what: 'line', change: 'changed', ref: 'SHOP-2001', line: 'Only the Shop API writes orders.' }]);
    expect(await s.stale()).toEqual(['AUTH-2']);
  });

  test('an item moved back to be shaped is not stale, and the next approval pins the new footing', async () => {
    const s = await approved();
    await s.ruled(s.two.ref, { decision: 'Prices are cached for an hour.' });
    expect(await s.stale()).toEqual(['AUTH-2']);
    await move(s.t.ctx, s.p, 'AUTH-2', { to: 'shaping', note: 'The cache rule changed.' }, 'back');
    expect(await s.stale()).toEqual([]);
    await move(s.t.ctx, s.p, 'AUTH-2', { to: 'ready' }, 'again');
    expect(await s.stale()).toEqual([]);
  });
});

test('a stale item leaves the queue, and a claim on it is refused with what moved', async () => {
  const s = await approved();
  // In a plan, so it is not the backlog the queue leaves out.
  const sprint = (await put(s.t.ctx, s.p, { kind: `${s.ws.slug}/plans`, title: 'Sprint 1' }, 'sprint')).key;
  await put(s.t.ctx, s.p, { item: 'AUTH-2', plan: sprint }, 'h');
  const queued = async () => (await queue(s.t.ctx, s.p)).cards.map((c) => c.key);
  expect(await queued()).toContain('AUTH-2');
  await s.ruled(s.one.ref, { decision: 'Orders go through a queue now.' });
  expect(await isStale(s.t.ctx.db, (await s.item()).id)).toBe(true);
  expect(await queued()).not.toContain('AUTH-2');
  const no = await refusal(claim(s.t.ctx, s.p, 'AUTH-2', undefined, 'c1'));
  expect(no.status).toBe(409);
  expect(no.message).toContain(`${s.one.ref} changed`);
});

test('a verdict that it still holds moves the versions it judged forward, and adds a record it judged', () => {
  const at = '2026-12-01T00:00:00.000Z';
  const events: ItemEvent[] = [
    { position: 1, id: 'e1', itemId: 'i', at, data: { type: 'created', key: 'AUTH-2', number: 2, kindId: 'k', workspaceId: 'w', ref: null, title: 'Cache the prices', state: 'shaping', class: 'not-started', askerId: null, labels: {}, revision: null, bodyId: null } },
    { position: 2, id: 'e2', itemId: 'i', at, data: { type: 'moved', from: 'shaping', to: 'ready', class: 'not-started', pin: { items: [], records: [{ id: 'r1', v: 'a' }], boxes: [], standard: { scope: '', v: 3 } } } },
    { position: 3, id: 'e3', itemId: 'i', at, data: { type: 'rechecked', judged: { records: [{ id: 'r1', v: 'b' }, { id: 'r2', v: 'c' }], standard: { scope: '', v: 4 } }, note: 'Still holds.' } },
  ];
  const s = replay(events, 'o')!;
  expect(s.footing).toEqual({ at, items: [], records: [{ id: 'r1', v: 'b' }, { id: 'r2', v: 'c' }], boxes: [], standard: { scope: '', v: 4 } });
  expect(s.notes).toBe(1);
  expect(rechecked(s.footing!, {})).toEqual(s.footing!);
});

describe('what a person reads of a change, and the answer they give to it', () => {
  const line = (record: string, says: string, extra: Record<string, unknown> = {}) => ({ record, ref: `SHOP-${record}`, title: `The ${record} rule`, area: 'Orders', workspace: 'author', from: 'elsewhere', path: [], position: { line: says, binding: 'must', binds: ['agents'], locked: false, reach: { below: true, facets: [], paths: [] }, enforced_by: [], checked_by: [] }, ...extra });
  const moved = (ref: string) => [{ what: 'line', change: 'changed', ref, line: 'x' }];
  const says = (xs: readonly { readonly t: string; readonly own?: true }[] | undefined) => xs?.map((x) => (x.own ? `[${x.t}]` : x.t)).join(' ');

  test('a reworded sentence stands beside the one it was, a dropped and an added one alone, each by its place', () => {
    const was = '1. Orders wait in one list.\n2. A refund settles in a day, after a person reads it. Nobody retries it.\n\nThe till prints the receipt.';
    const now = '1. Orders wait in one list.\n2. A refund settles in an hour, after a person reads it.\n\nThe till prints the receipt. Stores keep a copy for a year.';
    const s = swapped([['the decision', was]], [['the decision', now]]);
    expect(s.swaps.map((x) => [says(x.was), says(x.now)])).toEqual([
      ['A refund settles in [a day,] after a person reads it.', 'A refund settles in [an hour,] after a person reads it.'],
      ['[Nobody retries it.]', undefined],
      [undefined, 'Stores keep a copy for a year.'],
    ]);
    expect(s.places).toEqual(['point 2 of the decision', 'the decision']);
  });

  test('a record and a box show their words then and now, and an answer to changes read earlier is refused when another came since', async () => {
    const s = await approved();
    await s.ruled(s.one.ref, { decision: 'Only the orders queue writes orders.' });
    const first = (await footingChanges(s.t.ctx, s.p, await s.item()))!;
    expect(first.list.map((c) => [c.tag, says(c.swaps[0]?.was), says(c.swaps[0]?.now), c.open?.name])).toEqual([['Decision', 'Only the [Shop API] writes orders.', 'Only the [orders queue] writes orders.', s.one.ref]]);
    expect([first.mine, first.hidden]).toEqual([true, 0]);
    const yaml = citingYaml(s.one.ref).replace('description: Takes orders', 'description: Takes orders and refunds');
    expect((await s.t.json(`/api/v1/workspaces/${s.ws.slug}/documents/shop`, { method: 'PUT', headers: s.me.headers, body: JSON.stringify({ yaml, expectedVersion: await headVersionOf(s.t, s.ws.slug, 'shop') }) })).status).toBe(200);
    expect((await refusal(holds(s.t.ctx, s.p, 'AUTH-2', { read: first.read }, undefined))).message).toContain('Something else changed since you opened this page');
    expect(await s.stale()).toEqual(['AUTH-2']);
    const both = (await footingChanges(s.t.ctx, s.p, await s.item()))!;
    expect(both.list.map((c) => [c.tag, says(c.swaps[0]?.was), says(c.swaps[0]?.now)]).at(-1)).toEqual(['Drawing', 'Takes orders', 'Takes orders [and refunds]']);
    await holds(s.t.ctx, s.p, 'AUTH-2', { read: both.read }, undefined);
    expect(await s.stale()).toEqual([]);
  });

  test('a standard shows only the rules that say something else, and an edition that says nothing new leaves the answer standing', async () => {
    const s = await approved({ standards: true });
    const scope = (await s.item()).footing!.standard!.scope;
    const publish = (version: number, lines: unknown[], changes: unknown[]) => edition(s.t, s.p.orgId, scope, version, changes, { lines, packs: [], exceptions: [], pages: [] });
    const kept = line('a', 'Orders wait in one list.');
    await publish(1, [kept, line('b', 'A refund settles in a day.')], []);
    await s.t.ctx.db.query("update item_rows set footing = jsonb_set(footing, '{standard,v}', '1') where key = 'AUTH-2'");
    await publish(2, [{ ...kept, title: 'Another title' }, line('b', 'A refund settles in an hour.'), line('c', 'Every price names its source.')], moved('SHOP-b'));
    const read = (await footingChanges(s.t.ctx, s.p, await s.item()))!;
    expect(read.list.map((c) => [c.tag, says(c.swaps[0]?.was), says(c.swaps[0]?.now)])).toEqual([
      ['Reworded', 'A refund settles in [a day.]', 'A refund settles in [an hour.]'],
      ['New rule', undefined, 'Every price names its source.'],
    ]);
    await publish(3, [kept, line('b', 'A refund settles in an hour.'), line('c', 'Every price names its source.')], moved('SHOP-a'));
    await holds(s.t.ctx, s.p, 'AUTH-2', { read: read.read }, undefined);
    expect(await s.stale()).toEqual([]);
  });

  test('a rule the reader may not read is counted and never shown', async () => {
    const s = await approved({ standards: true });
    const other = await s.t.bearer('clerk');
    const item = await s.item();
    const scope = item.footing!.standard!.scope;
    await edition(s.t, s.p.orgId, scope, 1, [], { lines: [], packs: [], exceptions: [], pages: [] });
    await edition(s.t, s.p.orgId, scope, 2, moved('SHOP-b'), { lines: [line('b', 'A refund settles in a day.', { from: 'payroll' })], packs: [], exceptions: [], pages: [] });
    const stale = { ...item, footing: { ...item.footing!, records: [], items: [], boxes: [], standard: { scope: 'payroll', v: 1 } } };
    await s.t.ctx.db.query("update item_rows set footing = $1::jsonb where key = 'AUTH-2'", [JSON.stringify(stale.footing)]);
    await edition(s.t, s.p.orgId, 'payroll', 1, [], { lines: [], packs: [], exceptions: [], pages: [] });
    await edition(s.t, s.p.orgId, 'payroll', 2, moved('SHOP-b'), { lines: [line('b', 'A refund settles in a day.', { from: 'payroll' })], packs: [], exceptions: [], pages: [] });
    const seen = (await footingChanges(s.t.ctx, other.principal, stale))!;
    expect([seen.list, seen.hidden, seen.mine]).toEqual([[], 1, false]);
  });
});
