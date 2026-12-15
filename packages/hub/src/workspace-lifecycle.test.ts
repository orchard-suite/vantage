import { describe, expect, test } from 'bun:test';
import { agent } from './mcp/testing.ts';
import { bare, pageModel, SAMPLE_YAML, world } from './testing.ts';
import { addDays, newlyDue } from './tracking/due.ts';
import { dayOf } from './day.ts';
import { searchDocuments } from './search.ts';
import { queue } from './tracking/queue.ts';
import { runPurge } from './worker/gc.ts';
import { scheduledPublications } from './publishing/repo.ts';
import { JobLog } from './worker/jobs.ts';

const KIND = `title: Closed work
kind:
  prefix: CW
  name: Closed work
  base: work-item
views: []
`;

const item = (title: string, due: string): string => `---
title: ${title}
owner: owner@example.com
labels:
  due: ${due}
---

Kept from a tracker that is gone.
`;

/** A team workspace holding a diagram, a kind with items, a person named on an item, a delegated item, a due item, and a guest link. */
const closed = world(async (t) => {
  const admin = await t.bearer('admin', { admin: true });
  const owner = await t.bearer('owner', { admin: false });
  const named = await t.bearer('named', { admin: false });
  const viewer = await t.bearer('viewer', { admin: false });
  const ws = (await t.json('/api/v1/workspaces', { method: 'POST', headers: owner.headers, body: JSON.stringify({ name: 'Closed Project' }) })).body as { slug: string; id: string };
  expect((await t.json(`/api/v1/workspaces/${ws.slug}/grants`, { method: 'POST', headers: owner.headers, body: JSON.stringify({ role: 'viewer', subjectKind: 'user', subjectId: viewer.principal.userId }) })).status).toBe(201);
  expect((await t.json(`/api/v1/workspaces/${ws.slug}/documents`, { method: 'POST', headers: owner.headers, body: JSON.stringify({ yaml: SAMPLE_YAML.replace('title: Sample', 'title: Legacy Map') }) })).status).toBe(201);
  const hub = await agent(t, owner.headers);
  expect(await hub.call('vantage_write', { writes: [{ address: `${ws.slug}/closed-work`, text: KIND }] })).toContain('saved');
  const today = dayOf();
  await hub.call('vantage_write', { writes: [{ address: 'CW', text: item('Ship the legacy export', addDays(today, 3)) }] });
  await hub.call('vantage_tool', { tool: 'vantage_item', arguments: { actions: [{ item: 'CW-1', hold: 'named@example.com' }, { item: 'CW-1', delegate: true }] } });
  const guest = await t.json(`/api/v1/workspaces/${ws.slug}/documents/legacy-map/guest-links`, { method: 'POST', headers: owner.headers, body: JSON.stringify({ expiresInHours: 24 }) });
  expect(guest.status).toBe(201);
  return { owner, named, viewer, admin, ws, today, guestPath: new URL(guest.body['url'] as string).pathname };
});

async function seeded() {
  const t = await closed();
  return { t, ...t.made, hub: await agent(t, t.made.owner.headers) };
}

/** Everything each caller can reach of the workspace, so the before and after compare as one picture. */
async function reach(s: Awaited<ReturnType<typeof seeded>>) {
  const { t, owner, named, viewer, admin, ws, today } = s;
  const listed = async (h: Record<string, string>, all = false) => ((await t.json(`/api/v1/workspaces${all ? '?all=true' : ''}`, { headers: h })).body['workspaces'] as { slug: string }[]).some((w) => w.slug === ws.slug);
  const namedHub = await agent(t, named.headers);
  const ownerHub = await agent(t, owner.headers);
  const adminHub = await agent(t, admin.headers);
  return {
    ownerList: await listed(owner.headers),
    adminAll: await listed(admin.headers, true),
    viewerOpens: (await t.json(`/api/v1/workspaces/${ws.slug}`, { headers: viewer.headers })).status,
    adminOpens: (await t.json(`/api/v1/workspaces/${ws.slug}`, { headers: admin.headers })).status,
    documentRead: (await t.json(`/api/v1/workspaces/${ws.slug}/documents/legacy-map`, { headers: owner.headers })).status,
    search: (await searchDocuments(t.ctx.db, owner.principal, 'Legacy')).length,
    mcpRead: !(await ownerHub.attempt('vantage_read', { addresses: [`${ws.slug}/legacy-map#title`] })).isError,
    mcpFind: (await ownerHub.call('vantage_find', { query: 'Legacy' })).includes(ws.slug),
    adminOutline: (await adminHub.call('vantage_outline', {})).includes(`\n  ${ws.slug}  `),
    mcpOutline: (await ownerHub.call('vantage_outline', {})).includes(ws.slug),
    namedItem: !(await namedHub.attempt('vantage_read', { addresses: ['CW-1'] })).isError,
    kindItems: !(await ownerHub.attempt('vantage_outline', { address: 'CW' })).isError,
    queue: (await queue(t.ctx, owner.principal)).cards.some((c) => c.key === 'CW-1'),
    due: (await newlyDue(t.ctx.db, owner.principal.orgId, addDays(today, -1), { today, soonDays: 3 })).length,
    guest: (await t.app.request(s.guestPath)).status,
  };
}

