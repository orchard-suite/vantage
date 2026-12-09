/** Ready is a contract (VAN-0007): the shipped agentic kind approves only shaped work, and stale work cannot start. */
import { afterEach, describe, expect, test } from 'bun:test';
import { testApp, type TestApp } from '../testing.ts';
import { approved, refusal, SHAPED } from './footing-kit.ts';
import { holds } from './recheck.ts';
import { link, move, put } from './write.ts';

const opened: TestApp[] = [];
afterEach(async () => {
  for (const t of opened.splice(0)) await t.ctx.db.close();
});

const KINDS = [
  'title: Team work\nkind: { prefix: TW, name: Team work, base: agentic-work, parts: [TW] }\nviews: []\n',
  'title: Team unknowns\nkind: { prefix: UNK, name: Team unknowns, base: unknown }\nviews: []\n',
];

async function world() {
  const t = await testApp();
  opened.push(t);
  const ada = await t.bearer('ada');
  const ws = ((await t.json('/api/v1/workspaces', { headers: ada.headers })).body['workspaces'] as { slug: string }[])[0]!;
  for (const yaml of KINDS) expect((await t.json(`/api/v1/workspaces/${ws.slug}/documents`, { method: 'POST', headers: ada.headers, body: JSON.stringify({ yaml }) })).status).toBe(201);
  const p = ada.principal;
  await put(t.ctx, p, { kind: 'TW', title: 'Queue the orders', owner: 'me', body: 'Orders go through a queue.' }, 'w1');
  await move(t.ctx, p, 'ADA-1', { to: 'shaping' }, 's1');
  return { t, p };
}

describe('an approval to build', () => {
  test('needs a Done when, a size, and every unknown it waits on answered', async () => {
    const { t, p } = await world();
    const bare = await refusal(move(t.ctx, p, 'ADA-1', { to: 'ready' }, 'r1'));
    expect(bare.message).toContain('a Done when list first');
    expect(bare.message).toMatch(/; and .*size/);
    await put(t.ctx, p, { item: 'ADA-1', labels: { size: 'small' }, body: SHAPED }, 'b1');
    await put(t.ctx, p, { kind: 'UNK', title: 'Which queue do orders use', owner: 'me', labels: { by: 'research' } }, 'u1');
    await link(t.ctx, p, 'ADA-1', { rel: 'waits-on', target: 'ADA-2' }, 'l1');
    const waits = await refusal(move(t.ctx, p, 'ADA-1', { to: 'ready' }, 'r2'));
    expect(waits.message).toContain('every unknown it waits on answered or dropped first (ADA-2)');
    expect(waits.message).not.toContain('Done when');
    await move(t.ctx, p, 'ADA-2', { to: 'answered', note: 'The platform queue.' }, 'a1');
    expect((await move(t.ctx, p, 'ADA-1', { to: 'ready' }, 'r3')).line).toContain('shaping → ready');
  });
});

describe('stale work', () => {
  test('cannot start until its owner says it still holds', async () => {
    const s = await approved(opened);
    await s.ruled(s.two.ref, { decision: 'Prices are cached for an hour now.', message: 'cache longer' });
    expect(await s.stale()).toEqual(['AUTH-2']);
    const no = await refusal(move(s.t.ctx, s.p, 'AUTH-2', { to: 'building' }, 'b1'));
    expect(no.message).toContain('AUTH-2 is stale');
    expect(no.message).toContain('AUTH-2#footing');
    await holds(s.t.ctx, s.p, 'AUTH-2', { note: 'An hour is still fast.' }, 'h1');
    expect((await move(s.t.ctx, s.p, 'AUTH-2', { to: 'building' }, 'b2')).line).toContain('ready → building');
  });
});
