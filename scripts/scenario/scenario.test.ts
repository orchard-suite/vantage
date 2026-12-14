import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { testApp, type TestApp } from '../../packages/hub/src/testing.ts';
import { eventsFor, letters, makeScenario, moveActions, pathTo, type KindDefinition } from './make.ts';
import { shapeOf, totals, type Census, type Shape } from './shape.ts';

const census: Census = {
  day: '2026-12-01',
  tables: [
    { name: 'users', rows: 40, bytes: 1 },
    { name: 'decisions', rows: 120.4, bytes: 1 },
    { name: 'comments', rows: 300, bytes: 1 },
    { name: 'item_links', rows: 900, bytes: 1 },
  ],
  spaces: [
    { items: 10, events: 100, eventBytes: 50_000, documents: 3 },
    { items: 0, events: 0, eventBytes: 0, documents: 0 },
    { items: 500, events: 9_000, eventBytes: 4_550_000, documents: 40 },
  ],
  eventTypes: [
    { type: 'noted', count: 2_000, bytes: 1 },
    { type: 'moved', count: 7_100, bytes: 1 },
  ],
};

describe('a shape is counts read from a census', () => {
  test('busiest workspace first, empty ones left out, and no name crosses', () => {
    const named = { ...census, spaces: census.spaces.map((s, i) => ({ ...s, slug: `secret-${i}`, name: `Secret ${i}`, id: `id-${i}` })) };
    const shape = shapeOf(named);
    expect(shape.spaces).toEqual([{ items: 500, events: 9_000, documents: 40 }, { items: 10, events: 100, documents: 3 }]);
    expect(JSON.stringify(shape)).not.toContain('ecret');
    expect(shape).toMatchObject({ counted: '2026-12-01', people: 40, records: 120, comments: 300, links: 900, textBytes: 505, noteShare: 0.22 });
    expect(totals(shape, 10)).toMatchObject({ people: 400, workspaces: 20, items: 5_100, events: 91_000, documents: 430 });
  });
});

const WORK: KindDefinition = {
  prefix: 'WA',
  states: [{ id: 'open' }, { id: 'doing' }, { id: 'review' }, { id: 'done' }],
  moves: [
    { from: 'open', to: 'doing', who: ['author'] },
    { from: 'doing', to: 'review', who: ['holder'], needs: ['note'] },
    { from: 'review', to: 'done', who: ['author', 'owner'], approval: true },
    { from: 'doing', to: 'done', who: ['holder'] },
    { from: 'open', to: 'review', who: ['proof'] },
  ],
};

describe('an item reaches its state by hand', () => {
  test('by the shortest path a person may take, never an approval or a proof move', () => {
    expect(pathTo(WORK, 'done')!.map((m) => m.to)).toEqual(['doing', 'done']);
    expect(pathTo(WORK, 'review')!.map((m) => m.to)).toEqual(['doing', 'review']);
    expect(pathTo(WORK, 'open')).toEqual([]);
  });

  test('a holder move holds the item first, and a move that needs a note sends one', () => {
    expect(moveActions('WA-1', pathTo(WORK, 'review')!)).toEqual([
      { verb: 'move', item: 'WA-1', to: 'doing' },
      { verb: 'hold', item: 'WA-1', person: 'me' },
      { verb: 'move', item: 'WA-1', to: 'review', note: 'Moved to review.' },
    ]);
  });

  test("an item's history spreads around its space's mean", () => {
    const space = { items: 100, events: 2_000, documents: 0 };
    const all = Array.from({ length: 100 }, (_, i) => eventsFor(space, i));
    expect(Math.min(...all)).toBeGreaterThanOrEqual(10);
    expect(Math.max(...all)).toBeLessThanOrEqual(30);
    expect(Math.abs(all.reduce((a, b) => a + b, 0) / 100 - 20)).toBeLessThan(1);
  });

  test('prefixes are letters only', () => {
    expect([1, 26, 27, 52, 53].map(letters)).toEqual(['A', 'Z', 'AA', 'AZ', 'BA']);
  });
});

describe('the scenario builds through the hub API', () => {
  let t: TestApp;
  let server: ReturnType<typeof Bun.serve>;
  beforeAll(async () => {
    t = await testApp();
    server = Bun.serve({ port: 0, fetch: (req) => t.app.fetch(req) });
  });
  afterAll(() => server.stop(true));

  const tiny: Shape = { counted: 'test', people: 3, spaces: [{ items: 12, events: 96, documents: 3 }, { items: 4, events: 20, documents: 1 }], records: 4, comments: 4, links: 6, textBytes: 200, noteShare: 0.25 };

  test('every replica gets its own people, spaces, kinds, items with history, documents, comments, and records', async () => {
    const built = await makeScenario(`http://localhost:${server.port}`, tiny, 2, { run: 'test', origin: 'http://hub.test' });
    expect(built.refused).toEqual([]);
    expect(built.people).toHaveLength(6);
    expect(built.workspaces).toEqual(['space-1-1', 'space-1-2', 'space-2-1', 'space-2-2']);
    expect(built.counts).toMatchObject({ items: 32, documents: 8, records: 8, comments: 8 });
    const items = await t.ctx.db.query<{ n: number; events: number }>("select count(*)::int as n, sum(events)::int as events from item_rows");
    expect(items[0]!.n).toBe(32);
    // Each item's history is near its space's mean: 8 and 5 events, times two replicas.
    expect(items[0]!.events).toBeGreaterThan(0.7 * (12 * 8 + 4 * 5) * 2);
    const links = await t.ctx.db.query<{ n: number }>("select count(*)::int as n from item_links where rel = 'part-of'");
    expect(links[0]!.n).toBeGreaterThan(0);
    const named = await t.ctx.db.query<{ email: string }>('select email from users');
    expect(named.every((u) => u.email.endsWith('@example.com'))).toBe(true);
  }, 120_000);
});
