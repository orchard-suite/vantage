/** The org reader (VAN-3081, VAN-3203): every workspace but other people's own opens to them as a viewer, and the Spaces panel lists it, the role itself lets them write nothing, and only an admin grants it and takes it away. */
import { describe, expect, test } from 'bun:test';
import { world, SAMPLE_YAML, type TestApp } from '../testing.ts';
import { agent } from '../mcp/testing.ts';

type Headers = Record<string, string>;

const kind = (prefix: string): string => `title: ${prefix} work\nkind: { prefix: ${prefix}, name: ${prefix} work, base: work-item }\nviews: []\n`;
const ITEM = '---\ntitle: Cache the prices\n---\n\nDone when prices answer from the cache.\n';

async function itemIn(t: TestApp, headers: Headers, workspace: string, prefix: string): Promise<void> {
  expect((await t.json(`/api/v1/workspaces/${workspace}/documents`, { method: 'POST', headers, body: JSON.stringify({ yaml: kind(prefix) }) })).status).toBe(201);
  await (await agent(t, headers)).call('vantage_write', { writes: [{ address: prefix, text: ITEM }] });
}

const personalOf = async (t: TestApp, headers: Headers): Promise<string> => ((await t.json('/api/v1/workspaces', { headers })).body['workspaces'] as { slug: string }[])[0]!.slug;

/** Grace owns a team workspace with an item and her own with another; Ada owns her own; an admin may make Ada an org reader. */
const shop = world(async (t) => {
  const admin = (await t.bearer('admin', { admin: true })).headers;
  const ada = await t.bearer('ada', { admin: false });
  const grace = (await t.bearer('grace', { admin: false })).headers;
  const mine = await personalOf(t, ada.headers);
  const hers = await personalOf(t, grace);
  const theirs = ((await t.json('/api/v1/workspaces', { method: 'POST', headers: grace, body: JSON.stringify({ name: 'Galley' }) })).body as { slug: string }).slug;
  await itemIn(t, ada.headers, mine, 'SW');
  await itemIn(t, grace, theirs, 'GW');
  await itemIn(t, grace, hers, 'PW');
  const keyOf = async (k: string): Promise<string> => ((await t.json(`/api/v1/items?kind=${k}`, { headers: grace })).body['rows'] as { key: string }[])[0]!.key;
  return { admin, ada: ada.headers, grace, adaId: ada.principal.userId, mine, theirs, hers, key: await keyOf('GW'), private: await keyOf('PW') };
});

async function estate() {
  const t = await shop();
  const makeReader = (by: Headers, reader: boolean) => t.json(`/api/v1/admin/users/${t.made.adaId}`, { method: 'PATCH', headers: by, body: JSON.stringify({ reader }) });
  const all = async (headers: Headers): Promise<{ slug: string; role: string }[]> => (await t.json('/api/v1/workspaces?all=true', { headers })).body['workspaces'] as { slug: string; role: string }[];
  return { t, ...t.made, makeReader, all };
}

describe('org reader', () => {
  test('only an admin grants the role and takes it away; while held, every space but another person\'s own opens as a viewer, and the Spaces panel lists it', async () => {
    const { t, admin, ada, grace, mine, theirs, hers, key, makeReader, all } = await estate();
    expect((await makeReader(grace, true)).status).toBe(403);
    expect((await makeReader(ada, true)).status).toBe(403);
    expect((await all(ada)).map((w) => w.slug)).not.toContain(theirs);
    expect((await t.json(`/api/v1/items/${key}`, { headers: ada })).status).toBe(404);
    expect((await makeReader(admin, true)).body['is_reader']).toBe(true);
    const spaces = await all(ada);
    expect([spaces.find((w) => w.slug === theirs)?.role, spaces.find((w) => w.slug === mine)?.role]).toEqual(['viewer', 'author']);
    // Another person's own space never opens to the role: not listed, not by key, not in the panel.
    expect(spaces.map((w) => w.slug)).not.toContain(hers);
    expect((await t.json(`/api/v1/items/${t.made.private}`, { headers: ada })).status).toBe(404);
    // Their library stays what they own or were shared; the Spaces panel lists the rest apart.
    expect(((await t.json('/api/v1/workspaces', { headers: ada })).body['workspaces'] as { slug: string }[]).map((w) => w.slug)).toEqual([mine]);
    const frame = (await t.json('/api/app/frame', { headers: ada })).body as { workspaces: { slug: string }[]; beyond: { slug: string }[] };
    expect([frame.workspaces.map((w) => w.slug), frame.beyond.map((w) => w.slug)]).toEqual([[mine], [theirs]]);
    expect((await t.json(`/api/v1/items/${key}`, { headers: ada })).status).toBe(200);
    expect((await t.json(`/api/v1/workspaces/${theirs}/documents/gw-work`, { headers: ada })).status).toBe(200);
    expect((await makeReader(admin, false)).body['is_reader']).toBe(false);
    expect((await t.json(`/api/v1/items/${key}`, { headers: ada })).status).toBe(404);
  });

  test("a reader's every write is refused where only the role lets them in, through the API, MCP, and every token they make", async () => {
    const { t, admin, ada, mine, theirs, key, makeReader, all } = await estate();
    await makeReader(admin, true);
    const writes: [string, string, unknown][] = [
      ['POST', `/api/v1/items/${key}/notes`, { text: 'Mine.' }],
      ['POST', `/api/v1/workspaces/${theirs}/documents`, { yaml: SAMPLE_YAML }],
      ['PUT', `/api/v1/workspaces/${theirs}/documents/gw-work`, { yaml: SAMPLE_YAML }],
      ['DELETE', `/api/v1/workspaces/${theirs}/documents/gw-work`, undefined],
    ];
    for (const [method, path, body] of writes) {
      const res = await t.json(path, { method, headers: { ...ada, 'idempotency-key': `${method}${path}` }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
      expect([path, res.status]).toEqual([path, 403]);
    }
    expect((await (await agent(t, ada)).attempt('vantage_item', { actions: [{ item: key, claim: true }] })).text).toContain(`403: you view ${key}'s space`);
    expect(await t.ctx.db.query("select 1 from item_events e join items i on i.id = e.item_id where i.key = $1 and e.type in ('noted', 'claimed')", [key])).toHaveLength(0);

    const mint = (body: Record<string, unknown>) => t.json('/api/v1/tokens', { method: 'POST', headers: ada, body: JSON.stringify({ name: 'meter', kind: 'automation', ...body }) });
    expect((await mint({ workspace: theirs, role: 'author' })).status).toBe(403);
    expect((await mint({ workspace: theirs, role: 'viewer' })).status).toBe(201);
    const every = { authorization: `Bearer ${(await mint({ workspace: '*', role: 'author' })).body['token'] as string}` };
    const spaces = await all(every);
    expect([spaces.find((w) => w.slug === theirs)?.role, spaces.find((w) => w.slug === mine)?.role]).toEqual(['viewer', 'author']);
    const personal = { authorization: `Bearer ${(await t.json('/api/v1/tokens', { method: 'POST', headers: ada, body: JSON.stringify({ name: 'cli' }) })).body['token'] as string}` };
    for (const headers of [every, personal]) {
      expect((await t.json(`/api/v1/items/${key}`, { headers })).status).toBe(200);
      expect((await t.json(`/api/v1/items/${key}/notes`, { method: 'POST', headers: { ...headers, 'idempotency-key': crypto.randomUUID() }, body: JSON.stringify({ text: 'No.' }) })).status).toBe(403);
    }
  });
});
