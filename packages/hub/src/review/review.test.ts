/** A finished sprint's review (VAN-3211): who it asks, and what its owner's comments become. */
import { describe, expect, test } from 'bun:test';
import { readDesk } from '../desk/read.ts';
import { person } from '../mcp/testing.ts';
import { world } from '../testing.ts';
import { findItem } from '../tracking/access.ts';
import { goPass } from '../tracking/go-check.ts';
import { listsFor } from '../tracking/projects.ts';
import { clockOf, covered, minutesOf, partsOf } from '../tracking/plan-clock.ts';
import { link } from '../tracking/link-write.ts';
import { move, put } from '../tracking/write.ts';
import { askedGot } from './asked.ts';
import { findingsIn } from './check.ts';
import { reviewLayer, reviewPageOf } from './read.ts';

const PNG = Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='), (c) => c.charCodeAt(0));

/** Ada's sprint of two tasks, one with its screen from before and after, and the draft she runs next. */
const desk = world(async (t) => {
  const ada = await t.bearer('ada');
  const bob = await t.bearer('bob');
  const p = ada.principal;
  const own = ((await t.json('/api/v1/workspaces', { headers: ada.headers })).body['workspaces'] as { id: string; slug: string; kind: string }[]).find((w) => w.kind === 'personal')!;
  await listsFor(t.ctx, own.id);
  const task = async (title: string): Promise<string> => (await put(t.ctx, p, { kind: `${own.slug}/tasks`, title, owner: 'me' }, `t-${title}`)).key;
  const shown = await task('Show the prices');
  const plain = await task('Cache the prices');
  for (const when of ['before', 'after']) await t.app.request(`/api/v1/items/${shown}/files?name=${when}.png&screen=Price%20board&when=${when}`, { method: 'POST', headers: { ...ada.headers, 'content-type': 'image/png', 'idempotency-key': when }, body: PNG });
  const plan = async (title: string): Promise<string> => (await put(t.ctx, p, { kind: `${own.slug}/plans`, title }, `p-${title}`)).key;
  const sprint = await plan('Sprint 1');
  const idle = await plan('Never ran');
  for (const k of [shown, plain]) await put(t.ctx, p, { item: k, plan: sprint }, `in-${k}`);
  return { ada, bob, p, own, shown, plain, sprint, idle, next: await plan('Sprint 2') };
});

/** The sprint, run and finished, with its review open. */
async function finished() {
  const t = await desk();
  const { p, sprint, shown, plain } = t.made;
  await move(t.ctx, p, sprint, { to: 'running' }, 'run');
  for (const k of [shown, plain]) await move(t.ctx, p, k, { to: 'done' }, `done-${k}`);
  await goPass(t.ctx, p.orgId);
  await goPass(t.ctx, p.orgId);
  const asks = async (key: string): Promise<boolean> => (await readDesk(t.ctx, p, (s) => s)).desk.rows.some((r) => r.key === key);
  const end = (act: 'finish' | 'skip', headers = t.made.ada.headers) => t.json(`/api/v1/plans/${sprint}/review`, { method: 'POST', headers, body: JSON.stringify({ act }) });
  const page = async () => (await reviewPageOf(t.ctx, p, (await findItem(t.ctx, p, sprint)).item, t.made.own.slug))!;
  return { t, ...t.made, asks, end, page };
}

