import { describe, expect, test } from 'bun:test';
import { pageModel, testApp } from '../testing.ts';

/** Ada, with a question waiting on her, two items of hers Bob works, one ready now, one next, and two with no horizon. */
async function seeded() {
  const t = await testApp();
  const ada = await t.bearer('ada');
  const bob = await t.bearer('bob');
  const call = async (headers: Record<string, string>, method: string, path: string, body?: unknown): Promise<void> => {
    const r = await t.json(`/api/v1${path}`, { method, headers: { 'idempotency-key': crypto.randomUUID(), ...headers }, ...(body !== undefined ? { body: JSON.stringify(body) } : {}) });
    if (r.status >= 300) throw new Error(`${method} ${path} answered ${r.status}: ${JSON.stringify(r.body)}`);
  };
  await call(ada.headers, 'POST', '/workspaces', { name: 'Shop' });
  await call(ada.headers, 'POST', '/workspaces/shop/documents', { yaml: 'title: Shop work\nkind: { prefix: SW, name: Shop work, base: work-item, labels: [{ name: horizon, type: choice, choices: [now, next, later] }] }\nviews: []\n' });
  await call(ada.headers, 'POST', '/workspaces/shop/grants', { role: 'author', subjectKind: 'user', subjectId: bob.principal.userId });
  const items: readonly (readonly [string, Record<string, string>])[] = [
    ['Cache the prices', {}],
    ['Print the labels', {}],
    ['Weigh the parcels', {}],
    ['Ship the order', { horizon: 'now', size: 'medium' }],
    ['Count the stock', { horizon: 'next' }],
    ['Paint the sign', {}],
    ['Sweep the floor', { size: 'small' }],
  ];
  for (const [title, labels] of items) await call(ada.headers, 'PUT', '/items', { kind: 'SW', title, owner: 'ada@example.com', labels });
  // SW-1 asks Ada a question; Bob works SW-2 and SW-3.
  await call(bob.headers, 'POST', '/items/SW-1/hold', { person: 'me' });
  await call(bob.headers, 'POST', '/items/SW-1/move', { ask: 'Is the cache warm?', header: 'A question', why: 'The work waits on it.', words: true });
  for (const key of ['SW-2', 'SW-3']) {
    await call(bob.headers, 'POST', `/items/${key}/hold`, { person: 'me' });
    await call(bob.headers, 'POST', `/items/${key}/move`, { to: 'doing' });
  }
  const mine = async () => (await pageModel(t, '/mine', ada.headers, 'mine')).view;
  return { t, ada, call, mine };
}

describe('My work', () => {
  test('lays out Now, This week, Next, and Later, with what the pile lacks', async () => {
    const { mine } = await seeded();
    const m = await mine();
    expect(m.lens).toBe('when');
    expect(m.columns.map((c) => c.title)).toEqual(['Now', 'This week', 'Next', 'Later']);
    const [now, week, next, later] = m.columns;
    expect(now!.groups.find((g) => g.title === 'Needs you')?.rows.map((r) => r.key)).toEqual(['SW-1']);
    expect(now!.groups.find((g) => g.title === 'In flight')?.rows.map((r) => r.key).sort()).toEqual(['SW-2', 'SW-3']);
    expect(week!.groups.find((g) => g.title === 'Ready now')?.rows).toMatchObject([{ key: 'SW-4', size: 'M' }]);
    expect(next!.groups.flatMap((g) => g.rows.map((r) => r.key))).toEqual(['SW-5']);
    expect(later!.pile).toMatchObject({ total: 3, sample: 3, lacks: { size: 2, area: 3, horizon: 3 } });
  });

  test('keeps the lens a person picked', async () => {
    const { ada, call, mine } = await seeded();
    await call(ada.headers, 'PUT', '/me/prefs', { 'mine.lens': 'move' });
    const m = await mine();
    expect([m.lens, m.columns.map((c) => c.title)]).toEqual(['move', ['Your move', 'Your agents', 'Someone else', 'Nobody yet']]);
    await call(ada.headers, 'PUT', '/me/prefs', { 'mine.lens': 'program' });
    expect((await mine()).columns.map((c) => c.title)).toEqual(['Shop']);
  });

  test('opens at the old address', async () => {
    const { t, ada } = await seeded();
    const r = await t.app.request('/work', { headers: ada.headers });
    expect([r.status, r.headers.get('location')]).toEqual([301, '/mine']);
  });
});
