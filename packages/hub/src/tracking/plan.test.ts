import { describe, expect, test } from 'bun:test';
import { roadmapOf } from './roadmap-view.ts';
import { testApp, workPage } from '../testing.ts';
import { DEFAULT_ORG } from '../auth/authenticate.ts';
import { agent } from '../mcp/testing.ts';
import { silentLogger } from '../log.ts';
import { HttpError } from '../http.ts';
import { findItem } from './access.ts';
import { find, get } from './read.ts';
import { hold, link, move, put } from './write.ts';
import { rankBetween } from './rank.ts';
import { relayKinds } from './register.ts';
import { itemOutline, kindOutline } from '../text/items.ts';

/** A roadmap item's cost seen in use, which the gate into now asks for (ORC-0072). */
const SEEN = '## Seen in use\n\nA buyer waited on the prices.\n';

const ROADMAP = `title: Shop roadmap
kind: { prefix: RM, name: Shop roadmap, base: roadmap-item, parts: [RM, SW] }
views: []
`;
const WORK = `title: Shop work
kind: { prefix: SW, name: Shop work, base: work-item }
views: []
`;
const MILESTONES = `title: Shop milestones
kind: { prefix: RMM, name: Shop milestones, base: milestone }
views: []
`;

async function seeded() {
  const t = await testApp();
  const me = await t.bearer('author');
  const ws = ((await t.json('/api/v1/workspaces', { headers: me.headers })).body['workspaces'] as { slug: string }[])[0]!;
  for (const yaml of [ROADMAP, WORK, MILESTONES]) expect((await t.json(`/api/v1/workspaces/${ws.slug}/documents`, { method: 'POST', headers: me.headers, body: JSON.stringify({ yaml }) })).status).toBe(201);
  return { t, me, p: me.principal, ws };
}

const refused = async (run: Promise<unknown>): Promise<HttpError> => {
  try {
    await run;
  } catch (err) {
    if (err instanceof HttpError) return err;
    throw err;
  }
  throw new Error('it was not refused');
};

const keys = async (s: Awaited<ReturnType<typeof seeded>>, kind: string): Promise<string[]> => (await find(s.t.ctx, s.p, { kinds: [kind], limit: 100 })).rows.map((r) => r.key);
const card = async (s: Awaited<ReturnType<typeof seeded>>, key: string) => {
  const [c] = await get(s.t.ctx, s.p, [key]);
  if (!c || !('card' in c)) throw new Error(`no card for ${key}`);
  return c.card;
};

describe('a rank fits between any two', () => {
  test('a hundred places at the front, the back, and one gap stay in order', () => {
    let ranks = [rankBetween('', null)];
    for (let i = 0; i < 100; i++) ranks = [rankBetween('', ranks[0]!), ...ranks, rankBetween(ranks[ranks.length - 1]!, null)];
    let lo = ranks[0]!, hi = ranks[1]!;
    for (let i = 0; i < 100; i++) {
      const mid = rankBetween(lo, hi);
      expect(lo < mid && mid < hi).toBe(true);
      hi = mid;
    }
    expect([...ranks].sort()).toEqual(ranks);
    expect(ranks.every((r) => !r.endsWith('0'))).toBe(true);
  });
});