describe("a finished sprint's review", () => {
  test('one send makes each comment one piece of work with its words and picture, in the next draft, and starts none of it', async () => {
    const w = await finished();
    expect(await w.asks(w.sprint)).toBe(true);
    const [screen] = (await w.page()).epics.flatMap((e) => e.pieces).flatMap((x) => x.screens);
    const say = (id: string, anchor: unknown, body: string) => w.t.json(`/api/v1/me/comments/${id}`, { method: 'PUT', headers: w.ada.headers, body: JSON.stringify({ page: reviewLayer(w.own.slug, w.sprint), title: 'Sprint 1', anchor, body, pictures: [] }) });
    expect((await say('c_onepart0001', { kind: 'picture', item: w.shown, file: screen!.after.file, screen: 'Price board', region: { x: 0.1, y: 0.2, w: 0.3, h: 0.1 } }, 'Make the price larger')).status).toBeLessThan(300);
    expect((await say('c_thework0002', { kind: 'work', key: w.shown, title: 'Show the prices' }, 'Say when it was read')).status).toBeLessThan(300);
    // Pressed twice at once, as a slow page invites.
    const [a, b] = await Promise.all([w.end('finish'), w.end('finish')]);
    expect([a.status, b.status]).toEqual([200, 200]);
    const made = await w.t.ctx.db.query<{ key: string; title: string; plan: string; class: string; go: unknown; text: string; shots: string[] }>(
      `select i.key, i.title, pl.key as plan, i.class, i.go, b.text, array(select f.shot ->> 'when' from item_files f where f.item_id = i.id) as shots
         from page_comments c join items i on i.id = c.item_id join items pl on pl.id = i.plan_id join item_bodies b on b.id = i.body_id order by c.n`,
    );
    expect(made.map((m) => [m.title, m.plan, m.class, m.go, m.shots])).toEqual([
      ['Make the price larger', w.next, 'not-started', null, ['before']],
      ['Say when it was read', w.next, 'not-started', null, []],
    ]);
    expect(made[0]!.text).toContain('10% across and 20% down');
    expect((await w.t.ctx.db.query('select 1 from items i join item_kinds k on k.id = i.kind_id where i.plan_id = (select id from items where key = $1)', [w.next])).length).toBe(2);
    expect(await w.asks(w.sprint)).toBe(false);
    expect((await w.page()).made?.map((r) => [r.words, r.work?.plan])).toEqual([['Make the price larger', 'Sprint 2'], ['Say when it was read', 'Sprint 2']]);
  });

  test('only its owner ends it or looks at it again, a skip ends it in one press, and a plan that never ran or shipped nothing asks nobody', async () => {
    const w = await finished();
    expect((await w.end('finish', w.bob.headers)).status).toBeGreaterThanOrEqual(403);
    // Looking at its pictures again calls a model, so it is its owner's to ask too.
    expect((await w.t.json(`/api/v1/plans/${w.sprint}/review/check`, { method: 'POST', headers: w.bob.headers })).status).toBeGreaterThanOrEqual(403);
    expect(await w.asks(w.sprint)).toBe(true);
    expect((await w.end('skip')).status).toBe(200);
    expect(await w.asks(w.sprint)).toBe(false);
    // Closed with no run, and run with nothing in it.
    for (const [key, path] of [[w.idle, ['closed']], [w.next, ['running', 'closed']]] as const) {
      for (const to of path) await move(w.t.ctx, w.p, key, { to, note: 'Not needed.' }, `${key}-${to}`).catch(() => undefined);
      await goPass(w.t.ctx, w.p.orgId);
      expect((await findItem(w.t.ctx, w.p, key)).item.review).toBeNull();
    }
  });

  test("a finding against a drawing or a rule nobody approved is dropped, and words that are no answer are no all-clear", () => {
    const drawings = [{ id: 'f1', key: 'BW-1' }];
    const lines = new Map([['SHOP-2001', 'A page has one main button.']]);
    const said = (findings: unknown[]) => findingsIn(JSON.stringify({ findings }), drawings, lines, 'Shop');
    expect(said([{ says: 'Two main buttons.', line: 'SHOP-2001' }, { says: 'Made up.', line: 'SHOP-9999' }, { says: 'No such drawing.', drawing: 4 }, { says: 'The title is gone.', drawing: 1 }])?.map((f) => f.says)).toEqual(['Two main buttons.', 'The title is gone.']);
    expect(findingsIn('I could not open the picture.', drawings, lines, 'Shop')).toBeUndefined();
  });
});

test('a person whose request shipped reads what they got beside what they asked, and nobody else does', async () => {
  const w = await finished();
  await w.t.json(`/api/v1/workspaces/${w.own.slug}/documents`, { method: 'POST', headers: w.ada.headers, body: JSON.stringify({ yaml: 'title: Asks\nkind: { prefix: REQ, name: Asks, base: request }\nviews: []\n' }) });
  const ask = (await put(w.t.ctx, w.p, { kind: `${w.own.slug}/asks`, title: 'Show me the price', labels: { type: 'change' } }, 'ask')).key;
  await link(w.t.ctx, w.p, ask, { rel: 'proof', target: w.shown }, 'ask-proof');
  await move(w.t.ctx, w.p, ask, { to: 'resolved', note: 'It shipped.' }, 'ask-done');
  const f = await findItem(w.t.ctx, w.p, ask);
  expect((await askedGot(w.t.ctx, w.p, f))?.got.map((g) => [g.by.key, g.screens.map((s) => [s.name, !!s.before])])).toEqual([[w.shown, [['Price board', true]]]]);
  expect(await askedGot(w.t.ctx, { ...w.p, userId: w.bob.principal.userId }, f)).toBeUndefined();
});

