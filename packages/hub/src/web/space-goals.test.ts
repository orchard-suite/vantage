/** A space's goals in its own pages (VAN-3085, VAN-5017, VAN-5059 point 12): the year's goals on its Overview, and goals never counted as work. */
import { describe, expect, test } from 'bun:test';
import { pageModel, partOf, settleModels, world } from '../testing.ts';
import { dayOf } from '../day.ts';

const YEAR = Number(dayOf().slice(0, 4));

/** Beacon with two work items and this year's two goals; Harbor with one goal for next year; the counts settled. */
const goals = world(async (t) => {
  const ada = (await t.bearer('ada')).headers;
  const send = async (method: string, path: string, body: unknown): Promise<void> => {
    await t.json(`/api/v1${path}`, { method, headers: { 'idempotency-key': crypto.randomUUID(), ...ada }, body: JSON.stringify(body) });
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
  return { ada };
});

describe("a space's goals", () => {
  test("the Overview shows the year's goals and counts only work in its bar; a year with no goals shows next year's", async () => {
    const t = await goals();
    const b = (await pageModel(t, '/w/beacon', t.made.ada, 'room')).view.board;
    const pace = partOf(b, 'space-goals').pace;
    expect([pace?.year, pace?.rows.map((g) => g.key).sort()]).toEqual([YEAR, ['BCN-3', 'BCN-4']]);
    const work = partOf(b, 'space-work').room;
    expect([work.total, work.counts]).toEqual([2, { 'not-started': 2 }]);
    expect(partOf(b, 'space-incoming').room.incoming.map((r) => r.key)).not.toContain('BCN-4');
    const next = partOf((await pageModel(t, '/w/harbor', t.made.ada, 'room')).view.board, 'space-goals').pace;
    expect([next?.year, next?.rows.map((g) => g.key)]).toEqual([YEAR + 1, ['HGL-1']]);
  });
});
