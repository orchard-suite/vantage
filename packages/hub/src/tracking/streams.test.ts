import { describe, expect, test } from 'bun:test';
import { world } from '../testing.ts';
import { findItem } from './access.ts';
import { hold, put, release } from './write.ts';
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
  return { t, p, state };
}

describe('started work rests, and an epic holds no start (VAN-3164, VAN-3211)', () => {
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

  test('an epic holds no start: a second item in the same epic starts while the first builds (VAN-3211)', async () => {
    const { t, p, state } = await seeded();
    await put(t.ctx, p, { kind: 'PLAN', title: 'Prices answer from a cache' }, 'o1');
    await put(t.ctx, p, { kind: 'PLAN', title: 'Cache the price list', parent: 'AUTH-1' }, 'a');
    await put(t.ctx, p, { kind: 'PLAN', title: 'Read prices through the cache', parent: 'AUTH-1' }, 'b');
    await hold(t.ctx, p, 'AUTH-2', 'me', 'h2');
    await hold(t.ctx, p, 'AUTH-3', 'me', 'h3');
    expect([await state('AUTH-2'), await state('AUTH-3')]).toEqual(['building', 'building']);
    await t.ctx.db.close();
  });

  test('the board lists in-flight work first, by epic, each with who holds it or that nobody does', async () => {
    const { t, p } = await seeded();
    expect(await kindOutline(t.ctx, p, 'PLAN', undefined)).toContain('in flight: nothing; no epic has an item started');
    await put(t.ctx, p, { kind: 'PLAN', title: 'Prices answer from a cache' }, 'o1');
    await put(t.ctx, p, { kind: 'PLAN', title: 'Cache the price list', parent: 'AUTH-1' }, 'a');
    await put(t.ctx, p, { kind: 'PLAN', title: 'Retire the old API' }, 'o2');
    await hold(t.ctx, p, 'AUTH-2', 'me', 'h2');
    await hold(t.ctx, p, 'AUTH-3', 'me', 'h3');
    await release(t.ctx, p, 'AUTH-3', 'me', 'x3');

    const outline = await kindOutline(t.ctx, p, 'PLAN', undefined);
    const lines = outline.split('\n');
    const at = lines.findIndex((l) => l.startsWith('in flight, by epic (2):'));
    expect(at).toBeGreaterThan(-1);
    expect(lines.slice(at + 1, at + 5)).toEqual([
      '  [AUTH-1 (Prices answer from a cache)](http://hub.test/w/author/work/AUTH-1):',
      expect.stringMatching(/^ {4}\[AUTH-2 \(Cache the price list\)\]\(.+\) {2}building {2}held by .+/),
      '  work under no epic:',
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
