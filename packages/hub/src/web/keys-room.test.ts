/** The Keys and secrets room: the hub's default token end with its preview and who is told, and one token's end set by an admin alone. */
import { describe, expect, test } from 'bun:test';
import { pageModel, world } from '../testing.ts';

/** An admin, and a person with a deploy script token that never ends. */
const keys = world(async (t) => {
  const ada = await t.bearer('ada', { admin: true });
  const grace = await t.bearer('grace');
  expect((await t.json('/api/v1/tokens', { method: 'POST', headers: grace.headers, body: JSON.stringify({ name: 'deploy script' }) })).status).toBe(201);
  return { ada: ada.headers, adaId: ada.principal.userId, grace: grace.headers, graceId: grace.principal.userId };
});

async function hub() {
  const t = await keys();
  const tokens = async () => (await pageModel(t, '/admin/keys', t.made.ada, 'admin-keys')).view.tokens!;
  const told = async (userId: string) => (await t.ctx.db.query<{ title: string }>("select title from notifications where user_id = $1 and kind = 'token' order by created_at", [userId])).map((r) => r.title);
  return { t, tokens, told, ...t.made };
}

describe('the Keys and secrets room', () => {
  test('a default end previews what it dates and who is told, then dates them, tells each maker, and dates new tokens', async () => {
    const { t, tokens, told, ada, adaId, grace, graceId } = await hub();
    expect((await t.app.request('/admin/keys', { headers: grace })).status).toBe(403);
    const forever = (await tokens()).forever;
    const dry = (await t.json('/api/v1/admin/token-ends', { method: 'POST', headers: ada, body: JSON.stringify({ days: 90 }) })).body as { dryRun: boolean; tokens: unknown[]; makers: { label: string }[] };
    expect([dry.dryRun, dry.tokens.length, dry.makers.map((x) => x.label).sort()]).toEqual([true, forever, ['grace@example.com']]);
    expect((await tokens()).forever).toBe(forever);
    expect(await told(graceId)).toEqual([]);
    const done = (await t.json('/api/v1/admin/token-ends', { method: 'POST', headers: ada, body: JSON.stringify({ days: 90, dryRun: false }) })).body as { ends: string };
    const after = await tokens();
    expect(after.forever).toBe(0);
    expect(after.rows.find((r) => r.name === 'deploy script')?.ends).toBe(done.ends);
    expect(await told(graceId)).toEqual([`2 tokens of yours end on ${done.ends}`]);
    expect(await told(adaId)).toEqual([]);
    const made = (await t.json('/api/v1/tokens', { method: 'POST', headers: grace, body: JSON.stringify({ name: 'later script' }) })).body as { expiresAt: string };
    expect(made.expiresAt.slice(0, 10)).toBe(done.ends);
  });

  test("an admin sets one token's end and its maker is told; a person may not set another's", async () => {
    const { t, tokens, told, ada, grace, graceId } = await hub();
    const row = (await tokens()).rows.find((r) => r.name === 'deploy script')!;
    expect((await t.json(`/api/v1/tokens/${row.id}`, { method: 'PATCH', headers: ada, body: JSON.stringify({ ends: '2027-01-31' }) })).body).toMatchObject({ ends: '2027-01-31', told: true });
    expect((await told(graceId)).at(-1)).toBe('deploy script ends on 2027-01-31');
    const mine = (await tokens()).rows.find((r) => r.maker === 'ada@example.com')!;
    expect((await t.json(`/api/v1/tokens/${mine.id}`, { method: 'PATCH', headers: grace, body: JSON.stringify({ ends: null }) })).status).toBe(404);
  });
});
