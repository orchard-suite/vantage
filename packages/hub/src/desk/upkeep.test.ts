/** Upkeep (VAN-5044 point 3): kept apart from the asks, never in the badge, and each kind cleared in one call. */
import { describe, expect, test } from 'bun:test';
import { world } from '../testing.ts';
import { findItem } from '../tracking/access.ts';
import { link, move, put } from '../tracking/write.ts';
import { readDesk } from './read.ts';

const KIND = 'title: Shop work\nkind: { prefix: SW, name: Shop work, base: work-item }\nviews: []\n';

/** Three items of Ada's that waited on ADA-1, which is done: each came free to start. */
const shop = world(async (t) => {
  const ada = await t.bearer('ada');
  const ws = ((await t.json('/api/v1/workspaces', { headers: ada.headers })).body['workspaces'] as { slug: string }[])[0]!;
  expect((await t.json(`/api/v1/workspaces/${ws.slug}/documents`, { method: 'POST', headers: ada.headers, body: JSON.stringify({ yaml: KIND }) })).status).toBe(201);
  await put(t.ctx, ada.principal, { kind: 'SW', title: 'Order the card readers', owner: 'me' }, 'p0');
  for (const n of [1, 2, 3]) {
    await put(t.ctx, ada.principal, { kind: 'SW', title: `Swap card reader ${n}`, owner: 'me' }, `p${n}`);
    await link(t.ctx, ada.principal, `ADA-${n + 1}`, { rel: 'waits-on', target: 'ADA-1' }, `l${n}`);
  }
  await move(t.ctx, ada.principal, 'ADA-1', { to: 'done', note: 'The readers came.' }, 'm0');
  return { ada };
});

describe('upkeep', () => {
  test('what came free sits in Start, never counted toward what waits on the reader, and one call starts it all as the reader', async () => {
    const t = await shop();
    const { ada } = t.made;
    const desk = async () => (await readDesk(t.ctx, ada.principal, (s) => s, { elsewhere: false })).desk;
    const d = await desk();
    expect(d.rows.filter((r) => r.form === 'freed').map((r) => [r.key, r.lane]).sort()).toEqual([['ADA-2', 'start'], ['ADA-3', 'start'], ['ADA-4', 'start']]);
    expect([d.counts.start, d.counts.all]).toEqual([3, 0]);
    const clear = (form: string) => t.json(`/api/v1/desk/upkeep/${form}`, { method: 'POST', headers: { ...ada.headers, 'idempotency-key': crypto.randomUUID() } });
    expect((await clear('approval')).status).toBe(400);
    const r = await clear('freed');
    expect([r.status, r.body]).toEqual([200, { form: 'freed', done: 3, refused: [] }]);
    for (const key of ['ADA-2', 'ADA-3', 'ADA-4']) expect((await findItem(t.ctx, ada.principal, key)).item.state).not.toBe('ready');
    expect((await desk()).rows.filter((x) => x.form === 'freed')).toEqual([]);
  });
});
