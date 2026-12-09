/** Automation tokens over many workspaces (VAN-2014): a set or every workspace its maker is a member of, at one role, never past the maker; a viewer one never writes. */
import { describe, expect, test } from 'bun:test';
import { testApp, SAMPLE_YAML, type TestApp } from '../testing.ts';
import { agent } from '../mcp/testing.ts';
import { sealSession } from './session.ts';

const kind = (prefix: string): string => `title: ${prefix} work\nkind: { prefix: ${prefix}, name: ${prefix} work, base: work-item }\nviews: []\n`;
const ITEM = '---\ntitle: Cache the prices\n---\n\nDone when prices answer from the cache.\n';

type Headers = Record<string, string>;

/** A kind in the workspace and its first item, written as the person. */
async function itemIn(t: TestApp, headers: Headers, workspace: string, prefix: string): Promise<void> {
  expect((await t.json(`/api/v1/workspaces/${workspace}/documents`, { method: 'POST', headers, body: JSON.stringify({ yaml: kind(prefix) }) })).status).toBe(201);
  await (await agent(t, headers)).call('vantage_write', { writes: [{ address: prefix, text: ITEM }] });
}

async function token(t: TestApp, headers: Headers, body: Record<string, unknown>): Promise<{ status: number; headers: Headers; body: Record<string, unknown> }> {
  const made = await t.json('/api/v1/tokens', { method: 'POST', headers, body: JSON.stringify({ name: 'meter', kind: 'automation', ...body }) });
  return { status: made.status, body: made.body, headers: { authorization: `Bearer ${made.body['token'] as string}` } };
}

/** Ada owns two workspaces with an item each; Bob owns one Ada cannot open. */
async function estate(): Promise<{ t: TestApp; ada: Headers; bob: Headers; personal: string; team: string; theirs: string }> {
  const t = await testApp();
  const ada = (await t.bearer('ada')).headers;
  const bob = (await t.bearer('bob')).headers;
  const personal = ((await t.json('/api/v1/workspaces', { headers: ada })).body['workspaces'] as { slug: string }[])[0]!.slug;
  const team = (await t.json('/api/v1/workspaces', { method: 'POST', headers: ada, body: JSON.stringify({ name: 'Shop' }) })).body['slug'] as string;
  const theirs = ((await t.json('/api/v1/workspaces', { headers: bob })).body['workspaces'] as { slug: string }[])[0]!.slug;
  await itemIn(t, ada, personal, 'SW');
  await itemIn(t, ada, team, 'SX');
  await itemIn(t, bob, theirs, 'BW');
  return { t, ada, bob, personal, team, theirs };
}

const feedItems = async (t: TestApp, headers: Headers): Promise<string[]> => [...new Set(((await t.json('/api/v1/changes', { headers })).body['changes'] as { item: string }[]).map((c) => c.item))].sort();