describe('archived spaces (VAN-3077)', () => {
  test('an archived space reaches no one outside the admin console, and a restore brings it back as it was', async () => {
    const s = await seeded();
    const { t, owner, viewer, admin, ws } = s;
    const before = await reach(s);
    expect(before).toEqual({ ownerList: true, adminAll: true, viewerOpens: 200, adminOpens: 200, documentRead: 200, search: 1, mcpRead: true, mcpFind: true, adminOutline: false, mcpOutline: true, namedItem: true, kindItems: true, queue: true, due: 1, guest: 200 });

    expect((await t.json(`/api/v1/workspaces/${ws.slug}/archive`, { method: 'POST', headers: viewer.headers })).status).toBe(403);
    const archived = await t.json(`/api/v1/workspaces/${ws.slug}/archive`, { method: 'POST', headers: owner.headers });
    expect(archived.status).toBe(200);
    expect(archived.body['status']).toBe('archived');

    expect(await reach(s)).toEqual({ ownerList: false, adminAll: false, viewerOpens: 404, adminOpens: 404, documentRead: 404, search: 0, mcpRead: false, mcpFind: false, adminOutline: false, mcpOutline: false, namedItem: false, kindItems: false, queue: false, due: 0, guest: 404 });
    // Nothing in it moved: the rows are all still there.
    const kept = await t.ctx.db.query<{ docs: number; items: number; grants: number }>('select (select count(*)::int from documents where workspace_id = $1) as docs, (select count(*)::int from items where workspace_id = $1) as items, (select count(*)::int from grants where workspace_id = $1) as grants', [ws.id]);
    expect(kept[0]).toEqual({ docs: 2, items: 1, grants: 2 });
    // Its items are out of the search index, so no search reads past them.
    const indexed = async (): Promise<number> => (await t.ctx.db.query<{ n: number }>('select count(*)::int as n from items where workspace_id = $1 and search is not null', [ws.id]))[0]!.n;
    expect(await indexed()).toBe(0);

    const console = (await pageModel(t, '/admin/workspaces', admin.headers, 'admin-workspaces')).view;
    if ('find' in console) throw new Error('a search');
    expect(console.off.map((w) => w.name)).toContain('Closed Project');
    expect(console.live.map((w) => w.name)).not.toContain('Closed Project');
    const page = (await pageModel(t, `/admin/w/${ws.slug}`, admin.headers, 'admin-workspace')).view;
    expect(page.purge?.text).toBe('Archived');
    expect(page.calls.map((c) => c.url)).toContain(`/api/v1/admin/workspaces/${ws.slug}/restore`);

    expect((await t.json(`/api/v1/admin/workspaces/${ws.slug}/restore`, { method: 'POST', headers: owner.headers })).status).toBe(403);
    const restored = await t.json(`/api/v1/admin/workspaces/${ws.slug}/restore`, { method: 'POST', headers: admin.headers });
    expect(restored.body['status']).toBe('active');
    expect(await indexed()).toBe(1);
    expect(await reach(s)).toEqual(before);
  });

  test('a personal space is never archived, and deleting an archived space gives it a purge date', async () => {
    const t = await bare();
    const admin = await t.bearer('admin', { admin: true });
    const owner = await t.bearer('owner', { admin: false });
    const personal = (await t.ctx.db.query<{ slug: string }>("select slug from workspaces where kind = 'personal' and owner_user_id = $1", [owner.principal.userId]))[0]!;
    expect((await t.json(`/api/v1/workspaces/${personal.slug}/archive`, { method: 'POST', headers: owner.headers })).status).toBe(400);
    const ws = (await t.json('/api/v1/workspaces', { method: 'POST', headers: owner.headers, body: JSON.stringify({ name: 'Old' }) })).body as { slug: string };
    await t.json(`/api/v1/workspaces/${ws.slug}/archive`, { method: 'POST', headers: admin.headers });
    const deleted = await t.json(`/api/v1/admin/workspaces/${ws.slug}/disable`, { method: 'POST', headers: admin.headers });
    expect(deleted.body['status']).toBe('deleting');
    expect(typeof deleted.body['purgeAfter']).toBe('string');
  });
});

