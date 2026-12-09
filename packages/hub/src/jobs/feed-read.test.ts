/** Every feed entry's address reads as it stands (VAN-3115): a run never guesses how to read a thing the feed named. */
import { describe, expect, test } from 'bun:test';
import { RUN_HEADER } from '@vantage/mcp';
import { seeded } from './fixture.ts';
import { installJob, switchInstall } from './install-write.ts';
import { installById } from './install.ts';
import { fireInstall } from './fire.ts';
import { workspaceAt } from '../text/workspace-at.ts';
import { writeDay } from '../journal/store.ts';

const MAP = 'title: Ledger map\nnodes:\n  - { id: api, name: API }\nviews:\n  - { id: main, title: Main }\n';

describe("a feed entry's address", () => {
  test('reads with text/read for a day, a document, a kind, an item, and a record', async () => {
    const { t, ada, bob } = await seeded();
    const home = await workspaceAt(t.ctx, bob.principal, '~', 'author');
    const send = (method: string, path: string, body: unknown) => t.json(`/api/v1${path}`, { method, headers: { 'idempotency-key': crypto.randomUUID(), ...bob.headers }, body: JSON.stringify(body) });
    expect((await writeDay(t.ctx, bob.principal, home, '2026-11-01', '# One', { revision: undefined, surface: 'browser' })).status).toBe('saved');
    expect((await send("POST", `/workspaces/${home.slug}/documents`, { yaml: MAP })).status).toBe(201);
    expect((await send('POST', `/workspaces/${home.slug}/documents`, { yaml: 'title: Chores\nkind: { prefix: CHR, name: Chores, base: work-item }\nviews: []\n' })).status).toBe(201);
    expect((await send('PUT', '/items', { kind: 'CHR', title: 'Sweep the porch' })).status).toBeLessThan(300);
    expect((await send('POST', `/workspaces/${home.slug}/registries`, { prefix: 'BOBD', name: 'Own decisions' })).status).toBeLessThan(300);
    expect((await send('POST', '/registries/BOBD/decisions', { title: 'Walk at noon', category: 0, decidedOn: '2026-11-20', context: 'c', decision: 'd', consequences: 'x' })).status).toBeLessThan(300);

    const coach = await installJob(t.ctx, ada.principal, { workspace: home.slug, template: 'goal-coach', people: ['bob@example.com'] });
    await switchInstall(t.ctx, ada.principal, coach.id, true, 'bob@example.com');
    const install = (await installById(t.ctx.db, ada.principal.orgId, coach.id))!;
    const run = (await fireInstall(t.ctx, install, bob.principal.userId, { hand: bob.principal.userId })).run!;
    const pulled = (await t.json('/api/v1/feed', { headers: { ...bob.headers, [RUN_HEADER]: run } })).body as unknown as { entries: { kind: string; address: string }[] };
    const read = await Promise.all(pulled.entries.map(async (e) => `${e.kind} ${e.address} ${(await t.json(`/api/v1/text/read?address=${encodeURIComponent(e.address)}`, { headers: bob.headers })).status}`));
    expect(pulled.entries.map((e) => e.kind).sort()).toEqual(['day', 'document', 'document', 'item', 'record']);
    expect(read.filter((r) => !r.endsWith(' 200'))).toEqual([]);
    await t.ctx.db.close();
  });
});