/** A program's space with its standard, and a sprint of its work that Ada, who may rule there, ran and finished. */
async function programSprint() {
  const t = await desk();
  const { ada, p } = t.made;
  const post = (path: string, body: unknown) => t.json(path, { method: 'POST', headers: ada.headers, body: JSON.stringify(body) });
  const boss = await t.bearer('boss', { admin: true });
  await post('/api/v1/workspaces', { name: 'Shop' });
  const shop = ((await t.json('/api/v1/workspaces', { headers: ada.headers })).body['workspaces'] as { id: string; slug: string }[]).find((w) => w.slug === 'shop')!;
  await post('/api/v1/workspaces/shop/registries', { prefix: 'SHOP', name: 'Shop decisions' });
  const admin = await person(t, boss.headers);
  await admin.call('vantage_write', { writes: [{ address: 'scopes', text: 'source: hub\nscopes:\n  - { id: checkout, name: Checkout, kind: program, steward: ada@example.com }\nworkspaces:\n  shop: checkout\n' }] });
  await listsFor(t.ctx, shop.id);
  const [done, plan] = [(await put(t.ctx, p, { kind: 'shop/tasks', title: 'Show the total', owner: 'me' }, 'total')).key, (await put(t.ctx, p, { kind: 'shop/plans', title: 'Shop sprint' }, 'shop-sprint')).key];
  await put(t.ctx, p, { item: done, plan }, 'in-shop');
  await move(t.ctx, p, plan, { to: 'running' }, 'run-shop');
  await move(t.ctx, p, done, { to: 'done' }, 'done-shop');
  await goPass(t.ctx, p.orgId);
  await goPass(t.ctx, p.orgId);
  const page = async (who = p) => (await reviewPageOf(t.ctx, who, (await findItem(t.ctx, p, plan)).item, 'shop'))!;
  const lines = async () => (await t.ctx.db.query<{ line: string; status: string }>("select position ->> 'line' as line, status from decisions order by number")).map((r) => [r.line, r.status]);
  return { t, ada, p, plan, done, post, page, lines };
}

test('a comment kept as a rule joins the standard once however often it is sent, and one on the whole sprint makes no work', async () => {
  const w = await programSprint();
  expect((await w.page()).rules?.of).toBe('Checkout');
  const say = (id: string, anchor: unknown, body: string) => w.t.json(`/api/v1/me/comments/${id}`, { method: 'PUT', headers: w.ada.headers, body: JSON.stringify({ page: reviewLayer('shop', w.plan), title: 'Shop sprint', anchor, body, pictures: [], rule: true }) });
  await say('c_wholerule01', { kind: 'sprint', key: w.plan, title: 'Shop sprint' }, 'A list never hides two rows');
  await say('c_piecerule02', { kind: 'work', key: w.done, title: 'Show the total' }, 'A total names its currency');
  await Promise.all([w.post(`/api/v1/plans/${w.plan}/review`, { act: 'finish' }), w.post(`/api/v1/plans/${w.plan}/review`, { act: 'finish' })]);
  expect(await w.lines()).toEqual([['A list never hides two rows', 'accepted'], ['A total names its currency', 'accepted']]);
  expect((await w.page()).made?.map((m) => [m.words, !!m.work, m.rule?.standard])).toEqual([['A list never hides two rows', false, 'Checkout'], ['A total names its currency', true, 'Checkout']]);
});

test("a rule typed on the review is its owner's alone, and an undo leaves the standard as it was", async () => {
  const w = await programSprint();
  const body = JSON.stringify({ line: 'A price shows its tax' });
  expect((await w.t.json(`/api/v1/plans/${w.plan}/rules`, { method: 'POST', headers: w.t.made.bob.headers, body })).status).toBeGreaterThanOrEqual(403);
  const kept = await w.t.json(`/api/v1/plans/${w.plan}/rules`, { method: 'POST', headers: w.ada.headers, body });
  expect([kept.status, kept.body['line'], await w.lines()]).toEqual([201, 'A price shows its tax', [['A price shows its tax', 'accepted']]]);
  expect((await w.post(`/api/v1/decisions/${String(kept.body['ref'])}/discard`, {})).status).toBe(200);
  expect(await w.lines()).toEqual([]);
});

test('a sprint\'s minutes that miss its total, or read another way than the piece built in them', () => {
  const lane = (built: number[], you: number[] = []) => ({ built: [{ from: built[0]! * 1000, to: built[1]! * 1000 }], you: you.length ? [{ from: you[0]! * 1000, to: you[1]! * 1000 }] : [], other: [] });
  // 6 minutes and 23 seconds built, 26 seconds between steps.
  const one = lane([19, 402]);
  expect(partsOf(clockOf([one], { from: 0, to: 409_000 }))).toEqual({ built: minutesOf(covered(one.built)), you: 0, other: 0, idle: 1, total: 7 });
  // Two pieces at once are one stretch of building, and an ask waits only where nobody builds.
  expect(partsOf(clockOf([lane([0, 600]), lane([300, 900], [600, 1200])], { from: 0, to: 1_200_000 }))).toEqual({ built: 15, you: 5, other: 0, idle: 0, total: 20 });
  for (let a = 10; a < 200; a += 17) for (let b = 10; b < 200; b += 13) {
    const { total, ...parts } = partsOf(clockOf([lane([0, a], [a, a + b])], { from: 0, to: (a + b + (a % 3) * 9) * 1000 }));
    expect(Object.values(parts).reduce((x, y) => x + y, 0)).toBe(total);
  }
});
