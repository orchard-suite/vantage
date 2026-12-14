import { describe, expect, test } from 'bun:test';
import { pageModel, testApp } from '../testing.ts';
import type { WidgetKind } from '../widgets/kinds.ts';
import type { TodayModel, WidgetData } from './today-model.ts';

const YEAR = new Date().getUTCFullYear();

/** Ada, with two questions waiting on her from Bob, a goal of hers for the year, and a program she stewards. */
async function seeded() {
  const t = await testApp();
  const ada = await t.bearer('ada');
  const bob = await t.bearer('bob');
  const call = async (headers: Record<string, string>, method: string, path: string, body?: unknown): Promise<void> => {
    const r = await t.json(`/api/v1${path}`, { method, headers: { 'idempotency-key': crypto.randomUUID(), ...headers }, ...(body !== undefined ? { body: JSON.stringify(body) } : {}) });
    if (r.status >= 300) throw new Error(`${method} ${path} answered ${r.status}: ${JSON.stringify(r.body)}`);
  };
  await call(ada.headers, 'POST', '/workspaces', { name: 'Shop' });
  await call(ada.headers, 'POST', '/workspaces/shop/documents', { yaml: 'title: Shop work\nkind: { prefix: SW, name: Shop work, base: work-item }\nviews: []\n' });
  await call(ada.headers, 'POST', '/workspaces/shop/documents', { yaml: 'title: Shop goals\nkind: { prefix: SG, name: Shop goals, base: goal }\nviews: []\n' });
  await call(ada.headers, 'POST', '/workspaces/shop/grants', { role: 'author', subjectKind: 'user', subjectId: bob.principal.userId });
  await call(ada.headers, 'PUT', '/scopes', { source: 'hub', scopes: [{ id: 'shop', name: 'Shop', kind: 'program', steward: 'ada@example.com' }], workspaces: { shop: 'shop' } });
  for (const [title, key] of [['Cache the prices', 'SW-1'], ['Print the labels', 'SW-2']] as const) {
    await call(ada.headers, 'PUT', '/items', { kind: 'SW', title, owner: 'ada@example.com' });
    await call(bob.headers, 'POST', `/items/${key}/hold`, { person: 'me' });
    await call(bob.headers, 'POST', `/items/${key}/move`, { to: 'doing' });
    await call(bob.headers, 'POST', `/items/${key}/move`, { ask: `Is ${title.toLowerCase()} done?`, header: 'A question', why: 'The work waits on it.', words: true });
  }
  await call(ada.headers, 'PUT', '/items', { kind: 'SG', title: 'Open the shop', owner: 'ada@example.com', labels: { year: YEAR } });
  const today = async () => (await pageModel(t, '/', ada.headers, 'today')).view;
  return { t, ada, call, today };
}

/** One widget's data from a Today model, by its kind. */
function slot<K extends WidgetKind>(m: TodayModel, kind: K): WidgetData[K] | undefined {
  const w = m.widgets.find((x) => x.kind === kind);
  return w?.data as WidgetData[K] | undefined;
}

