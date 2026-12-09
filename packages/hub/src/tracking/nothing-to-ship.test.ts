/** An item with nothing to ship is done when it passes its check (VAN-3153): no commit, no open part or proof, nobody on it. */
import { afterEach, describe, expect, test } from 'bun:test';
import { testApp, type TestApp } from '../testing.ts';
import { findItem } from './access.ts';
import { kindNamed } from './kinds.ts';
import { tick } from './tick.ts';
import { nothingToShip } from './worked.ts';
import { move, put, release } from './write.ts';
import { SHAPED, TEAM } from './footing-kit.ts';
import type { ItemState } from './state.ts';

const opened: TestApp[] = [];
afterEach(async () => {
  for (const t of opened.splice(0)) await t.ctx.db.close();
});

async function seeded() {
  const t = await testApp();
  opened.push(t);
  const owner = await t.bearer('author');
  const ws = ((await t.json('/api/v1/workspaces', { headers: owner.headers })).body['workspaces'] as { slug: string }[])[0]!.slug;
  expect((await t.json(`/api/v1/workspaces/${ws}/documents`, { method: 'POST', headers: owner.headers, body: JSON.stringify({ yaml: TEAM }) })).status).toBe(201);
  const p = owner.principal;
  /** An item built and checked, still held by its builder. */
  const checked = async (n: number, parts = false) => {
    const { key } = await put(t.ctx, p, { kind: 'TW', title: `Record the ruling ${n}`, owner: 'me', labels: { size: 'small' }, body: SHAPED }, `p${n}`);
    for (const to of ['shaping', 'ready', 'building']) await move(t.ctx, p, key, { to }, `${to}${n}`);
    if (parts) await put(t.ctx, p, { kind: 'TW', title: `A part of ${n}`, parent: key }, `part${n}`);
    await tick(t.ctx, p, key, { criterion: 1, check: 'read the hub: the setting is on' }, `t${n}`);
    return key;
  };
  return { t, p, checked };
}

describe('nothing to ship (VAN-3153)', () => {
  test('a checked item with no commit waits while held, and goes to done, attested, once let go', async () => {
    const { t, p, checked } = await seeded();
    const key = await checked(1);
    expect((await findItem(t.ctx, p, key)).item.state).toBe('shipping');
    await release(t.ctx, p, key, undefined, 'r1');
    const item = (await findItem(t.ctx, p, key)).item;
    expect([item.state, item.grade]).toEqual(['done', 'attested']);
    const notes = await t.ctx.db.query<{ note: string }>("select data->>'note' as note from item_events where item_id = $1 and type = 'moved' order by position", [item.id]);
    expect(notes.map((r) => r.note)).toContain('nothing to ship: no commit names it');
  });

  test('one with an open part waits on the part', async () => {
    const { t, p, checked } = await seeded();
    const key = await checked(2, true);
    await release(t.ctx, p, key, undefined, 'r2');
    expect((await findItem(t.ctx, p, key)).item.state).toBe('shipping');
  });

  test('a commit, a proof box, a holder, or a done item keeps it off the shortcut', async () => {
    const { t, p } = await seeded();
    const def = (await kindNamed(t.ctx.db, p.orgId, 'TW'))!.definition;
    const s = { state: 'shipping', class: 'in-progress', holders: [], claim: null } as unknown as ItemState;
    const none = { commits: [], items: [], boxes: [] };
    expect(nothingToShip(def, s, none)).toEqual(['releasing', 'done']);
    expect(nothingToShip(def, s, { ...none, commits: [{ repository: 'github.com/acme/shop', sha: 'abc1234', at: '2026-12-01T00:00:00Z' }] } as never)).toEqual([]);
    expect(nothingToShip(def, s, { ...none, boxes: [{ target: 'd#n', seen: 'unread', at: null }] })).toEqual([]);
    expect(nothingToShip(def, s, { ...none, items: [{ key: 'X-1', class: 'done', since: '2026-12-01T00:00:00Z' }] })).toEqual(['releasing', 'done']);
    expect(nothingToShip(def, { ...s, holders: ['u1'] } as ItemState, none)).toEqual([]);
    expect(nothingToShip(def, { ...s, claim: { until: new Date(Date.now() + 60_000).toISOString() } } as unknown as ItemState, none)).toEqual([]);
    expect(nothingToShip(def, { ...s, state: 'done', class: 'done' } as ItemState, none)).toEqual([]);
    expect(nothingToShip(def, { ...s, state: 'building' } as ItemState, none)).toEqual([]);
  });
});