describe('items keep an order inside a horizon', () => {
  test('a place rewrites one row, and every list of the kind shows horizon, then place, then newest', async () => {
    const s = await seeded();
    const { t, p } = s;
    for (const [i, h] of (['now', 'now', 'now', 'next'] as const).entries()) await put(t.ctx, p, { kind: 'RM', title: `Outcome ${i + 1}`, owner: 'me', body: SEEN, labels: { horizon: h } }, `r${i}`);
    expect(await keys(s, 'RM')).toEqual(['AUTH-3', 'AUTH-2', 'AUTH-1', 'AUTH-4']);
    expect((await put(t.ctx, p, { item: 'AUTH-1', place: 'first' }, 'p1')).line).toBe('saved AUTH-1 (placed first in now)');
    expect(await keys(s, 'RM')).toEqual(['AUTH-1', 'AUTH-3', 'AUTH-2', 'AUTH-4']);
    await put(t.ctx, p, { item: 'AUTH-2', place: { after: 'AUTH-1' } }, 'p2');
    expect(await keys(s, 'RM')).toEqual(['AUTH-1', 'AUTH-2', 'AUTH-3', 'AUTH-4']);
    const placed = async (): Promise<number> => Number((await t.ctx.db.query<{ n: number }>("select count(*)::int as n from item_events where type = 'placed'"))[0]!.n);
    const before = await placed();
    await put(t.ctx, p, { item: 'AUTH-3', place: { before: 'AUTH-2' } }, 'p3');
    expect(await placed()).toBe(before + 1);
    expect(await keys(s, 'RM')).toEqual(['AUTH-1', 'AUTH-3', 'AUTH-2', 'AUTH-4']);
    const outline = await kindOutline(t.ctx, p, 'RM', undefined);
    expect(outline).toContain('items, by horizon, then in their place, then newest first (4):');
    expect(outline.indexOf('[AUTH-3 ')).toBeLessThan(outline.indexOf('[AUTH-2 '));
    expect(await kindOutline(t.ctx, p, 'SW', undefined)).toContain('items, in their place, then newest first (0):');
  });

  test('a place beside an item in another horizon is refused, and with the horizon in the same put it moves there', async () => {
    const s = await seeded();
    const { t, p } = s;
    await put(t.ctx, p, { kind: 'RM', title: 'Now', owner: 'me', body: SEEN, labels: { horizon: 'now' } }, 'r1');
    await put(t.ctx, p, { kind: 'RM', title: 'Next', owner: 'me', body: SEEN, labels: { horizon: 'next' } }, 'r2');
    expect((await refused(put(t.ctx, p, { item: 'AUTH-2', place: { before: 'AUTH-1' } }, 'p1'))).message).toContain('set horizon in the same put');
    expect((await refused(put(t.ctx, p, { item: 'AUTH-2', place: { before: 'AUTH-2' } }, 'p2'))).message).toContain('beside itself');
    expect((await put(t.ctx, p, { item: 'AUTH-2', labels: { horizon: 'now' }, place: { before: 'AUTH-1' } }, 'p3')).line).toBe('saved AUTH-2 (labels, placed before AUTH-1)');
    expect(await keys(s, 'RM')).toEqual(['AUTH-2', 'AUTH-1']);
    // A horizon set alone puts the item after the ranked ones there, until it is placed.
    await put(t.ctx, p, { item: 'AUTH-2', labels: { horizon: 'next' } }, 'p4');
    expect((await findItem(t.ctx, p, 'AUTH-2')).item.rank).toBeNull();
  });

  test('vantage_item places an item as an event, over HTTP a put takes a place, and a reader who may not edit is refused', async () => {
    const s = await seeded();
    const { t, p, me, ws } = s;
    await put(t.ctx, p, { kind: 'RM', title: 'One', owner: 'me', body: SEEN, labels: { horizon: 'now' } }, 'r1');
    await put(t.ctx, p, { kind: 'RM', title: 'Two', owner: 'me', body: SEEN, labels: { horizon: 'now' } }, 'r2');
    const hub = await agent(t, me.headers);
    expect(await hub.call('vantage_tool', { tool: 'vantage_item', arguments: { actions: [{ item: 'AUTH-1', place: 'first' }] } })).toBe('saved [AUTH-1 (One)](http://hub.test/w/author/work/AUTH-1) (placed first in now)');
    expect(await hub.call('vantage_read', { addresses: ['AUTH-1#history'] })).toContain(': moved it in the list');
    const http = await t.json('/api/v1/items', { method: 'PUT', headers: { ...me.headers, 'idempotency-key': 'h1' }, body: JSON.stringify({ item: 'AUTH-2', place: { before: 'AUTH-1' } }) });
    expect(http.body['line']).toBe('saved AUTH-2 (placed before AUTH-1)');
    expect(await keys(s, 'RM')).toEqual(['AUTH-2', 'AUTH-1']);
    const viewer = await t.bearer('viewer');
    const wsId = (await t.ctx.db.query<{ id: string }>('select id from workspaces where slug = $1', [ws.slug]))[0]!.id;
    await t.ctx.db.query("insert into grants (id, org_id, workspace_id, role, subject_kind, subject_id) values ('g1', $1, $2, 'viewer', 'user', $3)", [DEFAULT_ORG, wsId, viewer.principal.userId]);
    expect((await refused(put(t.ctx, viewer.principal, { item: 'AUTH-1', place: 'first' }, 'v1'))).status).toBe(403);
    // The list answers the items in their place, and says who may move them; only a writer's rows are picked and drag.
    const seen = (await workPage(t, `/w/${ws.slug}?tab=work&kind=RM&view=list`, viewer.headers)).list;
    expect(seen?.display.view).toBe('list');
    expect(seen?.source).toMatchObject({ pick: false, author: false });
    expect((await roadmapOf(t.ctx, viewer.principal, 'RM')).author).toBe(false);
    const mine = (await workPage(t, `/w/${ws.slug}?tab=work&kind=RM&view=list`, me.headers)).list;
    expect(mine?.source).toMatchObject({ pick: true, author: true });
    expect(mine?.source.rows.every((r) => r.movable)).toBe(true);
    const read = await roadmapOf(t.ctx, me.principal, 'RM');
    expect(read.author).toBe(true);
    expect(read.items.map((i) => i.key)).toEqual(['AUTH-2', 'AUTH-1']);
  });

  test('a roadmap opens on Focus, its Builders, Initiatives, and Timeline a tab away, a link made before opens the timeline, and the filter keeps the view', async () => {
    const { t, p, ws, me } = await seeded();
    await put(t.ctx, p, { kind: 'RM', title: 'The cache ships', owner: 'me', body: SEEN, labels: { horizon: 'now' } }, 'l1');
    const page = (q: string) => workPage(t, `/w/${ws.slug}?tab=work&kind=RM${q}`, me.headers);
    const opened = (await page('')).list;
    expect(opened?.display.view).toBe('focus');
    expect(opened?.source.options.views).toEqual(['focus', 'schedule', 'initiatives', 'timeline', 'list', 'table']);
    // Each of the three is the roadmap surface as a view of the tab (VAN-3168).
    expect(opened?.source.mount?.schedule).toMatchObject({ look: 'schedule', view: true });
    expect(opened?.source.mount?.initiatives).toMatchObject({ look: 'initiatives', view: true });
    // A roadmap kind has no board and no path now (VAN-3125): a link to its board opens the default, one to its path the timeline.
    expect((await page('&look=board')).list?.display.view).toBe('focus');
    expect((await page('&look=path')).list?.display.view).toBe('timeline');
    const timeline = (await page('&look=timeline')).list;
    expect(timeline?.display.view).toBe('timeline');
    expect(timeline?.source.mount?.timeline?.look).toBe('timeline');
    const list = await page('&view=list');
    expect(list.list?.display.view).toBe('list');
    expect(list.filter.keep['view']).toBe('list');
  });
});

