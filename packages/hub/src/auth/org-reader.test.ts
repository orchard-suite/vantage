/** The org reader (VAN-3081): every workspace opens to them as a viewer, the role itself changes nothing, and an admin grants it and takes it away. */
import { describe, expect, test } from 'bun:test';
import { testApp, SAMPLE_YAML, type TestApp } from '../testing.ts';
import { agent } from '../mcp/testing.ts';

type Headers = Record<string, string>;

const kind = (prefix: string): string => `title: ${prefix} work\nkind: { prefix: ${prefix}, name: ${prefix} work, base: work-item }\nviews: []\n`;
const ITEM = '---\ntitle: Cache the prices\n---\n\nDone when prices answer from the cache.\n';

async function itemIn(t: TestApp, headers: Headers, workspace: string, prefix: string): Promise<void> {
  expect((await t.json(`/api/v1/workspaces/${workspace}/documents`, { method: 'POST', headers, body: JSON.stringify({ yaml: kind(prefix) }) })).status).toBe(201);
  await (await agent(t, headers)).call('vantage_write', { writes: [{ address: prefix, text: ITEM }] });
}

const idOf = async (t: TestApp, headers: Headers): Promise<string> => (await t.json('/api/v1/me', { headers })).body['userId'] as string;
const personalOf = async (t: TestApp, headers: Headers): Promise<string> => ((await t.json('/api/v1/workspaces', { headers })).body['workspaces'] as { slug: string }[])[0]!.slug;

/** Bob owns a workspace with an item; Ada owns her own; an admin may make Ada an org reader. */
async function estate(): Promise<{ t: TestApp; admin: Headers; ada: Headers; bob: Headers; adaId: string; mine: string; theirs: string }> {
  const t = await testApp();
  const admin = (await t.bearer('root', { admin: true })).headers;
  const ada = (await t.bearer('ada', { admin: false })).headers;
  const bob = (await t.bearer('bob', { admin: false })).headers;
  const mine = await personalOf(t, ada);
  const theirs = await personalOf(t, bob);
  await itemIn(t, ada, mine, 'SW');
  await itemIn(t, bob, theirs, 'BW');
  return { t, admin, ada, bob, adaId: await idOf(t, ada), mine, theirs };
}

const makeReader = (t: TestApp, by: Headers, user: string, reader: boolean) => t.json(`/api/v1/admin/users/${user}`, { method: 'PATCH', headers: by, body: JSON.stringify({ reader }) });

const all = async (t: TestApp, headers: Headers): Promise<{ slug: string; role: string }[]> => (await t.json('/api/v1/workspaces?all=true', { headers })).body['workspaces'] as { slug: string; role: string }[];

