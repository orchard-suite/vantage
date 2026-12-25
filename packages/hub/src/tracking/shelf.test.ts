/** The shelf (VAN-3180): work set aside comes back by itself when its day comes or its item ends, to the state it left, and nothing starts it. */
import { describe, expect, test } from 'bun:test';
import { world } from '../testing.ts';
import { move, put } from './write.ts';
import { stateRead } from './store.ts';
import { itemIdOf } from './access.ts';
import { returnShelved } from './shelf.ts';

const KIND = 'title: Shop work\nkind: { prefix: SW, name: Shop work, base: work-item }\nviews: []\n';

/** Ada's four open items: one shelved to a day, one until another item ends, one only she brings back, and the item the second waits for. */
const shop = world(async (t) => {
  const ada = await t.bearer('ada');
  const ws = ((await t.json('/api/v1/workspaces', { headers: ada.headers })).body['workspaces'] as { slug: string }[])[0]!;
  expect((await t.json(`/api/v1/workspaces/${ws.slug}/documents`, { method: 'POST', headers: ada.headers, body: JSON.stringify({ yaml: KIND }) })).status).toBe(201);
  for (const [i, title] of ['Refund page', 'Price cache', 'Gift cards', 'Checkout tests'].entries()) await put(t.ctx, ada.principal, { kind: 'SW', title, owner: 'me' }, `p${i}`);
  for (const [key, until] of [['ADA-1', '2026-01-05'], ['ADA-2', 'ADA-4'], ['ADA-3', 'owner']] as const) {
    await put(t.ctx, ada.principal, { item: key, labels: { shelf: until } }, `l-${key}`);
    await move(t.ctx, ada.principal, key, { to: 'aside', note: 'Not now.' }, `m-${key}`);
  }
  return { ada: ada.principal };
});

describe('the shelf', () => {
  test('a day that came and an item that ended bring work back to the state it left, by the hub, with the label gone; the owner\'s own waits for them', async () => {
    const t = await shop();
    const { ada } = t.made;
    const at = async (key: string) => (await stateRead(t.ctx.db, (await itemIdOf(t.ctx, ada.orgId, key))!))!;
    expect(await returnShelved(t.ctx, ada.orgId, '2026-01-04')).toBe(0);
    expect(await returnShelved(t.ctx, ada.orgId, '2026-01-05')).toBe(1);
    const back = await at('ADA-1');
    expect([back.state, back.labels['shelf']]).toEqual(['open', undefined]);
    expect((await at('ADA-2')).state).toBe('aside');
    await move(t.ctx, ada, 'ADA-4', { to: 'dropped', note: 'Not needed.' }, 'm-4');
    expect(await returnShelved(t.ctx, ada.orgId, '2026-01-05')).toBe(1);
    expect((await at('ADA-2')).state).toBe('open');
    expect((await at('ADA-3')).state).toBe('aside');
    expect(await returnShelved(t.ctx, ada.orgId, '2027-01-01')).toBe(0);
  });
});
