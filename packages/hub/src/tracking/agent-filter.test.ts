/** The item query's agent field, and the Work tab's filters that list agents beside people (VAN-5017). */
import { describe, expect, test } from 'bun:test';
import { testApp, workPage } from '../testing.ts';
import { createAgent } from '../auth/agents.ts';
import type { Principal } from '../auth/principal.ts';
import { put } from './write.ts';
import { claim } from './work.ts';
import { beat } from './liveness.ts';
import { runQuery } from './query-read.ts';

const WORK = 'title: Shop work\nkind: { prefix: SW, name: Shop work, base: work-item }\nviews: []\n';

async function seeded() {
  const t = await testApp();
  const me = await t.bearer('author');
  const ws = ((await t.json('/api/v1/workspaces', { headers: me.headers })).body['workspaces'] as { slug: string }[])[0]!;
  expect((await t.json(`/api/v1/workspaces/${ws.slug}/documents`, { method: 'POST', headers: me.headers, body: JSON.stringify({ yaml: WORK }) })).status).toBe(201);
  for (const [i, title] of ['Cache the prices', 'Read through the cache'].entries()) await put(t.ctx, me.principal, { kind: 'SW', title, owner: 'me', delegate: true }, `p${i}`);
  const shop = await createAgent(t.ctx.db, { orgId: me.principal.orgId, userId: me.principal.userId, name: 'shop', client: 'vantage', host: 'laptop-1' });
  const run: Principal = { ...me.principal, agent: { id: shop.id, label: 'shop on laptop-1' }, surface: 'mcp', run: 'run-a' };
  await beat(t.ctx, run, {});
  await claim(t.ctx, run, 'AUTH-1', undefined, 'c1');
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

  test('the Work tab offers agents beside people in its Owner and Holder menus, each with its square face', async () => {
    const s = await seeded();
    const w = await workPage(s.t, `/w/${s.ws.slug}?tab=work&kind=SW&view=list`, s.me.headers);
    const holder = w.filter.menus.find((m) => m.label === 'Anyone working on it')?.items ?? [];
    const shop = holder.find((i) => i.label === 'shop on laptop-1');
    expect(shop?.href).toContain('agent%3A+shop');
    expect(shop?.lead).toEqual({ kind: 'agent', who: 'shop on laptop-1', live: true });
    const given = w.filter.menus.flatMap((m) => m.items).find((i) => i.label === 'Given to agents');
    expect(given?.href).toContain('delegated%3A+yes');
    expect(given?.lead?.kind).toBe('agent');
    const narrowed = await workPage(s.t, `/w/${s.ws.slug}?tab=work&kind=SW&view=list&query=${encodeURIComponent('agent: shop')}`, s.me.headers);
    expect(narrowed.list?.source.rows.map((r) => r.title)).toEqual(['Cache the prices']);
  });

  test("a row an agent works now shows the agent's step and how long it has run, as the Floor reads them", async () => {
    const s = await seeded();
    const w = await workPage(s.t, `/w/${s.ws.slug}?tab=work&kind=SW&view=list`, s.me.headers);
    const sub = w.list?.source.rows.find((r) => r.title === 'Cache the prices')?.sub;
    expect(sub).toMatchObject({ kind: 'working', took: 'under a minute' });
    expect(sub?.kind === 'working' ? sub.step : '').not.toBe('');
  });
});
