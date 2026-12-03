/** The item query's agent field, and the Work tab's filters that list agents beside people (VAN-5017). */
import { describe, expect, test } from 'bun:test';
import { testApp } from '../testing.ts';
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
  await claim(t.ctx, run, 'SW-1', undefined, 'c1');
  return { t, me, ws, shop };
}

const keys = async (s: Awaited<ReturnType<typeof seeded>>, q: string): Promise<string[]> => (await runQuery(s.t.ctx, s.me.principal, q)).rows.map((r) => r.key).sort();

describe('agents in the item filters', () => {
  test('agent: names the items an agent works now, by its name or id, any agent, or none', async () => {
    const s = await seeded();
    expect(await keys(s, 'kind: SW agent: shop')).toEqual(['SW-1']);
    expect(await keys(s, `kind: SW agent: ${s.shop.id}`)).toEqual(['SW-1']);
    expect(await keys(s, 'kind: SW agent: any')).toEqual(['SW-1']);
    expect(await keys(s, 'kind: SW agent: none')).toEqual(['SW-2']);
    expect(await keys(s, 'kind: SW agent: nobody-here')).toEqual([]);
  });

  test('the Work tab offers agents beside people in its Owner and Holder menus, each with its square face', async () => {
    const s = await seeded();
    const html = await (await s.t.app.request(`/w/${s.ws.slug}?tab=work&kind=SW&view=list`, { headers: s.me.headers })).text();
    expect(html).toContain('aria-label="Anyone working on it"');
    expect(html).toMatch(/<a role="menuitem" href="[^"]*agent%3A\+shop[^"]*"><span class="ag-face fam-[a-z]+ sm live"[^>]*><span aria-hidden="true">sh<\/span><\/span>shop on laptop-1<\/a>/);
    expect(html).toMatch(/href="[^"]*delegated%3A\+yes[^"]*"><span class="ag-face[^"]*"[^>]*>.*?<\/span><\/span>Given to agents<\/a>/);
    const narrowed = await (await s.t.app.request(`/w/${s.ws.slug}?tab=work&kind=SW&view=list&query=${encodeURIComponent('agent: shop')}`, { headers: s.me.headers })).text();
    expect(narrowed).toContain('Cache the prices');
    expect(narrowed).not.toContain('Read through the cache');
  });

  test("a row an agent works now shows the agent's step and how long it has run, as the Floor reads them", async () => {
    const s = await seeded();
    const html = await (await s.t.app.request(`/w/${s.ws.slug}?tab=work&kind=SW&view=list`, { headers: s.me.headers })).text();
    expect(html).toMatch(/<span class="run-line"><span class="live-line">[^<]+<\/span><span>under a minute<\/span><\/span>/);
  });
});