describe('Today', () => {
  test('is home: a line of counts, the asks with their cards, the program, and the goal against pace', async () => {
    const { today } = await seeded();
    const m = await today();
    expect(m.counts).toMatchObject({ asks: 2, goals: 1 });
    expect(m.widgets.map((w) => [w.kind, w.size, w.place])).toEqual([
      ['day', 'l', 'top'],
      ['asks', 'm', 'main'],
      ['sprout', 'm', 'main'],
      ['agents', 'm', 'side'],
      ['goals', 'm', 'side'],
      ['upkeep', 'm', 'side'],
      ['shipped', 'm', 'side'],
      ['programs', 'm', 'side'],
    ]);
    const asks = slot(m, 'asks')!;
    expect([asks.total, asks.lanes.answer]).toEqual([2, 2]);
    expect(asks.rows.map((a) => a.row.key).sort()).toEqual(['SW-1', 'SW-2']);
    // Each ask carries its card, so it is answered in place: a question by its answer form.
    expect(asks.rows.map((a) => (a.stage?.form === 'question' ? a.stage.card.text : null)).sort()).toEqual(['Is cache the prices done?', 'Is print the labels done?']);
    expect(slot(m, 'programs')!.rows).toMatchObject([{ scope: 'shop', name: 'Shop', href: '/program/shop', split: { 'in-progress': 2 } }]);
    const goals = slot(m, 'goals')!;
    expect(goals.year).toBe(YEAR);
    expect(goals.rows).toMatchObject([{ title: 'Open the shop', progress: 0 }]);
    expect(goals.rows[0]!.behind).toBe(goals.rows[0]!.pace! > 0.125);
    expect(slot(m, 'sprout')!.questions).toContain('Which ask should I clear first?');
    expect(slot(m, 'shipped')!.hours).toHaveLength(24);
  });

  test("judges each goal against its own period's pace, never the year's (VAN-3159)", async () => {
    const { ada, call, today } = await seeded();
    // One whose period ended on the year's first day, and one whose period starts on its last.
    await call(ada.headers, 'PUT', '/items', { kind: 'SG', title: 'Paint the sign', owner: 'ada@example.com', labels: { start: `${YEAR}-01-01`, end: `${YEAR}-01-01` } });
    await call(ada.headers, 'PUT', '/items', { kind: 'SG', title: 'Plan the fair', owner: 'ada@example.com', labels: { start: `${YEAR}-12-31`, end: `${YEAR + 1}-12-31` } });
    const m = await today();
    const rows = new Map(slot(m, 'goals')!.rows.map((r) => [r.title, r]));
    expect(rows.get('Paint the sign')).toMatchObject({ pace: 1, behind: true });
    expect(rows.get('Plan the fair')!.pace).toBeLessThan(0.01);
    expect(rows.get('Plan the fair')!.behind).toBe(false);
    expect(m.counts.behind).toBe([...rows.values()].filter((r) => r.behind).length);
  });

  test('keeps the widgets a person hid and the sizes they picked, and still counts what a hidden one holds', async () => {
    const { ada, call, today } = await seeded();
    await call(ada.headers, 'PUT', '/me/prefs', { 'today.widgets': { hidden: ['programs', 'goals'], sizes: { asks: 'l', day: 's' } } });
    const m = await today();
    expect(m.hidden).toEqual(['goals', 'programs']);
    expect(m.widgets.map((w) => [w.kind, w.size, w.place])).toEqual([
      ['day', 's', 'side'],
      ['asks', 'l', 'main'],
      ['sprout', 'm', 'main'],
      ['agents', 'm', 'side'],
      ['upkeep', 'm', 'side'],
      ['shipped', 'm', 'side'],
    ]);
    expect(m.counts.goals).toBe(1);
  });

  test("brings a person's arranged sections across as widgets", async () => {
    const { t, ada, today } = await seeded();
    await t.ctx.db.query(`insert into person_prefs (user_id, name, value) values ($1, 'today.sections', '{"order":["goals"],"hidden":["ask","shipped"]}')`, [ada.principal.userId]);
    const sql = await Bun.file(new URL('../../migrations/0206_today_widgets.sql', import.meta.url)).text();
    await t.ctx.db.exec(sql);
    expect((await today()).hidden).toEqual(['sprout', 'shipped']);
  });

  test('opens on Today by default, and on the Inbox or My work for a person who picked it, from outside the hub', async () => {
    const { t, ada, call } = await seeded();
    const outside = { ...ada.headers, 'sec-fetch-site': 'none' };
    expect((await t.app.request('/', { headers: outside })).status).toBe(200);
    await call(ada.headers, 'PUT', '/me/prefs', { 'start.page': 'inbox' });
    const r = await t.app.request('/', { headers: outside });
    expect([r.status, r.headers.get('location')]).toEqual([302, '/inbox']);
    await call(ada.headers, 'PUT', '/me/prefs', { 'start.page': 'mine' });
    const mine = await t.app.request('/', { headers: outside });
    expect([mine.status, mine.headers.get('location')]).toEqual([302, '/mine']);
    expect((await t.app.request('/', { headers: { ...ada.headers, 'sec-fetch-site': 'same-origin' } })).status).toBe(200);
  });
});
