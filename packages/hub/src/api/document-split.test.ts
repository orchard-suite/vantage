import { describe, expect, test } from 'bun:test';
import { TOOL_DOOR } from '@vantage/mcp';
import { bare, world, SAMPLE_YAML, type TestApp } from '../testing.ts';
import { agent } from '../mcp/testing.ts';

type Ws = { slug: string };

const STORE = `${SAMPLE_YAML}  - id: data
    title: Data
    question: Where do orders live?
    include: { tags: [context] }
`;
const LEDGER = `title: Ledger
nodes:
  - name: Shop API
    type: api
  - name: Orders DB
    type: database
relations:
  - { from: shop-api, to: orders-db, label: writes, tags: [data] }
views:
  - id: data
    title: Data
    include: { tags: [data] }
`;

async function diagram(t: TestApp, headers: Record<string, string>, ws: string, name: string, yaml: string): Promise<{ id: string; slug: string }> {
  await t.json(`/api/v1/workspaces/${ws}/documents`, { method: 'POST', headers, body: JSON.stringify({ yaml, name }) });
  const docs = (await t.json(`/api/v1/workspaces/${ws}/documents`, { headers })).body['documents'] as { id: string; slug: string; name: string }[];
  return docs.find((d) => d.name === name)!;
}

/** An admin's personal space with the Store map, and the Ledger team space with the Ledger. */
const split = world(async (t) => {
  const me = await t.bearer('admin', { admin: true });
  const home = ((await t.json('/api/v1/workspaces', { headers: me.headers })).body['workspaces'] as Ws[])[0]!.slug;
  const team = ((await t.json('/api/v1/workspaces', { method: 'POST', headers: me.headers, body: JSON.stringify({ name: 'Ledger team' }) })).body as Ws).slug;
  return { headers: me.headers, home, team, store: await diagram(t, me.headers, home, 'Store map', STORE), ledger: await diagram(t, me.headers, team, 'Ledger', LEDGER) };
});

describe('a split leaves a link at each view that left', () => {
  test('an old link to a split view opens the document that holds it now, through a later move too', async () => {
    const t = await split();
    const { home, store, ledger } = t.made;
    const me = { headers: t.made.headers };
    const team = { slug: t.made.team };
    const splitStore = (body: Record<string, unknown>) => t.json(`/api/v1/documents/${store.id}/move`, { method: 'POST', headers: me.headers, body: JSON.stringify(body) });
    const open = (path: string) => t.app.request(path, { headers: me.headers });

    expect((await splitStore({ views: ['data'] })).status).toBe(400);
    expect((await splitStore({ views: ['data'], into: `${team.slug}/${ledger.slug}`, slug: 'other' })).status).toBe(400);
    const missing = await splitStore({ views: ['context'], into: `${team.slug}/${ledger.slug}` });
    expect(missing.status).toBe(400);
    expect(missing.body['error']).toContain('does not hold context');

    const done = await splitStore({ views: ['data'], into: `${team.slug}/${ledger.slug}` });
    expect(done.status).toBe(200);
    expect(done.body).toMatchObject({ views: ['data'], taken: ['data'], into: { workspace: team.slug, slug: ledger.slug } });
    const head = (await t.json(`/api/v1/workspaces/${home}/documents/${store.slug}`, { headers: me.headers })).body['headVersion'] as { id: string; message: string };
    expect(head.message).toBe(`split: data moved to ${team.slug}/${ledger.slug}`);
    const yaml = await (await open(`/api/v1/workspaces/${home}/documents/${store.slug}/versions/${head.id}?format=yaml`)).text();
    expect(yaml).toContain('id: context');
    expect(yaml).not.toContain('id: data');

    const old = await open(`/w/${home}/${store.slug}?view=data&box=orders-db`);
    expect(old.status).toBe(302);
    expect(old.headers.get('location')).toBe(`/w/${team.slug}/${ledger.slug}?view=data&box=orders-db`);
    expect((await open(`/w/${home}/${store.slug}?view=context`)).status).toBe(200);

    // The source moves later: its old address sends the link on, and the view's link still answers there.
    await t.json(`/api/v1/documents/${store.id}/move`, { method: 'POST', headers: me.headers, body: JSON.stringify({ slug: 'store-atlas' }) });
    expect((await open(`/w/${home}/${store.slug}?view=data`)).headers.get('location')).toBe(`/w/${home}/store-atlas?view=data`);
    expect((await open(`/w/${home}/store-atlas?view=data`)).headers.get('location')).toBe(`/w/${team.slug}/${ledger.slug}?view=data`);
  });

  test('a split done by hand is recorded over mcp, and nothing is taken out', async () => {
    const t = await bare();
    const me = await t.bearer('agent');
    const a = await agent(t, me.headers);
    const ws = /saved (\S+)\/store version/.exec(await a.call('vantage_write', { writes: [{ address: '~/store', text: SAMPLE_YAML }] }))![1]!;
    await a.call('vantage_write', { writes: [{ address: `${ws}/ledger`, text: LEDGER }] });
    const answer = await a.call(TOOL_DOOR, { tool: 'vantage_move', arguments: { address: `${ws}/store`, views: ['data'], into: `${ws}/ledger` } });
    expect(answer).toContain(`split data from ${ws}/store into ${ws}/ledger`);
    expect(answer).toContain('data had already left');
    const history = await a.call(TOOL_DOOR, { tool: 'vantage_history', arguments: { address: `${ws}/store` } });
    expect(history).not.toContain('split:');
    expect((await t.app.request(`/w/${ws}/store?view=data`, { headers: me.headers })).headers.get('location')).toBe(`/w/${ws}/ledger?view=data`);
  });
});
