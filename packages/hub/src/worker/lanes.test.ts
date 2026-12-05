/** Lanes (VAN-4002): a worker takes only its lane's kinds, a person's draw never waits behind bulk work, and the hub reports each lane's wait. */
import { describe, expect, test } from 'bun:test';
import { TEST_ENV, testContext } from '../testing.ts';
import { ConfigError, loadConfig } from '../config.ts';
import { claim, enqueue, enqueueDraw, POOL } from './jobs.ts';
import { createWorker } from './loop.ts';
import { laneOf, lanesHandler, lanesOf, laneWaits, takesOf } from './lanes.ts';

const ORG = 'default';
const LANES = JSON.stringify([
  { name: 'people', kinds: ['render', 'overlay'], slots: 1 },
  { name: 'bulk', kinds: ['redraw', 'release-redraw'], slots: 2 },
  { name: 'rest', kinds: ['*'] },
]);

const problems = (lanes: unknown): string[] => {
  try {
    loadConfig({ ...TEST_ENV, WORKER_LANES: JSON.stringify(lanes) });
    return [];
  } catch (err) {
    return (err as ConfigError).problems.map(String);
  }
};

describe('lanes', () => {
  test('a setting names lanes, each its kinds and slots; with none, one lane takes every kind', () => {
    expect(lanesOf({ WORKER_CONCURRENCY: 4 })).toEqual([{ name: 'all', kinds: ['*'], slots: 4 }]);
    const lanes = lanesOf({ WORKER_LANES: LANES, WORKER_CONCURRENCY: 4 });
    expect(lanes.map((l) => [l.name, l.slots])).toEqual([['people', 1], ['bulk', 2], ['rest', 4]]);
    expect(takesOf(lanes, laneOf(lanes, 'rest'))).toEqual({ kinds: ['connector-run', 'render', 'overlay', 'redraw', 'release-redraw'], except: true });
    expect(() => laneOf(lanes, undefined)).toThrow(/WORKER_LANE names which/);
    expect(() => laneOf(lanes, 'night')).toThrow(/not one of/);

    expect(problems([{ name: 'a', kinds: ['render'] }, { name: 'b', kinds: ['render', '*'] }])).toEqual([expect.stringContaining('render is in two lanes')]);
    expect(problems([{ name: 'a', kinds: ['*'] }, { name: 'b', kinds: ['*'] }])).toEqual([expect.stringContaining('only one lane takes the rest')]);
    expect(problems([{ name: 'a', kinds: ['render'] }])).toEqual([expect.stringContaining('no lane takes')]);
    expect(problems([{ name: 'a', kinds: ['connector-run', '*'] }])[0]).toContain('WORKER_LANES');
    expect(problems([{ name: 'a', kinds: ['render'] }, { name: 'b', kinds: ['*'] }])).toEqual([]);
  });

  test("each lane's worker takes only its own kinds, so a person's draw never waits behind bulk redraws", async () => {
    const ctx = await testContext({ env: { WORKER_LANES: LANES } });
    for (let i = 0; i < 20; i++) await enqueueDraw(ctx.db, { orgId: ORG, kind: 'redraw', documentId: `bulk-${i}` });
    await enqueue(ctx.db, { orgId: ORG, kind: 'connector-run', payload: {} });
    await enqueue(ctx.db, { orgId: ORG, kind: 'gc', payload: {} });
    const lanes = lanesOf(ctx.config);
    const takes = (name: string) => takesOf(lanes, laneOf(lanes, name));

    // The bulk lane has every redraw; the people lane has none of them.
    expect(await claim(ctx.db, 'people-1', takes('people'))).toBeUndefined();
    expect((await claim(ctx.db, 'bulk-1', takes('bulk')))?.kind).toBe('redraw');
    // A save comes in while the bulk lane works: the people lane takes it at once.
    const save = await enqueueDraw(ctx.db, { orgId: ORG, kind: 'render', documentId: 'saved' });
    expect((await claim(ctx.db, 'people-1', takes('people')))?.id).toBe(save);
    // The rest lane takes what no lane names, never the pool's connector run, and never a redraw.
    expect((await claim(ctx.db, 'rest-1', takes('rest')))?.kind).toBe('gc');
    expect(await claim(ctx.db, 'rest-1', takes('rest'))).toBeUndefined();
    expect((await claim(ctx.db, 'pool-1', POOL))?.kind).toBe('connector-run');

    // The worker a lane's deployment runs takes its lane and only its lane.
    const worker = createWorker({ ...ctx, config: { ...ctx.config, WORKER_LANE: 'people' } });
    await enqueueDraw(ctx.db, { orgId: ORG, kind: 'overlay', documentId: 'bound' });
    expect(await worker.tick()).toBe(true);
    expect(await worker.tick()).toBe(false);
  });

  test("the hub reports each lane's due jobs and how long its oldest has waited, on the metrics and on the lanes port", async () => {
    const ctx = await testContext({ env: { WORKER_LANES: LANES } });
    const lanes = lanesOf(ctx.config);
    expect(await laneWaits(ctx.db, lanes)).toEqual({ people: { due: 0, waitSeconds: 0 }, bulk: { due: 0, waitSeconds: 0 }, rest: { due: 0, waitSeconds: 0 } });
    await enqueue(ctx.db, { orgId: ORG, kind: 'render', payload: {}, runAt: new Date(Date.now() - 30_000) });
    await enqueue(ctx.db, { orgId: ORG, kind: 'gc', payload: {}, runAt: new Date(Date.now() + 60_000) });
    // A redraw whose twin draws now waits on it, not on a slot.
    await enqueueDraw(ctx.db, { orgId: ORG, kind: 'redraw', documentId: 'twin' });
    expect((await claim(ctx.db, 'bulk-1', takesOf(lanes, laneOf(lanes, 'bulk'))))?.kind).toBe('redraw');
    await enqueueDraw(ctx.db, { orgId: ORG, kind: 'redraw', documentId: 'twin' });
    const waits = await laneWaits(ctx.db, lanes);
    expect(waits['people']!.due).toBe(1);
    expect(waits['people']!.waitSeconds).toBeGreaterThanOrEqual(29);
    expect(waits['bulk']).toEqual({ due: 0, waitSeconds: 0 });
    expect(waits['rest']).toEqual({ due: 0, waitSeconds: 0 });

    const answer = lanesHandler(ctx.db, lanes);
    const res = await answer(new Request('http://hub:9091/lanes'));
    expect(res.status).toBe(200);
    expect(((await res.json()) as { lanes: Record<string, { due: number }> }).lanes['people']!.due).toBe(1);
    expect((await answer(new Request('http://hub:9091/admin'))).status).toBe(404);
  });
});
