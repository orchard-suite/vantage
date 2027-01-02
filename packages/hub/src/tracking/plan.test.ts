import { describe, expect, test } from 'bun:test';
import { roadmapOf } from './roadmap-view.ts';
import { world } from '../testing.ts';
import { DEFAULT_ORG } from '../auth/authenticate.ts';
import { agent } from '../mcp/testing.ts';
import { silentLogger } from '../log.ts';
import { HttpError } from '../http.ts';
import { findItem } from './access.ts';
import { find, get } from './read.ts';
import { hold, link, move, put } from './write.ts';
import { rankBetween } from './rank.ts';
import { relayKinds } from './register.ts';
import { kindOutline } from '../text/items.ts';

/** A roadmap item's cost seen in use, as ORC-0072 asks of work filed from use. */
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

/** A space with a roadmap, its work, and its milestones, and nothing in them. */
const shop = world(async (t) => {
  const me = await t.bearer('author');
  const ws = ((await t.json('/api/v1/workspaces', { headers: me.headers })).body['workspaces'] as { slug: string }[])[0]!;
  for (const yaml of [ROADMAP, WORK, MILESTONES]) expect((await t.json(`/api/v1/workspaces/${ws.slug}/documents`, { method: 'POST', headers: me.headers, body: JSON.stringify({ yaml }) })).status).toBe(201);
  return { me, ws };
});

