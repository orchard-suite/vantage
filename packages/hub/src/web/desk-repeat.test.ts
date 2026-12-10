/** A Desk card finds the item its new item may repeat, so nobody types a key, and folds one into the other in one press. */
import { describe, expect, test } from 'bun:test';
import { testApp } from '../testing.ts';
import { PAGE_HEADER } from './app-paths.ts';
import type { PageModel } from './app-page.ts';
import type { DeskModel } from './desk-model.ts';
import type { StageView } from './desk-stage-model.ts';
import { alike } from '../desk/repeats.ts';

const KIND = 'title: Shop requests\nkind: { prefix: REQ, name: Shop requests, base: request }\nviews: []\n';

async function seeded() {
  const t = await testApp();
  const ada = await t.bearer('ada');
  const browser = { 'x-forwarded-user': 'ada', 'x-forwarded-email': 'ada@example.com', origin: 'http://hub.test' };
  const ws = ((await t.json('/api/v1/workspaces', { headers: ada.headers })).body['workspaces'] as { slug: string }[])[0]!;
  expect((await t.json(`/api/v1/workspaces/${ws.slug}/documents`, { method: 'POST', headers: ada.headers, body: JSON.stringify({ yaml: KIND }) })).status).toBe(201);
  const call = async (method: string, path: string, body?: unknown) => {
    const r = await t.json(`/api/v1${path}`, { method, headers: { 'idempotency-key': crypto.randomUUID(), ...ada.headers }, ...(body !== undefined ? { body: JSON.stringify(body) } : {}) });
    if (r.status >= 300) throw new Error(`${method} ${path} answered ${r.status}: ${JSON.stringify(r.body)}`);
    return r.body;
  };
  const stage = async (row: string): Promise<StageView> => {
    const m = (await (await t.app.request(`/inbox?open=${encodeURIComponent(row)}`, { headers: { ...browser, [PAGE_HEADER]: '1' } })).json()) as PageModel;
    const at = (m.view as DeskModel).stage;
    if (!('stage' in at)) throw new Error(`${row} has no stage`);
    return at.stage;
  };
  const card = async (key: string) => (await call('GET', `/items/${key}`))['card'] as { state: string };
  return { call, stage, card };
}

describe('a card that finds a repeat', () => {
  test('titles that share most of their words are alike; ones that share a few are not', () => {
    expect(alike('A daily price feed for the shop', 'A daily price feed for the shop page')).toBeGreaterThanOrEqual(0.6);
    expect(alike('A price feed for the shop', 'A daily price feed')).toBeLessThan(0.6);
  });

  test('a new request finds the open one it repeats, the first one chosen, and keeping it folds the second in (VANR-391)', async () => {
    const s = await seeded();
    await s.call('PUT', '/items', { kind: 'REQ', title: 'A daily price feed for the shop', owner: 'me', body: 'Prices update once a day.' });
    await s.call('PUT', '/items', { kind: 'REQ', title: 'A daily price feed for the shop page', owner: 'me', body: 'Prices update once a day, before nine.' });
    const st = await s.stage('item:ADA-2');
    expect(st.form).toBe('move');
    if (st.form !== 'move') return;
    // New work asks whether to take it on, and names the item it repeats, which came first.
    expect(st.ask).toBe('Do we take this on?');
    expect(st.repeat?.other.key).toBe('ADA-1');
    expect(st.repeat?.first).toBe('other');
    expect(st.repeat?.same).toBe(false);
    expect(st.repeat?.keepFirst.label).toBe('Keep ADA-1, fold ADA-2 in');
    // Each verdict says where it leads.
    expect(st.acts.every((a) => a.result)).toBe(true);
    await s.call('POST', st.repeat!.keepFirst.api.replace('/api/v1', ''), st.repeat!.keepFirst.body);
    expect((await s.card('ADA-2')).state).toBe('duplicate');
  });

  test("two that are different, once said so, are never offered again", async () => {
    const s = await seeded();
    await s.call('PUT', '/items', { kind: 'REQ', title: 'A daily price feed for the shop', owner: 'me' });
    await s.call('PUT', '/items', { kind: 'REQ', title: 'A daily price feed for the shop page', owner: 'me' });
    const st = await s.stage('item:ADA-2');
    if (st.form !== 'move' || !st.repeat) throw new Error('no repeat');
    await s.call('POST', st.repeat.differ.api.replace('/api/v1', ''), st.repeat.differ.body);
    const again = await s.stage('item:ADA-2');
    expect(again.form === 'move' ? again.repeat : 'not a move').toBeNull();
  });
});
