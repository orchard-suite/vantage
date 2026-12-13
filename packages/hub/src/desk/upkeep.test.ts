/** Upkeep (VAN-5044 point 3): kept apart from the asks, never in the badge, and each kind cleared in one call. */
import { describe, expect, test } from 'bun:test';
import { testApp } from '../testing.ts';
import { addDays } from '../tracking/due.ts';
import { findItem } from '../tracking/access.ts';
import { put } from '../tracking/write.ts';
import { readDesk } from './read.ts';
import { clearUpkeep, upkeepBatches } from './upkeep.ts';

const KIND = 'title: Shop work\nkind: { prefix: SW, name: Shop work, base: work-item }\nviews: []\n';

async function seeded() {
  const t = await testApp();
  const ada = await t.bearer('ada');
  const ws = ((await t.json('/api/v1/workspaces', { headers: ada.headers })).body['workspaces'] as { slug: string }[])[0]!;
  expect((await t.json(`/api/v1/workspaces/${ws.slug}/documents`, { method: 'POST', headers: ada.headers, body: JSON.stringify({ yaml: KIND }) })).status).toBe(201);
  const today = (await t.ctx.db.query<{ d: string }>('select hub_today() as d'))[0]!.d;
  // Three items that start tomorrow; the clock reaches tomorrow, so each is free to start.
  for (const n of [1, 2, 3]) await put(t.ctx, ada.principal, { kind: 'SW', title: `Swap card reader ${n}`, owner: 'me', labels: { start: addDays(today, 1) } }, `p${n}`);
  await t.ctx.db.query(`create or replace function hub_today() returns text language sql stable as $$ select '${addDays(today, 1)}'::text $$`);
  const desk = async () => (await readDesk(t.ctx, ada.principal, (s) => s, { elsewhere: false })).desk;
  return { t, ada, desk };
}

describe('upkeep', () => {
  test('what came free sits in Start, apart from the asks: its rows never count toward what waits on the reader', async () => {
    const { desk } = await seeded();
    const d = await desk();
    expect(d.rows.filter((r) => r.form === 'freed').map((r) => [r.key, r.lane]).sort()).toEqual([['ADA-1', 'start'], ['ADA-2', 'start'], ['ADA-3', 'start']]);
    expect(d.counts.start).toBe(3);
    expect(d.counts.check).toBe(0);
    expect(d.counts.all).toBe(0);
  });

  test('reads as one batch per kind, with one act that names how many it clears', async () => {
    const { desk } = await seeded();
    expect(upkeepBatches((await desk()).rows)).toMatchObject([{ form: 'freed', n: 3, title: 'are free to start', act: 'Start all 3', line: expect.stringMatching(/^ADA-\d, ADA-\d, ADA-\d$/) }]);
  });

  test('clears every row of a kind in one call, each by its own move, as the reader', async () => {
    const { t, ada, desk } = await seeded();
    const r = await t.json('/api/v1/desk/upkeep/freed', { method: 'POST', headers: { ...ada.headers, 'idempotency-key': crypto.randomUUID() } });
    expect(r.status).toBe(200);
    expect(r.body).toEqual({ form: 'freed', done: 3, refused: [] });
    for (const key of ['ADA-1', 'ADA-2', 'ADA-3']) expect((await findItem(t.ctx, ada.principal, key)).item.state).not.toBe('ready');
    expect((await desk()).rows.filter((x) => x.form === 'freed')).toEqual([]);
  });

  test('refuses a kind that is not upkeep', async () => {
    const { t, ada } = await seeded();
    expect((await t.json('/api/v1/desk/upkeep/approval', { method: 'POST', headers: { ...ada.headers, 'idempotency-key': crypto.randomUUID() } })).status).toBe(400);
    await expect(clearUpkeep(t.ctx, ada.principal, 'nope', 'k')).rejects.toThrow('upkeep is one of');
  });
});