async function seeded() {
  const t = await shop();
  const { me, ws } = t.made;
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

/** A draft plan in the seeded space: what joins it is next (VAN-3211). */
const draft = async (s: Awaited<ReturnType<typeof seeded>>): Promise<string> => (await put(s.t.ctx, s.p, { kind: `${s.ws.slug}/plans`, title: 'Sprint 1' }, 'sprint')).key;

describe('items keep an order inside a horizon', () => {
  test('a place rewrites one row, and every list of the kind shows horizon, then place, then newest', async () => {
    const s = await seeded();
    const { t, p } = s;
    for (const i of [0, 1, 2, 3]) await put(t.ctx, p, { kind: 'RM', title: `Outcome ${i + 1}`, owner: 'me', body: SEEN }, `r${i}`);
    const sprint = await draft(s);
    for (const key of ['AUTH-1', 'AUTH-2', 'AUTH-3']) await put(t.ctx, p, { item: key, plan: sprint }, `in-${key}`);
    expect(await keys(s, 'RM')).toEqual(['AUTH-3', 'AUTH-2', 'AUTH-1', 'AUTH-4']);
    await put(t.ctx, p, { item: 'AUTH-1', place: 'first' }, 'p1');
    expect(await keys(s, 'RM')).toEqual(['AUTH-1', 'AUTH-3', 'AUTH-2', 'AUTH-4']);
    await put(t.ctx, p, { item: 'AUTH-2', place: { after: 'AUTH-1' } }, 'p2');
    expect(await keys(s, 'RM')).toEqual(['AUTH-1', 'AUTH-2', 'AUTH-3', 'AUTH-4']);
    const placed = async (): Promise<number> => Number((await t.ctx.db.query<{ n: number }>("select count(*)::int as n from item_events where type = 'placed'"))[0]!.n);
    const before = await placed();
    await put(t.ctx, p, { item: 'AUTH-3', place: { before: 'AUTH-2' } }, 'p3');
    expect(await placed()).toBe(before + 1);
    expect(await keys(s, 'RM')).toEqual(['AUTH-1', 'AUTH-3', 'AUTH-2', 'AUTH-4']);
    const outline = await kindOutline(t.ctx, p, 'RM', undefined);
    expect(outline.indexOf('[AUTH-3 ')).toBeLessThan(outline.indexOf('[AUTH-2 '));
  });

  test('a place beside an item in another horizon is refused with the plan that moves it there', async () => {
    const s = await seeded();
    const { t, p } = s;
    await put(t.ctx, p, { kind: 'RM', title: 'Next', owner: 'me', body: SEEN }, 'r1');
    await put(t.ctx, p, { kind: 'RM', title: 'Later', owner: 'me', body: SEEN }, 'r2');
    const sprint = await draft(s);
    await put(t.ctx, p, { item: 'AUTH-1', plan: sprint }, 'in-1');
    expect((await refused(put(t.ctx, p, { item: 'AUTH-2', place: { before: 'AUTH-1' } }, 'p1'))).message).toContain('put it in a plan to move it nearer');
    expect((await refused(put(t.ctx, p, { item: 'AUTH-2', place: { before: 'AUTH-2' } }, 'p2'))).message).toContain('beside itself');
    await put(t.ctx, p, { item: 'AUTH-2', plan: sprint }, 'p3');
    await put(t.ctx, p, { item: 'AUTH-2', place: { before: 'AUTH-1' } }, 'p4');
    expect(await keys(s, 'RM')).toEqual(['AUTH-2', 'AUTH-1']);
  });

  test('vantage_item and an HTTP put place an item, and a reader who may not edit is refused', async () => {
    const s = await seeded();
    const { t, p, me, ws } = s;
    await put(t.ctx, p, { kind: 'RM', title: 'One', owner: 'me', body: SEEN }, 'r1');
    await put(t.ctx, p, { kind: 'RM', title: 'Two', owner: 'me', body: SEEN }, 'r2');
    const hub = await agent(t, me.headers);
    expect(await hub.call('vantage_tool', { tool: 'vantage_item', arguments: { actions: [{ item: 'AUTH-1', place: 'first' }] } })).toContain('placed first in later');
    await t.json('/api/v1/items', { method: 'PUT', headers: { ...me.headers, 'idempotency-key': 'h1' }, body: JSON.stringify({ item: 'AUTH-2', place: { before: 'AUTH-1' } }) });
    expect(await keys(s, 'RM')).toEqual(['AUTH-2', 'AUTH-1']);
    const viewer = await t.bearer('viewer');
    const wsId = (await t.ctx.db.query<{ id: string }>('select id from workspaces where slug = $1', [ws.slug]))[0]!.id;
    await t.ctx.db.query("insert into grants (id, org_id, workspace_id, role, subject_kind, subject_id) values ('g1', $1, $2, 'viewer', 'user', $3)", [DEFAULT_ORG, wsId, viewer.principal.userId]);
    expect((await refused(put(t.ctx, viewer.principal, { item: 'AUTH-1', place: 'first' }, 'v1'))).status).toBe(403);
    expect((await roadmapOf(t.ctx, viewer.principal, 'RM')).author).toBe(false);
    expect((await roadmapOf(t.ctx, me.principal, 'RM')).author).toBe(true);
  });
});

describe('an item has a start and an end', () => {
  test('an end before its start is refused, whether it comes with the item or later', async () => {
    const s = await seeded();
    const { t, p } = s;
    expect((await refused(put(t.ctx, p, { kind: 'RM', title: 'Backwards', labels: { start: '2026-03-01', end: '2026-02-01' } }, 'r1'))).message).toContain('is before start 2026-03-01');
    await put(t.ctx, p, { kind: 'RM', title: 'Forwards', labels: { start: '2026-03-01', end: '2026-03-01' } }, 'r2');
    expect((await refused(put(t.ctx, p, { item: 'AUTH-1', labels: { end: '2026-02-28' } }, 'r3'))).message).toContain('is before start 2026-03-01');
  });

  test('a parent spans its parts, earliest start to latest end, and its own labels stay its own', async () => {
    const s = await seeded();
    const { t, p, me } = s;
    await put(t.ctx, p, { kind: 'RM', title: 'The cache ships' }, 'r1');
    await put(t.ctx, p, { kind: 'RM', title: 'Build it', parent: 'AUTH-1', labels: { start: '2026-01-05', end: '2026-02-01' } }, 'r2');
    await put(t.ctx, p, { kind: 'RM', title: 'Roll it out', parent: 'AUTH-1', labels: { start: '2026-01-20', end: '2026-02-20' } }, 'r3');
    await put(t.ctx, p, { kind: 'RM', title: 'Tune it', parent: 'AUTH-3', labels: { type: 'task', end: '2026-03-01' } }, 'r4');
    await put(t.ctx, p, { kind: 'RM', title: 'Promised alone', labels: { promised: '2026-02-10' } }, 'r5');
    const c = await card(s, 'AUTH-1');
    expect(c.span).toEqual({ start: '2026-01-05', end: '2026-03-01', parts: 3 });
    // Filed, it lands in the backlog with no horizon of its own to set (VAN-3211).
    expect(c.labels).toEqual({});
    const hub = await agent(t, me.headers);
    const text = await hub.call('vantage_read', { addresses: ['AUTH-1'] });
    expect(text).toContain('2026-01-05 to 2026-03-01');
    // The text read back writes nothing: the span is the hub's, not a field the item holds.
    expect(await hub.call('vantage_write', { writes: [{ address: 'AUTH-1', text: text.slice(text.indexOf('---')) }] })).toContain('unchanged');
    // The roadmap's timeline draws the plan: a parent over its parts' span, a part on its own dates, a promise on its day.
    const items = new Map((await roadmapOf(t.ctx, p, 'RM')).items.map((i) => [i.key, i]));
    expect(items.get('AUTH-1')?.planned).toEqual({ start: '2026-01-05', end: '2026-03-01' });
    expect(items.get('AUTH-2')?.planned).toEqual({ start: '2026-01-05', end: '2026-02-01' });
    expect(items.get('AUTH-5')?.promised).toBe('2026-02-10');
  });

  test('work filed under a part of an epic would make an epic inside an epic: each way in is refused with its fix, and a small task is not', async () => {
    const { t, p } = await seeded();
    const file = async (kind: string, title: string, type: string, parent?: string) => (await put(t.ctx, p, { kind, title, labels: { type }, ...(parent ? { parent } : {}) }, title)).key;
    const epic = await file('RM', 'The cache ships', 'story');
    const part = await file('RM', 'Roll it out', 'story', epic);
    const why = `File this under ${epic} instead`;
    expect((await refused(file('RM', 'Count the hits', 'story', part))).message).toContain(why);
    expect((await refused(file('SW', 'Hits are counted twice', 'bug', part))).message).toContain(why);
    const step = await file('RM', 'Tune it', 'task', part);
    expect((await refused(put(t.ctx, p, { item: step, labels: { type: 'story' } }, 'grow'))).message).toContain(why);
    const loose = await file('SW', 'Count the misses', 'story');
    expect((await refused(link(t.ctx, p, loose, { rel: 'part-of', target: part }, 'l1'))).message).toContain(why);
    // An item that holds work is an epic, so it goes under no other.
    const other = await file('RM', 'Prices load fast', 'story');
    await file('SW', 'Read prices once', 'story', other);
    expect((await refused(put(t.ctx, p, { item: other, parent: epic }, 'move'))).message).toContain('Leave it at the top');
    // The fix it names: out of its epic, the part is an epic that takes work.
    await link(t.ctx, p, part, { rel: 'part-of', target: epic, remove: true }, 'out');
    expect(await file('RM', 'Count the hits', 'story', part)).toBeTruthy();
    // What an import brings stands as its source has it.
    const bringing = { ...p, importing: true as const };
    const deep = (await put(t.ctx, bringing, { kind: 'RM', title: 'Brought part', labels: { type: 'story' }, parent: other, copied: true }, 'i1')).key;
    expect((await put(t.ctx, bringing, { kind: 'RM', title: 'Brought deeper', labels: { type: 'story' }, parent: deep, copied: true }, 'i2')).key).toBeTruthy();
  });

  test('a kind registered before its base gained start and end is laid over the base again after the migrations', async () => {
    const s = await seeded();
    const { t } = s;
    await t.ctx.db.query("update item_kinds set definition = jsonb_set(definition, '{labels}', (select jsonb_agg(l) from jsonb_array_elements(definition -> 'labels') l where l ->> 'name' not in ('start', 'end'))) where address like '%/shop-roadmap'");
    expect(await relayKinds(t.ctx.db, silentLogger)).toBe(1);
    const def = (await t.ctx.db.query<{ definition: { labels: { name: string }[] } }>("select definition from item_kinds where id = (select kind_id from key_codes where code = 'RM')"))[0]!.definition;
    expect(def.labels.map((l) => l.name)).toEqual(['short', 'type', 'feature', 'domain', 'priority', 'promised', 'start', 'end', 'shelf', 'due', 'size']);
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
    expect((await refused(link(t.ctx, p, 'AUTH-3', { rel: 'toward', target: 'AUTH-2' }, 'x1'))).status).toBe(400);
    for (const [i, k] of ['AUTH-2', 'AUTH-3', 'AUTH-4', 'AUTH-5'].entries()) await link(t.ctx, p, k, { rel: 'toward', target: 'AUTH-1' }, `l${i}`);
    await link(t.ctx, p, 'AUTH-4', { rel: 'waits-on', target: 'AUTH-3' }, 'w2');
    const c = await card(s, 'AUTH-1');
    expect(c.milestone?.status).toBe('at risk');
    expect(c.milestone?.counts).toEqual({ 'not-started': 4, 'in-progress': 0, done: 0, parked: 0 });
    expect(c.milestone?.atRisk.map((r) => r.key)).toEqual(['AUTH-3', 'AUTH-4', 'AUTH-5']);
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
    await move(t.ctx, p, 'AUTH-2', { to: 'doing' }, 'a1');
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