describe('automation tokens over many workspaces', () => {
  test("a reader follows the change feed across every workspace its maker opens, and no further, as its agent", async () => {
    const { t, ada, personal, team, theirs } = await estate();
    const reader = await token(t, ada, { workspace: '*', role: 'viewer', agent: 'tally' });
    expect(reader.status).toBe(201);
    expect(reader.body['scope']).toEqual({ reach: 'maker', role: 'viewer' });
    const me = (await t.json('/api/v1/me', { headers: reader.headers })).body;
    expect((me['agent'] as { label: string }).label).toBe('tally');
    expect(await feedItems(t, reader.headers)).toEqual(['ADA-1', 'SX-1']);
    const spaces = (await t.json('/api/v1/workspaces', { headers: reader.headers })).body['workspaces'] as { slug: string; role: string }[];
    expect(spaces.map((w) => w.slug).sort()).toEqual([personal, team].sort());
    expect(spaces.every((w) => w.role === 'viewer')).toBe(true);
    expect(spaces.map((w) => w.slug)).not.toContain(theirs);
    expect((await t.json('/api/v1/items/SX-1', { headers: reader.headers })).status).toBe(200);
    expect((await t.json('/api/v1/items/BOB-1', { headers: reader.headers })).status).toBe(404);
  });

  test('a reader is refused every write: the API, MCP, and pages alike', async () => {
    const { t, ada, personal } = await estate();
    const { headers } = await token(t, ada, { workspace: '*', role: 'viewer' });
    const page = await (await t.app.request('/settings/tokens', { headers: { cookie: `vantage_session=${await sealSession(t.ctx.config.SESSION_SECRET, (await t.json('/api/v1/me', { headers: ada })).body['userId'] as string)}` } })).text();
    expect(page).toContain('Every workspace, viewer');
    const writes: [string, string, unknown][] = [
      ['POST', '/api/v1/items/ADA-1/notes', { text: 'Mine.' }],
      ['POST', `/api/v1/workspaces/${personal}/documents`, { yaml: SAMPLE_YAML }],
      ['PUT', `/api/v1/workspaces/${personal}/documents/sw-work`, { yaml: SAMPLE_YAML }],
      ['DELETE', `/api/v1/workspaces/${personal}/documents/sw-work`, undefined],
      ['POST', '/api/v1/workspaces', { name: 'More' }],
      ['POST', '/api/v1/tokens', { name: 'x' }],
      ['POST', '/mcp', { jsonrpc: '2.0', id: 1, method: 'tools/list' }],
      ['POST', '/auth/device/approve', undefined],
    ];
    for (const [method, path, body] of writes) {
      const res = await t.json(path, { method, headers, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
      expect([path, res.status, res.body['error']]).toEqual([path, 403, 'a viewer token for many workspaces only reads']);
    }
    expect((await t.json('/api/v1/items/ADA-1', { headers })).status).toBe(200);
  });

  test('an author token over a set of workspaces writes in each it names, and only there', async () => {
    const { t, ada, personal, team, theirs } = await estate();
    expect((await token(t, ada, { workspaces: [personal, theirs], role: 'author' })).status).toBe(404);
    expect((await token(t, ada, { workspaces: [personal], role: 'author' })).status).toBe(201);
    const desk = await token(t, ada, { workspaces: [personal, team], role: 'author', agent: 'dispatch' });
    expect(desk.status).toBe(201);
    expect((desk.body['scope'] as { workspaceIds: string[] }).workspaceIds).toHaveLength(2);
    for (const [key, n] of [['ADA-1', 'a'], ['SX-1', 'b']] as const) {
      expect((await t.json(`/api/v1/items/${key}/notes`, { method: 'POST', headers: { ...desk.headers, 'idempotency-key': n }, body: JSON.stringify({ text: 'Action item.' }) })).status).toBeLessThan(300);
    }
    expect((await t.json('/api/v1/items/BOB-1/notes', { method: 'POST', headers: { ...desk.headers, 'idempotency-key': 'c' }, body: JSON.stringify({ text: 'No.' }) })).status).toBe(404);
    const events = await t.ctx.db.query<{ agent_id: string | null }>("select agent_id from item_events where type = 'noted'");
    expect(events.length).toBe(2);
    expect(events.every((e) => e.agent_id === desk.body['agent'])).toBe(true);
  });

  test("a token never holds more than its maker: author over every workspace is viewer where the maker views", async () => {
    const { t, ada, theirs } = await estate();
    const bob = (await t.bearer('bob')).headers;
    const adaId = ((await t.json('/api/v1/me', { headers: ada })).body['userId']) as string;
    expect((await t.json(`/api/v1/workspaces/${theirs}/grants`, { method: 'POST', headers: bob, body: JSON.stringify({ role: 'viewer', subjectKind: 'user', subjectId: adaId }) })).status).toBeLessThan(300);
    const every = await token(t, ada, { workspace: '*', role: 'author' });
    const spaces = (await t.json('/api/v1/workspaces', { headers: every.headers })).body['workspaces'] as { slug: string; role: string }[];
    expect(spaces.find((w) => w.slug === theirs)?.role).toBe('viewer');
    expect(spaces.filter((w) => w.slug !== theirs).every((w) => w.role === 'author')).toBe(true);
    expect((await t.json('/api/v1/items/BOB-1/notes', { method: 'POST', headers: { ...every.headers, 'idempotency-key': 'x' }, body: JSON.stringify({ text: 'No.' }) })).status).toBe(403);
    expect(await feedItems(t, every.headers)).toEqual(['ADA-1', 'BOB-1', 'SX-1']);
  });

  test('a token names a role and exactly one of workspace and workspaces', async () => {
    const { t, ada, personal } = await estate();
    expect((await token(t, ada, { workspace: '*' })).status).toBe(403);
    expect((await token(t, ada, { workspace: personal, workspaces: [personal], role: 'viewer' })).status).toBe(403);
    expect((await token(t, ada, { role: 'viewer' })).status).toBe(403);
  });

  test('a token pinned to one workspace behaves as before: its one workspace, at its role', async () => {
    const { t, ada, personal } = await estate();
    const viewer = await token(t, ada, { workspace: personal, role: 'viewer' });
    expect(viewer.body['scope']).toMatchObject({ role: 'viewer' });
    expect(viewer.body['scope']).not.toHaveProperty('reach');
    expect(((await t.json('/api/v1/workspaces', { headers: viewer.headers })).body['workspaces'] as { slug: string }[]).map((w) => w.slug)).toEqual([personal]);
    const refused = await t.json('/api/v1/items/ADA-1/notes', { method: 'POST', headers: { ...viewer.headers, 'idempotency-key': 'v' }, body: JSON.stringify({ text: 'No.' }) });
    expect(refused.status).toBe(403);
    expect(refused.body['error']).not.toBe('a viewer token for many workspaces only reads');
    const author = await token(t, ada, { workspace: personal, role: 'author' });
    expect(((await t.json('/api/v1/workspaces', { headers: author.headers })).body['workspaces'] as { slug: string; role: string }[]).map((w) => [w.slug, w.role])).toEqual([[personal, 'author']]);
    expect((await t.json('/api/v1/items/ADA-1/notes', { method: 'POST', headers: { ...author.headers, 'idempotency-key': 'a' }, body: JSON.stringify({ text: 'Started.' }) })).status).toBeLessThan(300);
  });

  test('an item that names the maker in a workspace outside the token stays out of its reach; the person still sees it', async () => {
    const { t, ada, bob, personal, team } = await estate();
    // Bob's own workspace, which Ada cannot open, holds an item that names her as its owner, delegated to her agents.
    expect((await t.json('/api/v1/items', { method: 'PUT', headers: { ...bob, 'idempotency-key': 'b2' }, body: JSON.stringify({ kind: 'BW', title: 'Ada answers this', owner: 'ada@example.com' }) })).status).toBe(201);
    expect((await t.json('/api/v1/items', { method: 'PUT', headers: { ...ada, 'idempotency-key': 'd2' }, body: JSON.stringify({ item: 'BOB-2', delegate: true }) })).status).toBeLessThan(300);
    const owned = async (headers: Headers): Promise<string[]> => ((await t.json('/api/v1/items?owner=me', { headers })).body['rows'] as { key: string }[]).map((r) => r.key);
    const queued = async (headers: Headers): Promise<string[]> => ((await t.json('/api/v1/items?list=queue', { headers })).body['cards'] as { key: string }[]).map((r) => r.key);
    const mine = async (headers: Headers): Promise<string[]> => ((await t.json('/api/v1/items?list=mine', { headers })).body['owned'] as { rows: { key: string }[] }).rows.map((r) => r.key);

    // The person, with a session's rights, sees it everywhere: unchanged.
    expect(await feedItems(t, ada)).toContain('BOB-2');
    expect((await t.json('/api/v1/items/BOB-2', { headers: ada })).status).toBe(200);
    expect(await owned(ada)).toContain('BOB-2');
    expect(await mine(ada)).toContain('BOB-2');
    expect(await queued(ada)).toContain('BOB-2');
    expect(await (await agent(t, ada)).call('vantage_read', { addresses: ['BOB-2'] })).toContain('Ada answers this');

    const one = await token(t, ada, { workspace: personal, role: 'author', agent: 'desk' });
    const set = await token(t, ada, { workspaces: [personal, team], role: 'author' });
    const every = await token(t, ada, { workspace: '*', role: 'viewer' });
    for (const tok of [one, set, every]) {
      expect(tok.status).toBe(201);
      expect(await feedItems(t, tok.headers)).not.toContain('BOB-2');
      expect((await t.json('/api/v1/items/BOB-2', { headers: tok.headers })).status).toBe(404);
      expect((await t.json('/api/v1/items?keys=BOB-2', { headers: tok.headers })).body['items']).not.toContainEqual(expect.objectContaining({ card: expect.anything() }));
      expect(await owned(tok.headers)).not.toContain('BOB-2');
      expect(await mine(tok.headers)).not.toContain('BOB-2');
      expect(await queued(tok.headers)).not.toContain('BOB-2');
    }
    // What the token covers it still sees: the items in its own workspaces.
    expect(await feedItems(t, one.headers)).toEqual(['ADA-1']);
    expect(await feedItems(t, every.headers)).toEqual(['ADA-1', 'SX-1']);
    for (const tok of [one, set]) {
      const read = await (await agent(t, tok.headers)).attempt('vantage_read', { addresses: ['BOB-2'] });
      expect(read.text).not.toContain('Ada answers this');
      expect(read.text).toContain('no item BOB-2');
    }
  });
});
