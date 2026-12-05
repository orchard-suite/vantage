/** A space's goals in its own pages (VAN-3085, VAN-5017): one Goals line in the Spaces panel, the year's goals in the Room, and goals never counted as work. */
import { beforeAll, describe, expect, test } from 'bun:test';
import { pageModel, settleModels, testApp, type TestApp } from '../testing.ts';
import { dayOf } from '../day.ts';

const YEAR = Number(dayOf().slice(0, 4));

describe("a space's goals", () => {
  let t: TestApp;
  let ada: { headers: Record<string, string> };
  const page = async (path: string): Promise<string> => (await t.app.request(path, { headers: ada.headers })).text();
  beforeAll(async () => {
    t = await testApp();
    ada = await t.bearer('ada');
    const send = async (method: string, path: string, body?: unknown): Promise<void> => {
      await t.json(`/api/v1${path}`, { method, headers: { 'idempotency-key': crypto.randomUUID(), ...ada.headers }, ...(body !== undefined ? { body: JSON.stringify(body) } : {}) });
    };
    await send('POST', '/workspaces', { name: 'Beacon' });
    await send('POST', '/workspaces', { name: 'Harbor' });
    await send('POST', '/workspaces/beacon/documents', { yaml: 'title: Beacon work\nkind: { prefix: BCN, name: Beacon work, base: work-item }\nviews: []\n' });
    await send('POST', '/workspaces/beacon/documents', { yaml: 'title: Beacon goals\nkind: { prefix: BGL, name: Beacon goals, base: goal }\nviews: []\n' });
    await send('POST', '/workspaces/harbor/documents', { yaml: 'title: Harbor goals\nkind: { prefix: HGL, name: Harbor goals, base: goal }\nviews: []\n' });
    for (const title of ['Cache prices', 'Lazy images']) await send('PUT', '/items', { kind: 'BCN', title });
    await send('PUT', '/items', { kind: 'BGL', title: 'Ship faster', labels: { year: YEAR, weight: 60 } });
    await send('PUT', '/items', { kind: 'BGL', title: 'Spend less', labels: { year: YEAR, weight: 40 } });
    await send('PUT', '/items', { kind: 'HGL', title: 'Open the harbor', labels: { year: YEAR + 1, weight: 100 } });
    // The counts are what a worker keeps from the feed (VAN-3123).
    await settleModels(t.ctx);
  }, 60_000);

  test('the Spaces panel shows one Goals line after Work, and goal kinds leave the Work tree', async () => {
    const html = await page('/w/beacon/records');
    const work = html.indexOf('kind=BCN');
    const goals = html.indexOf('href="/w/beacon/goals"');
    expect(work).toBeGreaterThan(0);
    expect(goals).toBeGreaterThan(work);
    expect(html).toMatch(/href="\/w\/beacon\/goals"><svg[^]*?<span class="t">Goals<\/span><span class="ct">2<\/span>/);
    expect(html).not.toContain('kind=BGL');
  });

  test("the Room shows the year's goals with progress, and counts only work in its bar", async () => {
    const m = (await pageModel(t, '/w/beacon', ada.headers, 'room')).view;
    expect(m.goals?.year).toBe(YEAR);
    expect(m.goals?.goals.map((g) => [g.key, g.weight])).toEqual([
      ['BGL-1', 60],
      ['BGL-2', 40],
    ]);
    expect([m.room.total, m.room.counts]).toEqual([2, { 'not-started': 2 }]);
    expect(m.room.next.map((r) => r.key)).not.toContain('BGL-2');
  });

  test("a Room whose year holds no goals shows next year's", async () => {
    const goals = (await pageModel(t, '/w/harbor', ada.headers, 'room')).view.goals!;
    expect(goals.year).toBe(YEAR + 1);
    expect(goals.goals.map((g) => g.key)).toEqual(['HGL-1']);
    expect(goals.years).not.toContain(YEAR + 2);
  });

  test('the goals page lights the Goals line and links each goal kind as a board', async () => {
    const m = await pageModel(t, `/w/beacon/goals?year=${YEAR}`, ada.headers, 'goals');
    expect([m.place, m.node]).toEqual([{ kind: 'workspace', slug: 'beacon' }, 'goals']);
    expect(m.view.years.map((y) => y.href)).toContain(`/w/beacon/goals?year=${YEAR + 1}`);
    expect(m.view.years.map((y) => y.year)).not.toContain(YEAR - 1);
    expect(m.view.boards).toContainEqual({ text: 'BGL Beacon goals as a board', href: '/w/beacon?tab=work&kind=BGL' });
  });
});
