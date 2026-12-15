import { describe, expect, test } from 'bun:test';
import { world } from '../testing.ts';
import { HttpError } from '../http.ts';
import { findItem } from './access.ts';
import { hold, move, put, release } from './write.ts';
import { kindOutline } from '../text/items.ts';
import { roadmapOf } from './roadmap-view.ts';

const PLAN = `title: Platform roadmap
kind: { prefix: PLAN, name: Platform roadmap, base: roadmap-item, parts: [PLAN] }
views: []
`;

const base = world(async (t) => {
  const me = await t.bearer('author');
  const ws = ((await t.json('/api/v1/workspaces', { headers: me.headers })).body['workspaces'] as { slug: string }[])[0]!;
  expect((await t.json(`/api/v1/workspaces/${ws.slug}/documents`, { method: 'POST', headers: me.headers, body: JSON.stringify({ yaml: PLAN }) })).status).toBe(201);
  const p = me.principal;
  return { me, p };
});

async function seeded() {
  const t = await base();
  const { me, p } = t.made;
  const state = async (key: string): Promise<string> => (await findItem(t.ctx, p, key)).item.state;
  const refused = async (key: string): Promise<string> => {
    try {
      await hold(t.ctx, p, key, 'me', `h-${key}`);
    } catch (e) {
      if (e instanceof HttpError && e.status === 409) return e.message;
      throw e;
    }
    throw new Error(`${key} started`);
  };
  return { t, p, state, refused };
}

describe('started work rests, and an initiative starts one item (VAN-3164, VAN-3165)', () => {
  test('work started and let go reads as started, paused, and keeps its start', async () => {
    const { t, p, state } = await seeded();
    await put(t.ctx, p, { kind: 'PLAN', title: 'Prices answer from a cache' }, 'r1');
    await hold(t.ctx, p, 'AUTH-1', 'me', 'h1');
    expect(await state('AUTH-1')).toBe('building');
    await release(t.ctx, p, 'AUTH-1', 'me', 'x1');
    const item = (await findItem(t.ctx, p, 'AUTH-1')).item;
    expect(item.state).toBe('resting');
    expect(item.class).toBe('in-progress');
    expect(item.began).not.toBeNull();
    await t.ctx.db.close();
  });

  test('an initiative starts one item; a second waits and says why, an item paused still counts, and setting it aside frees the initiative', async () => {
    const { t, p, state, refused } = await seeded();
    await put(t.ctx, p, { kind: 'PLAN', title: 'Prices answer from a cache' }, 'o1');
    await put(t.ctx, p, { kind: 'PLAN', title: 'Cache the price list', parent: 'AUTH-1' }, 'a');
    await put(t.ctx, p, { kind: 'PLAN', title: 'Read prices through the cache', parent: 'AUTH-1' }, 'b');
    await hold(t.ctx, p, 'AUTH-2', 'me', 'h2');
    const why = await refused('AUTH-3');
    expect(why).toContain('AUTH-3 waits: the initiative of [AUTH-1 (Prices answer from a cache)]');
    expect(why).toContain('starts 1 item at a time');
    expect(why).toContain('[AUTH-2 (Cache the price list)]');
    expect(why).toContain('held by');
    expect(await state('AUTH-3')).toBe('planned');

    // Let go, it rests and still counts: the refusal says nobody holds it.
    await release(t.ctx, p, 'AUTH-2', 'me', 'x2');
    expect(await state('AUTH-2')).toBe('resting');
    expect(await refused('AUTH-3')).toContain('[AUTH-2 (Cache the price list)](http://hub.test/w/author/work/AUTH-2) (nobody holds it)');

    // Its owner sets it aside, and the stream may start the next.
    await move(t.ctx, p, 'AUTH-2', { to: 'aside', note: 'The cache waits on the vendor.' }, 'm2');
    expect(await state('AUTH-2')).toBe('aside');
    await hold(t.ctx, p, 'AUTH-3', 'me', 'h3');
    expect(await state('AUTH-3')).toBe('building');
    await t.ctx.db.close();
  });

  test('two initiatives each start an item, and neither waits', async () => {
    const { t, p, state } = await seeded();
    await put(t.ctx, p, { kind: 'PLAN', title: 'Prices answer from a cache' }, 'o1');
    await put(t.ctx, p, { kind: 'PLAN', title: 'Cache the price list', parent: 'AUTH-1' }, 'a');
    await put(t.ctx, p, { kind: 'PLAN', title: 'Orders ship the same day' }, 'o2');
    await put(t.ctx, p, { kind: 'PLAN', title: 'Pick orders by aisle', parent: 'AUTH-3' }, 'c');
    await hold(t.ctx, p, 'AUTH-2', 'me', 'h2');
    await hold(t.ctx, p, 'AUTH-4', 'me', 'h4');
    expect(await state('AUTH-2')).toBe('building');
    expect(await state('AUTH-4')).toBe('building');
    await t.ctx.db.close();
  });

  test('the board lists in-flight work first, by initiative, each with who holds it or that nobody does', async () => {
    const { t, p } = await seeded();
    expect(await kindOutline(t.ctx, p, 'PLAN', undefined)).toContain('in flight: nothing; no initiative has an item started');
    await put(t.ctx, p, { kind: 'PLAN', title: 'Prices answer from a cache' }, 'o1');
    await put(t.ctx, p, { kind: 'PLAN', title: 'Cache the price list', parent: 'AUTH-1' }, 'a');
    await put(t.ctx, p, { kind: 'PLAN', title: 'Retire the old API' }, 'o2');
    await hold(t.ctx, p, 'AUTH-2', 'me', 'h2');
    await hold(t.ctx, p, 'AUTH-3', 'me', 'h3');
    await release(t.ctx, p, 'AUTH-3', 'me', 'x3');

    const outline = await kindOutline(t.ctx, p, 'PLAN', undefined);
    const lines = outline.split('\n');
    const at = lines.findIndex((l) => l.startsWith('in flight, by initiative (2):'));
    expect(at).toBeGreaterThan(-1);
    expect(lines.slice(at + 1, at + 5)).toEqual([
      '  [AUTH-1 (Prices answer from a cache)](http://hub.test/w/author/work/AUTH-1):',
      expect.stringMatching(/^ {4}\[AUTH-2 \(Cache the price list\)\]\(.+\) {2}building {2}held by .+/),
      '  work under no initiative:',
      expect.stringMatching(/^ {4}\[AUTH-3 \(Retire the old API\)\]\(.+\) {2}resting {2}nobody holds it$/),
    ]);

    const board = await roadmapOf(t.ctx, p, 'PLAN');
    expect(board.inFlight?.map((s) => [s.stream?.key ?? null, s.items.map((x) => `${x.key}:${x.holder ? 'held' : 'nobody'}`)])).toEqual([
      ['AUTH-1', ['AUTH-2:held']],
      [null, ['AUTH-3:nobody']],
    ]);
    await t.ctx.db.close();
  });
});