describe('an item has a start and an end', () => {
  test('an end before its start is refused, whether it comes with the item or later', async () => {
    const s = await seeded();
    const { t, p } = s;
    expect((await refused(put(t.ctx, p, { kind: 'RM', title: 'Backwards', labels: { start: '2026-03-01', end: '2026-02-01' } }, 'r1'))).message).toBe('end 2026-02-01 is before start 2026-03-01; an item ends on or after the day it starts');
    await put(t.ctx, p, { kind: 'RM', title: 'Forwards', labels: { start: '2026-03-01', end: '2026-03-01' } }, 'r2');
    expect((await refused(put(t.ctx, p, { item: 'AUTH-1', labels: { end: '2026-02-28' } }, 'r3'))).message).toContain('is before start 2026-03-01');
  });

  test('a parent spans its parts, earliest start to latest end, and its own labels stay its own', async () => {
    const s = await seeded();
    const { t, p, me } = s;
    await put(t.ctx, p, { kind: 'RM', title: 'The cache ships' }, 'r1');
    await put(t.ctx, p, { kind: 'RM', title: 'Build it', parent: 'AUTH-1', labels: { start: '2026-01-05', end: '2026-02-01' } }, 'r2');
    await put(t.ctx, p, { kind: 'RM', title: 'Roll it out', parent: 'AUTH-1', labels: { start: '2026-01-20', end: '2026-02-20' } }, 'r3');
    await put(t.ctx, p, { kind: 'RM', title: 'Tune it', parent: 'AUTH-3', labels: { end: '2026-03-01' } }, 'r4');
    await put(t.ctx, p, { kind: 'RM', title: 'Promised alone', labels: { promised: '2026-02-10' } }, 'r5');
    const c = await card(s, 'AUTH-1');
    expect(c.span).toEqual({ start: '2026-01-05', end: '2026-03-01', parts: 3 });
    // Filed with no cost seen in use, it lands in later (VAN-3164).
    expect(c.labels).toEqual({ horizon: 'later' });
    expect(await itemOutline(t.ctx, p, 'AUTH-1')).toContain('span: 2026-01-05 to 2026-03-01, from 3 parts');
    expect(await kindOutline(t.ctx, p, 'RM', undefined)).toContain('span 2026-01-05..2026-03-01');
    const hub = await agent(t, me.headers);
    const text = await hub.call('vantage_read', { addresses: ['AUTH-1'] });
    expect(text).toContain('span: 2026-01-05 to 2026-03-01, from 3 parts');
    // The text read back writes nothing: the span is the hub's, not a field the item holds.
    expect(await hub.call('vantage_write', { writes: [{ address: 'AUTH-1', text: text.slice(text.indexOf('---')) }] })).toContain('unchanged');
    // The roadmap's timeline draws the plan: a parent over its parts' span, a part on its own dates, a promise on its day.
    const items = new Map((await roadmapOf(t.ctx, p, 'RM')).items.map((i) => [i.key, i]));
    expect(items.get('AUTH-1')?.planned).toEqual({ start: '2026-01-05', end: '2026-03-01' });
    expect(items.get('AUTH-2')?.planned).toEqual({ start: '2026-01-05', end: '2026-02-01' });
    expect(items.get('AUTH-5')?.promised).toBe('2026-02-10');
  });

  test('a kind registered before its base gained start and end is laid over the base again after the migrations', async () => {
    const s = await seeded();
    const { t } = s;
    await t.ctx.db.query("update item_kinds set definition = jsonb_set(definition, '{labels}', (select jsonb_agg(l) from jsonb_array_elements(definition -> 'labels') l where l ->> 'name' not in ('start', 'end'))) where address like '%/shop-roadmap'");
    expect(await relayKinds(t.ctx.db, silentLogger)).toBe(1);
    const def = (await t.ctx.db.query<{ definition: { labels: { name: string }[] } }>("select definition from item_kinds where id = (select kind_id from key_codes where code = 'RM')"))[0]!.definition;
    expect(def.labels.map((l) => l.name)).toEqual(['short', 'horizon', 'promised', 'start', 'end', 'due']);
    expect(await relayKinds(t.ctx.db, silentLogger)).toBe(0);
  });
});

