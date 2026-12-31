import { expect, test } from 'bun:test';
import { world, type TestApp } from '../testing.ts';
import { enqueue } from '../worker/jobs.ts';
import { createWorker } from '../worker/loop.ts';

const shop = world(async (t) => {
  const me = await t.bearer('author', { admin: true });
  const ws = ((await t.json('/api/v1/workspaces', { headers: me.headers })).body['workspaces'] as { id: string; slug: string }[])[0]!;
  await t.ctx.db.query("insert into sources (id, org_id, name, slug, connector, config, workspace_id, client_id, approval) values ('s1', 'default', 'Forge', 'forge', 'git', $1, $3, 'c1', 'approved'), ('s2', 'default', 'Catalog', 'catalog', 'orrery', $2, $3, 'c1', 'approved')", [
    JSON.stringify({ forge: 'gitlab', url: 'https://git.shop.internal/api' }),
    JSON.stringify({ url: 'https://Catalog.shop.internal:8443' }),
    ws.id,
  ]);
  return { headers: me.headers, ws: ws.slug };
});

const icon = (t: TestApp, host: string, headers: Record<string, string> = {}) => t.app.request(`/api/sites/${host}/icon`, { headers });
const kept = async (t: TestApp) => (await t.ctx.db.query<{ host: string }>('select host from sprout_site_icons order by host')).map((r) => r.host);

test('a save asks for the icon of each site it links to, once, and a read asks for none', async () => {
  const t = await shop();
  const { headers, ws } = t.made;
  const made = await t.json(`/api/v1/workspaces/${ws}/documents`, { method: 'POST', headers, body: JSON.stringify({ yaml: `title: Beacon work\nkind: { prefix: BCN, name: Beacon work, base: work-item }\nviews: []\ndescription: See [the beans](https://beans.invalid/a) and https://beans.invalid/b, then http://plain.invalid.\n` }) });
  expect(made.status).toBe(201);
  const item = await t.json('/api/v1/items', { method: 'PUT', headers: { ...headers, 'idempotency-key': 'beans' }, body: JSON.stringify({ kind: 'BCN', title: 'Order beans', body: 'From [Oats](https://oats.invalid/x).' }) });
  expect(item.status, JSON.stringify(item.body)).toBeLessThan(300);
  await createWorker(t.ctx).drain();
  expect(await kept(t)).toEqual(['beans.invalid', 'oats.invalid']);
  const read = await icon(t, 'unheard.invalid', headers);
  expect([read.status, read.headers.get('content-type')]).toEqual([200, 'image/svg+xml']);
  expect(await t.ctx.db.query("select 1 from jobs where kind = 'site-icons'")).toEqual([]);
  // The links saved before the hub kept icons are read by the job its migration queues.
  await t.ctx.db.query('delete from sprout_site_icons');
  await enqueue(t.ctx.db, { orgId: 'default', kind: 'site-icons', payload: { saved: {} } });
  await createWorker(t.ctx).drain();
  expect(await kept(t)).toEqual(['beans.invalid', 'oats.invalid']);
});

test('a site wears its app, then the icon kept for it, and none is told to a stranger', async () => {
  const t = await shop({ env: { CATALOG_ASK: JSON.stringify({ url: 'https://api.shop.internal', token: 'catalog-ask', web: 'https://pages.shop.internal' }) } });
  const { headers } = t.made;
  const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47]);
  await t.ctx.db.query("insert into sprout_site_icons (host, type, bytes) values ('beans.invalid', 'image/png', $1)", [png]);
  expect((await icon(t, 'beans.invalid')).status).toBe(401);
  const beans = await icon(t, 'beans.invalid', headers);
  expect([beans.headers.get('content-type'), new Uint8Array(await beans.arrayBuffer())]).toEqual(['image/png', png]);
  // An icon long kept still shows while the hub asks its site again.
  await t.ctx.db.query("update sprout_site_icons set fetched_at = '-infinity'");
  expect((await icon(t, 'beans.invalid', headers)).headers.get('content-type')).toBe('image/png');
  await enqueue(t.ctx.db, { orgId: 'default', kind: 'site-icons', payload: { sites: ['beans.invalid'] } });
  await createWorker(t.ctx).drain();
  expect((await icon(t, 'beans.invalid', headers)).headers.get('content-type')).toBe('image/svg+xml');
  // A site inside a network is known by the connector that reads it.
  expect(await (await icon(t, 'git.shop.internal', headers)).text()).toContain('#fc6d26');
  // The catalog's pages are often at another address than the one its connector reads.
  for (const host of ['catalog.shop.internal', 'pages.shop.internal']) expect((await icon(t, host, headers)).headers.get('location')).toBe('/assets/brand/orrery-mark.svg');
  expect((await icon(t, 'shop-my.sharepoint.com', headers)).headers.get('location')).toContain('onedrive');
  expect((await icon(t, 'notsharepoint.com', headers)).headers.get('location')).toBeNull();
  // An app's logo is asked for once, however many pages wait for it; no other site is asked because somebody read it.
  await t.ctx.db.query("delete from jobs where kind = 'site-icons'");
  const asked = Promise.all([icon(t, 'dev.azure.com', headers), icon(t, 'dev.azure.com', headers)]);
  await icon(t, 'unheard.invalid', headers);
  const jobs = await t.ctx.db.query<{ sites: string[] }>("select payload -> 'sites' as sites from jobs where kind = 'site-icons'");
  await t.ctx.db.query("insert into sprout_site_icons (host, type, bytes) values ('dev.azure.com', 'image/png', $1)", [png]);
  expect([jobs.map((j) => j.sites), (await asked)[1].headers.get('content-type')]).toEqual([[['dev.azure.com']], 'image/png']);
});