describe('org reader', () => {
  test('an admin grants the role and takes it away; nobody else may', async () => {
    const { t, admin, ada, bob, adaId } = await estate();
    expect((await makeReader(t, bob, adaId, true)).status).toBe(403);
    expect((await makeReader(t, ada, adaId, true)).status).toBe(403);
    const granted = await makeReader(t, admin, adaId, true);
    expect(granted.status).toBe(200);
    expect(granted.body['is_reader']).toBe(true);
    expect((await t.json('/api/v1/me', { headers: ada })).body['reader']).toBe(true);
    expect((await makeReader(t, admin, adaId, false)).body['is_reader']).toBe(false);
    expect((await t.json('/api/v1/me', { headers: ada })).body['reader']).toBe(false);
  });

  test('a reader opens every workspace as a viewer, and their own as before', async () => {
    const { t, admin, ada, adaId, mine, theirs } = await estate();
    expect((await all(t, ada)).map((w) => w.slug)).not.toContain(theirs);
    expect((await t.json('/api/v1/items/BOB-1', { headers: ada })).status).toBe(404);
    await makeReader(t, admin, adaId, true);
    const spaces = await all(t, ada);
    expect(spaces.find((w) => w.slug === theirs)?.role).toBe('viewer');
    expect(spaces.find((w) => w.slug === mine)?.role).toBe('author');
    // Their library stays what they own or were shared; the estate is a zoom, not their sidebar.
    expect(((await t.json('/api/v1/workspaces', { headers: ada })).body['workspaces'] as { slug: string }[]).map((w) => w.slug)).toEqual([mine]);
    expect((await t.json('/api/v1/items/BOB-1', { headers: ada })).status).toBe(200);
    expect((await t.json(`/api/v1/workspaces/${theirs}/documents/bw-work`, { headers: ada })).status).toBe(200);
    await makeReader(t, admin, adaId, false);
    expect((await t.json('/api/v1/items/BOB-1', { headers: ada })).status).toBe(404);
  });

  test("a reader's every write is refused where only the role lets them in", async () => {
    const { t, admin, ada, adaId, theirs } = await estate();
    await makeReader(t, admin, adaId, true);
    const writes: [string, string, unknown][] = [
      ['POST', '/api/v1/items/BOB-1/notes', { text: 'Mine.' }],
      ['POST', `/api/v1/workspaces/${theirs}/documents`, { yaml: SAMPLE_YAML }],
      ['PUT', `/api/v1/workspaces/${theirs}/documents/bw-work`, { yaml: SAMPLE_YAML }],
      ['DELETE', `/api/v1/workspaces/${theirs}/documents/bw-work`, undefined],
    ];
    for (const [method, path, body] of writes) {
      const res = await t.json(path, { method, headers: { ...ada, 'idempotency-key': `${method}${path}` }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
      expect([path, res.status]).toEqual([path, 403]);
    }
    const out = await (await agent(t, ada)).attempt('vantage_item', { actions: [{ item: 'BOB-1', claim: true }] });
    expect(out.text).toContain("403: you view BOB-1's workspace");
    expect(await t.ctx.db.query("select 1 from item_events e join items i on i.id = e.item_id where i.key = 'BOB-1' and e.type in ('noted', 'claimed')")).toHaveLength(0);
  });

  test("a reader's tokens never reach past viewer where only the role lets them in", async () => {
    const { t, admin, ada, adaId, mine, theirs } = await estate();
    await makeReader(t, admin, adaId, true);
    const mint = (body: Record<string, unknown>) => t.json('/api/v1/tokens', { method: 'POST', headers: ada, body: JSON.stringify({ name: 'meter', kind: 'automation', ...body }) });
    expect((await mint({ workspace: theirs, role: 'author' })).status).toBe(403);
    expect((await mint({ workspace: theirs, role: 'viewer' })).status).toBe(201);
    const every = await mint({ workspace: '*', role: 'author' });
    expect(every.status).toBe(201);
    const headers = { authorization: `Bearer ${every.body['token'] as string}` };
    const spaces = await all(t, headers);
    expect(spaces.find((w) => w.slug === theirs)?.role).toBe('viewer');
    expect(spaces.find((w) => w.slug === mine)?.role).toBe('author');
    expect((await t.json('/api/v1/items/BOB-1', { headers })).status).toBe(200);
    expect((await t.json('/api/v1/items/BOB-1/notes', { method: 'POST', headers: { ...headers, 'idempotency-key': 'x' }, body: JSON.stringify({ text: 'No.' }) })).status).toBe(403);
    // A personal token carries the role too, and changes nothing with it either.
    const personal = (await t.json('/api/v1/tokens', { method: 'POST', headers: ada, body: JSON.stringify({ name: 'cli' }) })).body['token'] as string;
    const p = { authorization: `Bearer ${personal}` };
    expect((await t.json('/api/v1/items/BOB-1', { headers: p })).status).toBe(200);
    expect((await t.json('/api/v1/items/BOB-1/notes', { method: 'POST', headers: { ...p, 'idempotency-key': 'y' }, body: JSON.stringify({ text: 'No.' }) })).status).toBe(403);
  });
});
