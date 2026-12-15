/** A space's own pages (VAN-5017): who may say how the space is going. */
import { describe, expect, test } from 'bun:test';
import { pageModel, partOf, world } from '../testing.ts';

/** The Beacon space, owned by an admin, with a work kind and an author granted on it. */
const beacon = world(async (t) => {
  const ada = (await t.bearer('ada', { admin: true })).headers;
  const author = await t.bearer('grace');
  expect((await t.json('/api/v1/workspaces', { method: 'POST', headers: ada, body: JSON.stringify({ name: 'Beacon' }) })).status).toBe(201);
  expect((await t.json('/api/v1/workspaces/beacon/documents', { method: 'POST', headers: ada, body: JSON.stringify({ name: 'Beacon roadmap kind', yaml: 'title: Beacon roadmap\nkind: { prefix: BCN, name: Beacon roadmap, base: work-item }\nviews: []\n' }) })).status).toBe(201);
  await t.json('/api/v1/workspaces/beacon/grants', { method: 'POST', headers: ada, body: JSON.stringify({ role: 'author', subjectKind: 'user', subjectId: author.principal.userId }) });
  return { ada, author: author.headers };
});

describe("a space's pages", () => {
  test('its owner says how it is going; an author who is not the owner may not', async () => {
    const t = await beacon();
    const { ada, author } = t.made;
    const patch = (body: unknown, headers: Record<string, string>) => t.json('/api/v1/workspaces/beacon', { method: 'PATCH', headers: { 'idempotency-key': crypto.randomUUID(), ...headers }, body: JSON.stringify(body) });
    expect((await patch({ settings: { status: { word: 'watch' } } }, author)).status).toBe(403);
    expect((await patch({ settings: { status: { word: 'watch', story: 'The signer is down, so releases wait.' } } }, ada)).status).toBe(200);
    const set = partOf((await pageModel(t, '/w/beacon', ada, 'room')).view.board, 'space-health').health;
    expect([set.word, set.set?.by]).toEqual(['watch', 'ada@example.com']);
    expect(partOf((await pageModel(t, '/w/beacon', author, 'room')).view.board, 'space-health').health.edit).toBe(false);
  });
});
