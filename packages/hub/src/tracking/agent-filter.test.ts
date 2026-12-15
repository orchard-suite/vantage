/** The item query's agent field (VAN-5017). */
import { describe, expect, test } from 'bun:test';
import { world } from '../testing.ts';
import { createAgent } from '../auth/agents.ts';
import type { Principal } from '../auth/principal.ts';
import { put } from './write.ts';
import { claim } from './work.ts';
import { beat } from './liveness.ts';
import { runQuery } from './query-read.ts';

const WORK = 'title: Shop work\nkind: { prefix: SW, name: Shop work, base: work-item }\nviews: []\n';

const base = world(async (t) => {
  const me = await t.bearer('author');
  const ws = ((await t.json('/api/v1/workspaces', { headers: me.headers })).body['workspaces'] as { slug: string }[])[0]!;
  expect((await t.json(`/api/v1/workspaces/${ws.slug}/documents`, { method: 'POST', headers: me.headers, body: JSON.stringify({ yaml: WORK }) })).status).toBe(201);
  for (const [i, title] of ['Cache the prices', 'Read through the cache'].entries()) await put(t.ctx, me.principal, { kind: 'SW', title, owner: 'me', delegate: true }, `p${i}`);
  const shop = await createAgent(t.ctx.db, { orgId: me.principal.orgId, userId: me.principal.userId, name: 'shop', client: 'vantage', host: 'laptop-1' });
  const run: Principal = { ...me.principal, agent: { id: shop.id, label: 'shop on laptop-1' }, surface: 'mcp', run: 'run-a' };
  await beat(t.ctx, run, {});
  await claim(t.ctx, run, 'AUTH-1', undefined, 'c1');
  return { me, shop, ws };
});

async function seeded() {
  const t = await base();
  const { me, shop, ws } = t.made;
  return { t, me, ws, shop };
}

const keys = async (s: Awaited<ReturnType<typeof seeded>>, q: string): Promise<string[]> => (await runQuery(s.t.ctx, s.me.principal, q)).rows.map((r) => r.key).sort();

describe('agents in the item filters', () => {
  test('agent: names the items an agent works now, by its name or id, any agent, or none', async () => {
    const s = await seeded();
    expect(await keys(s, 'kind: SW agent: shop')).toEqual(['AUTH-1']);
    expect(await keys(s, `kind: SW agent: ${s.shop.id}`)).toEqual(['AUTH-1']);
    expect(await keys(s, 'kind: SW agent: any')).toEqual(['AUTH-1']);
    expect(await keys(s, 'kind: SW agent: none')).toEqual(['AUTH-2']);
    expect(await keys(s, 'kind: SW agent: nobody-here')).toEqual([]);
  });
});
