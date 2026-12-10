/** A Desk card on a step whose work is a person's carries that step's Sprout button to the page (VAN-5043), in place of Ask. */
import { expect, test } from 'bun:test';
import { seeded } from '../jobs/fixture.ts';
import { PAGE_HEADER } from './app-paths.ts';
import type { PageModel } from './app-page.ts';

const WORK = 'title: Shop work\nkind: { prefix: SW, name: Shop work, base: agentic-work }\nviews: []\n';

test('a card in Shaping names Shape it with Sprout', async () => {
  const s = await seeded();
  expect((await s.t.json('/api/v1/workspaces/shop-floor/documents', { method: 'POST', headers: s.ada.headers, body: JSON.stringify({ yaml: WORK }) })).status).toBe(201);
  const bob = (method: string, path: string, body?: unknown) => s.t.json(`/api/v1${path}`, { method, headers: { 'idempotency-key': crypto.randomUUID(), ...s.bob.headers }, ...(body !== undefined ? { body: JSON.stringify(body) } : {}) });
  expect((await bob('PUT', '/items', { kind: 'SW', title: 'Queue the orders', owner: 'me' })).status).toBeLessThan(300);
  expect((await bob('POST', '/items/SW-1/move', { to: 'shaping' })).status).toBe(200);
  const stage = async (key: string) => {
    const m = (await (await s.t.app.request(`/inbox?open=${encodeURIComponent(`item:${key}`)}`, { headers: { 'x-forwarded-user': 'bob', 'x-forwarded-email': 'bob@example.com', origin: 'http://hub.test', [PAGE_HEADER]: '1' } })).json()) as PageModel;
    if (m.view.kind !== 'desk' || !('stage' in m.view.stage)) throw new Error(`no stage for ${key}`);
    return m.view.stage.stage;
  };
  expect(await stage('SW-1')).toMatchObject({ step: 'Shape it with Sprout' });
});