describe('purging a deleted space (VAN-3077)', () => {
  test('a deleted space with tracked work and files purges, and its files leave the store', async () => {
    const t = await bare();
    const admin = await t.bearer('admin', { admin: true });
    const owner = await t.bearer('owner', { admin: false });
    const ws = (await t.json('/api/v1/workspaces', { method: 'POST', headers: owner.headers, body: JSON.stringify({ name: 'Gone' }) })).body as { slug: string; id: string };
    const hub = await agent(t, owner.headers);
    await hub.call('vantage_write', { writes: [{ address: `${ws.slug}/closed-work`, text: KIND }] });
    await hub.call('vantage_write', { writes: [{ address: 'CW', text: '---\ntitle: With a file\n---\n' }] });
    const sent = await t.app.request('/api/v1/items/CW-1/files?name=a.txt', { method: 'POST', headers: { ...owner.headers, 'content-type': 'text/plain', 'idempotency-key': 'f1' }, body: 'bytes' });
    expect(sent.status).toBe(200);
    const [file] = await t.ctx.db.query<{ blob_key: string }>('select blob_key from item_files');
    await t.json(`/api/v1/admin/workspaces/${ws.slug}/disable`, { method: 'POST', headers: admin.headers });
    await t.ctx.db.query('update workspaces set purge_after = now() - interval \'1 day\' where id = $1', [ws.id]);
    const out = await runPurge(t.ctx, 'default', new JobLog());
    expect(out.purged).toBe(1);
    expect((await t.ctx.db.query('select 1 as x from workspaces where id = $1', [ws.id])).length).toBe(0);
    expect((await t.ctx.db.query('select 1 as x from items')).length).toBe(0);
    expect(await t.ctx.blob.get(file!.blob_key)).toBeUndefined();
  });
});

describe('what else an archived space holds (VAN-3077)', () => {
  const RECORD = '---\ntitle: Orders go through one API\nstatus: accepted\ncategory: 2\ndecided: 2026-11-01\ndeciders: [person@example.com]\nsaid: [decide it as written]\n---\n\n## Context\n\nTwo writers drift.\n\n## Decision\n\nOne API writes orders.\n\n## Consequences\n\n### Benefits\n\nOne writer.\n\n### Costs\n\nOne hop.\n\n## Alternatives considered\n\n### Shared database\n\nTwo writers drift.\n';
  const REQUESTS = 'title: Old requests\nkind: { prefix: OLDQ, name: Old requests, base: request }\nviews: []\n';

  test('its records, its request kind, its publications, and its connectors stop with it, and come back on restore', async () => {
    const t = await bare();
    const admin = await t.bearer('admin', { admin: true });
    const owner = await t.bearer('owner', { admin: false });
    const outsider = await t.bearer('outsider', { admin: false });
    const ws = (await t.json('/api/v1/workspaces', { method: 'POST', headers: owner.headers, body: JSON.stringify({ name: 'Old Records' }) })).body as { slug: string; id: string };
    const hub = await agent(t, owner.headers);
    expect(await hub.call('vantage_registries', { action: 'create', workspace: ws.slug, prefix: 'OLDR', name: 'Old records' })).toContain('created OLDR');
    expect(await hub.call('vantage_write', { writes: [{ address: 'OLDR', text: RECORD }] })).toContain('OLDR-2001');
    expect(await hub.call('vantage_write', { writes: [{ address: `${ws.slug}/old-requests`, text: REQUESTS }] })).toContain('saved');
    await t.ctx.db.query("insert into sources (id, org_id, name, connector, workspace_id, slug, client_id, config, approval) values ('old-push', 'default', 'Old feed', 'push', $1, 'feed', 'old-client', '{}', 'approved')", [ws.id]);
    const doc = await t.json(`/api/v1/workspaces/${ws.slug}/documents`, { method: 'POST', headers: owner.headers, body: JSON.stringify({ yaml: SAMPLE_YAML }) });
    await t.ctx.db.query("insert into publications (id, org_id, workspace_id, document_id, name, formats, target, config, trigger, audience, approval, enabled) values ('old-pub', 'default', $1, $2, 'Old export', '[\"svg\"]', 'webhook', '{}', '{\"kind\":\"schedule\",\"cron\":\"0 * * * *\"}', 'org', 'approved', true)", [ws.id, (doc.body['document'] as { id: string }).id]);
    const ask = (): Promise<{ status: number }> => t.json('/api/v1/items', { method: 'PUT', headers: { ...outsider.headers, 'idempotency-key': `q${Math.random()}` }, body: JSON.stringify({ kind: 'OLDQ', title: 'Please export again' }) });
    const reach = async () => ({
      record: !(await hub.attempt('vantage_read', { addresses: ['OLDR-2001#decision'] })).isError,
      request: (await ask()).status,
      push: (await t.json('/api/v1/connector/old-push/batches', { method: 'POST', headers: await t.connector('old-client'), body: JSON.stringify({ entities: [] }) })).status,
      scheduled: (await scheduledPublications(t.ctx.db)).some((r) => r.id === 'old-pub'),
    });
    expect(await reach()).toEqual({ record: true, request: 201, push: 202, scheduled: true });
    await t.json(`/api/v1/workspaces/${ws.slug}/archive`, { method: 'POST', headers: owner.headers });
    const off = await reach();
    expect(off.record).toBe(false);
    expect(off.request).toBeGreaterThanOrEqual(400);
    expect(off.push).toBe(403);
    expect(off.scheduled).toBe(false);
    await t.json(`/api/v1/admin/workspaces/${ws.slug}/restore`, { method: 'POST', headers: admin.headers });
    expect(await reach()).toEqual({ record: true, request: 201, push: 202, scheduled: true });
  });
});