describe('a milestone gathers items to one date', () => {
  test('toward names only a milestone, and the milestone rolls up its items with the ones at risk', async () => {
    const s = await seeded();
    const { t, p } = s;
    await put(t.ctx, p, { kind: 'RMM', title: 'Checkout is live', labels: { date: '2026-03-01' } }, 'm1');
    await put(t.ctx, p, { kind: 'RM', title: 'On time', labels: { end: '2026-02-15' } }, 'r1');
    await put(t.ctx, p, { kind: 'RM', title: 'Late', labels: { end: '2026-03-10' } }, 'r2');
    await put(t.ctx, p, { kind: 'RM', title: 'Waits on the late one', labels: { end: '2026-02-20' } }, 'r3');
    await put(t.ctx, p, { kind: 'SW', title: 'No end' }, 'w1');
    expect((await refused(link(t.ctx, p, 'AUTH-3', { rel: 'toward', target: 'AUTH-2' }, 'x1'))).message).toContain('AUTH-2 is neither a milestone nor a goal');
    for (const [i, k] of ['AUTH-2', 'AUTH-3', 'AUTH-4', 'AUTH-5'].entries()) expect((await link(t.ctx, p, k, { rel: 'toward', target: 'AUTH-1' }, `l${i}`)).line).toStartWith(`${k} toward AUTH-1`);
    await link(t.ctx, p, 'AUTH-4', { rel: 'waits-on', target: 'AUTH-3' }, 'w2');
    const c = await card(s, 'AUTH-1');
    expect(c.milestone?.status).toBe('at risk');
    expect(c.milestone?.counts).toEqual({ 'not-started': 4, 'in-progress': 0, done: 0, parked: 0 });
    expect(c.milestone?.atRisk).toEqual([
      { key: 'AUTH-3', why: 'it ends 2026-03-10, after 2026-03-01' },
      { key: 'AUTH-4', why: 'it waits on AUTH-3, which ends 2026-03-10' },
      { key: 'AUTH-5', why: 'it has no end date' },
    ]);
    expect(await itemOutline(t.ctx, p, 'AUTH-1')).toContain('milestone: at risk: 4 items toward it (4 not started), due 2026-03-01; at risk: AUTH-3 (it ends 2026-03-10, after 2026-03-01)');
    await put(t.ctx, p, { item: 'AUTH-3', labels: { end: '2026-02-25' } }, 'e1');
    await put(t.ctx, p, { item: 'AUTH-5', title: 'No end' }, 'e2');
    await link(t.ctx, p, 'AUTH-5', { rel: 'toward', target: 'AUTH-1', remove: true }, 'u1');
    expect((await card(s, 'AUTH-1')).milestone?.status).toBe('on track');
  });

  test('a milestone ships when every item toward it has shipped, and the roadmap ends at it', async () => {
    const s = await seeded();
    const { t, p } = s;
    await put(t.ctx, p, { kind: 'RMM', title: 'Checkout is live', labels: { date: '2026-03-01' } }, 'm1');
    await put(t.ctx, p, { kind: 'SW', title: 'Pay page' }, 'w1');
    await put(t.ctx, p, { kind: 'SW', title: 'Receipts' }, 'w2');
    for (const k of ['AUTH-2', 'AUTH-3']) await link(t.ctx, p, k, { rel: 'toward', target: 'AUTH-1' }, `l-${k}`);
    const state = async (): Promise<string> => (await findItem(t.ctx, p, 'AUTH-1')).item.state;
    expect((await move(t.ctx, p, 'AUTH-2', { to: 'doing' }, 'a1')).line).toContain('by its proof, AUTH-1 moved');
    expect(await state()).toBe('building');
    for (const k of ['AUTH-2', 'AUTH-3']) {
      if (k === 'AUTH-3') await move(t.ctx, p, k, { to: 'doing' }, 'a2');
      await hold(t.ctx, p, k, 'me', `h-${k}`);
      await move(t.ctx, p, k, { to: 'done' }, `d-${k}`);
    }
    expect(await state()).toBe('shipped');
    expect((await card(s, 'AUTH-1')).milestone?.status).toBe('done');
    await put(t.ctx, p, { kind: 'RM', title: 'Checkout initiative', labels: { start: '2026-01-10', end: '2026-02-20' } }, 'r1');
    await link(t.ctx, p, 'AUTH-4', { rel: 'toward', target: 'AUTH-1' }, 'l3');
    // New work toward it never reopens the milestone (VAN-3130): a person does, with a note, and the roadmap ends at it, at its date.
    expect(await state()).toBe('shipped');
    await move(t.ctx, p, 'AUTH-1', { to: 'building', note: 'Checkout needs its initiative first' }, 'o1');
    expect(await state()).toBe('building');
    expect((await roadmapOf(t.ctx, p, 'RM')).milestone).toMatchObject({ key: 'AUTH-1', title: 'Checkout is live', date: '2026-03-01', toward: ['AUTH-4'] });
  });

  test('a roadmap draws every open milestone its items work toward, soonest first, each with its own work', async () => {
    const { t, p } = await seeded();
    await put(t.ctx, p, { kind: 'RMM', title: 'Beta', labels: { date: '2026-05-01' } }, 'm1');
    await put(t.ctx, p, { kind: 'RMM', title: 'Launch', labels: { date: '2026-04-01' } }, 'm2');
    await put(t.ctx, p, { kind: 'RM', title: 'Search' }, 'r1');
    await put(t.ctx, p, { kind: 'RM', title: 'Checkout' }, 'r2');
    await link(t.ctx, p, 'AUTH-3', { rel: 'toward', target: 'AUTH-1' }, 'l1');
    await link(t.ctx, p, 'AUTH-4', { rel: 'toward', target: 'AUTH-2' }, 'l2');
    const r = await roadmapOf(t.ctx, p, 'RM');
    expect(r.milestones?.map((m) => [m.title, m.toward])).toEqual([['Launch', ['AUTH-4']], ['Beta', ['AUTH-3']]]);
    expect(r.milestone?.title).toBe('Launch');
  });
});
