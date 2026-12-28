/** Today, the home page: what it counts, how it judges a goal, and where a person's start page sends them. */
import { describe, expect, test } from 'bun:test';
import { pageModel, world, type TestApp } from '../testing.ts';
import type { WidgetKind } from '../widgets/kinds.ts';
import type { TodayModel, WidgetData } from './today-model.ts';

const YEAR = new Date().getUTCFullYear();

/** Writes through the hub's API, and throws on a refusal. */
const caller = (t: Pick<TestApp, 'json'>) => async (headers: Record<string, string>, method: string, path: string, body?: unknown): Promise<void> => {
  const r = await t.json(`/api/v1${path}`, { method, headers: { 'idempotency-key': crypto.randomUUID(), ...headers }, ...(body !== undefined ? { body: JSON.stringify(body) } : {}) });
  if (r.status >= 300) throw new Error(`${method} ${path} answered ${r.status}: ${JSON.stringify(r.body)}`);
};

/** Ada, with two questions waiting on her from Grace, and goals of hers: one for the year, one whose period ended on its first day, one that starts on its last. */
const shop = world(async (t) => {
  const ada = await t.bearer('ada');
  const grace = await t.bearer('grace');
  const call = caller(t);
  await call(ada.headers, 'POST', '/workspaces', { name: 'Shop' });
  await call(ada.headers, 'POST', '/workspaces/shop/documents', { yaml: 'title: Shop work\nkind: { prefix: SW, name: Shop work, base: work-item }\nviews: []\n' });
  await call(ada.headers, 'POST', '/workspaces/shop/documents', { yaml: 'title: Shop goals\nkind: { prefix: SG, name: Shop goals, base: goal }\nviews: []\n' });
  await call(ada.headers, 'POST', '/workspaces/shop/grants', { role: 'author', subjectKind: 'user', subjectId: grace.principal.userId });
  for (const [title, key] of [['Cache the prices', 'SW-1'], ['Print the labels', 'SW-2']] as const) {
    await call(ada.headers, 'PUT', '/items', { kind: 'SW', title, owner: 'ada@example.com' });
    await call(grace.headers, 'POST', `/items/${key}/hold`, { person: 'me' });
    await call(grace.headers, 'POST', `/items/${key}/move`, { to: 'doing' });
    await call(grace.headers, 'POST', `/items/${key}/move`, { ask: `Is ${title.toLowerCase()} done?`, header: 'A question', why: 'The work waits on it.', words: true });
  }
  await call(ada.headers, 'PUT', '/items', { kind: 'SG', title: 'Open the shop', owner: 'ada@example.com', labels: { year: YEAR } });
  await call(ada.headers, 'PUT', '/items', { kind: 'SG', title: 'Paint the sign', owner: 'ada@example.com', labels: { start: `${YEAR}-01-01`, end: `${YEAR}-01-01` } });
  await call(ada.headers, 'PUT', '/items', { kind: 'SG', title: 'Plan the fair', owner: 'ada@example.com', labels: { start: `${YEAR}-12-31`, end: `${YEAR + 1}-12-31` } });
  return { ada: ada.headers };
});

/** One widget's data from a Today model, by its kind. */
function slot<K extends WidgetKind>(m: TodayModel, kind: K): WidgetData[K] | undefined {
  const w = m.widgets.find((x) => x.kind === kind);
  return w && 'data' in w ? (w.data as WidgetData[K]) : undefined;
}

describe('Today', () => {
  test("counts the asks that wait on the reader, and judges each goal against its own period's pace, never the year's (VAN-3159)", async () => {
    const t = await shop();
    const m = (await pageModel(t, '/', t.made.ada, 'today')).view;
    expect(m.counts).toMatchObject({ asks: 2, goals: 3 });
    expect(slot(m, 'asks')!.rows.map((a) => a.row.key).sort()).toEqual(['SW-1', 'SW-2']);
    // Each ask about an item offers its space's snooze choices.
    expect(slot(m, 'asks')!.rows.map((a) => a.snooze)).toEqual(Array(2).fill(['Later today', 'Tomorrow', 'Next week']));
    const rows = new Map(slot(m, 'goals')!.rows.map((r) => [r.title, r]));
    expect(rows.get('Paint the sign')).toMatchObject({ pace: 1, behind: true });
    expect(rows.get('Plan the fair')!.pace).toBeLessThan(0.01);
    expect(rows.get('Plan the fair')!.behind).toBe(false);
    expect(m.counts.behind).toBe([...rows.values()].filter((r) => r.behind).length);
  });

  test('a link from outside the hub opens Today, or the start page a person picked; a click inside the hub stays on Today', async () => {
    const t = await shop();
    const call = caller(t);
    const outside = { ...t.made.ada, 'sec-fetch-site': 'none' };
    expect((await t.app.request('/', { headers: outside })).status).toBe(200);
    for (const [page, to] of [['inbox', '/inbox'], ['orchestrate', '/orchestrate'], ['space:shop', '/w/shop']]) {
      await call(t.made.ada, 'PUT', '/me/prefs', { 'start.page': page });
      const r = await t.app.request('/', { headers: outside });
      expect([page, r.headers.get('location')]).toEqual([page, to]);
    }
    expect((await t.app.request('/', { headers: { ...t.made.ada, 'sec-fetch-site': 'same-origin' } })).status).toBe(200);
  });
});
