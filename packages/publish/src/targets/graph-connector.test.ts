/** The Graph connectors target (VAN-3084) against a stand-in Graph: sign-in, two connections, schemas waited for, items, members groups, throttling, and the nightly check. */
import { expect, test } from 'bun:test';
import { INDEX_SCHEMAS, type IndexedItem } from '../index-target.ts';
import { graphConnectorTarget, membersGroupId, type GraphConnectorConfig } from './graph-connector.ts';

const quiet = { debug() {}, info() {}, warn() {}, error() {} };

interface StandIn {
  fetch: typeof fetch;
  readonly connections: Map<string, { state: string; schema?: { properties: { name: string; labels?: string[] }[] }; pollsLeft: number }>;
  readonly items: Map<string, Record<string, unknown>>;
  readonly groups: Map<string, Set<string>>;
  readonly calls: string[];
  /** The most calls in flight at once, by connection. */
  readonly peak: Map<string, number>;
  /** The next n item writes answer 429. */
  throttle: number;
  /** Item ids whose existence check answers 504, each for so many more calls. */
  readonly failing: Map<string, number>;
  readonly refused: Set<string>;
  /** The tenant's people, as their mail, user principal name, and object id. */
  readonly people: { mail: string; upn: string; id: string }[];
  tokens: number;
}

/** A Graph that holds what it is sent, takes two polls to provision a schema, and answers slowly enough to count calls in flight. */
function standIn(): StandIn {
  const s: StandIn = { connections: new Map(), items: new Map(), groups: new Map(), calls: [], peak: new Map(), throttle: 0, failing: new Map(), refused: new Set(), people: [], tokens: 0, fetch: undefined as unknown as typeof fetch };
  const active = new Map<string, number>();
  const json = (status: number, body?: unknown, headers: Record<string, string> = {}): Response => new Response(body === undefined ? null : JSON.stringify(body), { status, headers: { 'content-type': 'application/json', ...headers } });
  const handle = async (method: string, path: string, body: Record<string, unknown> | undefined): Promise<Response> => {
    let m: RegExpExecArray | null;
    if (method === 'POST' && path === '/v1.0/external/connections') {
      s.connections.set(String(body!['id']), { state: 'draft', pollsLeft: 0 });
      return json(201, body);
    }
    if ((m = /^\/v1\.0\/external\/connections\/(\w+)$/.exec(path))) {
      const c = s.connections.get(m[1]!);
      if (!c) return json(404, { error: { code: 'NotFound', message: 'no connection' } });
      if (c.schema && c.state === 'draft' && c.pollsLeft-- <= 0) c.state = 'ready';
      return json(200, { id: m[1], state: c.state });
    }
    if ((m = /^\/v1\.0\/external\/connections\/(\w+)\/schema$/.exec(path))) {
      const c = s.connections.get(m[1]!)!;
      if (method === 'GET') return c.schema ? json(200, c.schema) : json(404, { error: { code: 'NotFound' } });
      c.schema = body as never;
      c.pollsLeft = 2;
      return json(202, undefined, { location: `https://graph.test/v1.0/external/connections/${m[1]}/operations/op1` });
    }
    if ((m = /^\/v1\.0\/external\/connections\/(\w+)\/operations\/op1$/.exec(path))) {
      const c = s.connections.get(m[1]!)!;
      return json(200, { status: c.pollsLeft-- > 0 ? 'inprogress' : 'completed' });
    }
    if ((m = /^\/v1\.0\/external\/connections\/(\w+)\/items\/(\w+)$/.exec(path))) {
      const key = `${m[1]}/${m[2]}`;
      if (method === 'PUT' && s.throttle > 0) {
        s.throttle--;
        return json(429, { error: { code: 'TooManyRequests' } }, { 'retry-after': '0' });
      }
      if (method === 'GET' && s.refused.has(m[2]!)) return json(403, { error: { code: 'AccessDenied', message: "The client doesn't have permission to perform the action." } });
      if (method === 'GET' && (s.failing.get(m[2]!) ?? 0) > 0) {
        s.failing.set(m[2]!, s.failing.get(m[2]!)! - 1);
        return json(504, { error: { code: 'UnknownError', message: '' } });
      }
      if (method === 'PUT') s.items.set(key, body!);
      if (method === 'GET') return s.items.has(key) ? json(200, s.items.get(key)) : json(404, { error: { code: 'NotFound' } });
      if (method === 'DELETE') return s.items.delete(key) ? json(204) : json(404, { error: { code: 'NotFound' } });
      return json(200, {});
    }
    if ((m = /^\/v1\.0\/external\/connections\/(\w+)\/groups$/.exec(path))) {
      const key = `${m[1]}/${body!['id']}`;
      if (s.groups.has(key)) return json(409, { error: { code: 'Conflict' } });
      s.groups.set(key, new Set());
      return json(201, body);
    }
    if ((m = /^\/v1\.0\/external\/connections\/(\w+)\/groups\/(\w+)\/members(?:\/([\w-]+))?$/.exec(path))) {
      const g = s.groups.get(`${m[1]}/${m[2]}`)!;
      if (method === 'POST') g.add(String(body!['id']));
      else g.delete(m[3]!);
      return json(201, {});
    }
    return json(400, { error: { code: 'BadRequest', message: `${method} ${path}` } });
  };

  s.fetch = (async (url: string | URL | Request, init?: RequestInit) => {
    const u = new URL(String(url));
    const method = init?.method ?? 'GET';
    if (u.host === 'login.test') {
      s.tokens++;
      const form = new URLSearchParams(String(init?.body));
      expect(form.get('client_secret')).toBe('secret-graph-client-secret');
      expect(form.get('scope')).toBe('https://graph.test/.default');
      return json(200, { access_token: 'tok', expires_in: 3600 });
    }
    expect(new Headers(init?.headers).get('authorization')).toBe('Bearer tok');
    const conn = /connections\/(\w+)/.exec(u.pathname)?.[1] ?? 'none';
    s.calls.push(`${method} ${u.pathname}`);
    active.set(conn, (active.get(conn) ?? 0) + 1);
    s.peak.set(conn, Math.max(s.peak.get(conn) ?? 0, active.get(conn)!));
    await new Promise((r) => setTimeout(r, 1));
    try {
      if (u.pathname === '/v1.0/users') {
        // The one filter the target sends: mail or user principal name equal to an email, case aside.
        const filter = /^mail eq '(.*)' or userPrincipalName eq '(.*)'$/.exec(u.searchParams.get('$filter') ?? '');
        expect(filter).not.toBeNull();
        const email = filter![1]!.replace(/''/g, "'").toLowerCase();
        return json(200, { value: s.people.filter((p) => p.mail.toLowerCase() === email || p.upn.toLowerCase() === email).map((p) => ({ id: p.id })) });
      }
      return await handle(method, u.pathname, init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : undefined);
    } finally {
      active.set(conn, active.get(conn)! - 1);
    }
  }) as unknown as typeof fetch;
  return s;
}

const target = graphConnectorTarget();
const ctxOf = (g: StandIn, extra: Partial<GraphConnectorConfig> = {}) => ({
  config: target.configSchema.parse({ tenantId: 'tenant1', clientId: 'app1', graphUrl: 'https://graph.test/v1.0', loginUrl: 'https://login.test', pollSeconds: 0, ...extra }),
  secrets: async (ref: string) => `secret-${ref}`,
  log: quiet,
  now: () => new Date('2026-12-01T10:00:00Z'),
  fetch: g.fetch,
});

const page = (id: string, acl: IndexedItem['acl'] = [{ kind: 'person', objectId: 'oid-ada' }]): IndexedItem => ({
  id,
  collection: 'documents',
  properties: { title: 'How checkout pays', url: 'https://hub.test/w/shop/notes#n', iconUrl: 'https://hub.test/icon-192.png', workspace: 'shop', kind: 'page', state: '', date: '2026-12-01T09:00:00.000Z', owner: '', source: 'vantage' },
  content: '# How checkout pays',
  acl,
});

test('each connection gets its schema and labels, and a schema not ready within its wait ends the pass for now', async () => {
  // makes two connections, sends each schema with its labels, and waits until each is ready
  {
    const g = standIn();
    await target.register(ctxOf(g), Object.values(INDEX_SCHEMAS));
    expect([...g.connections.keys()]).toEqual(['vantagedocs', 'vantagework']);
    for (const c of g.connections.values()) {
      expect(c.state).toBe('ready');
      expect(c.schema!.properties.filter((p) => p.labels).map((p) => [p.name, p.labels])).toEqual([['title', ['title']], ['url', ['url']], ['iconUrl', ['iconUrl']]]);
    }
    expect(g.calls.filter((c) => c.endsWith('/operations/op1')).length).toBeGreaterThanOrEqual(4);
    // A second register finds both ready and sends nothing.
    const before = g.calls.filter((c) => c.startsWith('PATCH')).length;
    await target.register(ctxOf(g), Object.values(INDEX_SCHEMAS));
    expect(g.calls.filter((c) => c.startsWith('PATCH')).length).toBe(before);
  }
  // gives up for now when a schema is not ready within its wait
  {
    const g = standIn();
    await expect(target.register(ctxOf(g, { schemaWaitSeconds: 0 }), [INDEX_SCHEMAS.documents])).rejects.toThrow('not ready yet');
  }
});

test('items go with their access list and content, a failed item is named with why, and a missing removal counts as done; a connection that is gone ends the pass', async () => {
  // puts items with their access list and content, removes them, and counts a missing removal as done
  {
    const g = standIn();
    const c = ctxOf(g);
    await target.register(c, Object.values(INDEX_SCHEMAS));
    const r = await target.apply(c, [{ op: 'put', item: page('page_a', [{ kind: 'person', objectId: 'oid-ada' }, { kind: 'group', groupId: 'grp-1' }, { kind: 'members', workspaceId: 'w_1' }]) }, { op: 'remove', id: 'page_gone', collection: 'documents' }]);
    expect(r).toEqual({ done: ['page_a', 'page_gone'], failed: [] });
    expect(g.items.get('vantagedocs/page_a')).toEqual({
      acl: [
        { type: 'user', value: 'oid-ada', accessType: 'grant' },
        { type: 'group', value: 'grp-1', accessType: 'grant' },
        { type: 'externalGroup', value: 'wsw1', accessType: 'grant' },
      ],
      properties: page('x').properties,
      content: { type: 'text', value: '# How checkout pays' },
    });
    expect(await target.held(c, 'documents', ['page_a', 'page_b'])).toEqual({ held: new Set(['page_a']), unknown: new Map() });
    await target.apply(c, [{ op: 'remove', id: 'page_a', collection: 'documents' }]);
    expect(g.items.size).toBe(0);
  }
  // names each failed item with why, and fails the rest of nothing
  {
    const g = standIn();
    const c = ctxOf(g, { tries: 1 });
    await target.register(c, Object.values(INDEX_SCHEMAS));
    g.throttle = 1;
    const r = await target.apply(c, [{ op: 'put', item: page('page_1') }]);
    expect(r.done).toEqual([]);
    expect(r.failed).toEqual([{ id: 'page_1', reason: '429 TooManyRequests' }]);
  }
  // a connection that is gone ends the pass
  {
    const g = standIn();
    const c = ctxOf(g);
    await target.register(c, Object.values(INDEX_SCHEMAS));
    g.refused.add('page_a');
    g.connections.delete('vantagedocs');
    await expect(target.held(c, 'documents', ['page_a', 'page_b'])).rejects.toThrow('Graph has no connection vantagedocs');
  }
});

test('calls stay under the per-connection limit, and a throttled or unanswered check is tried again or left unknown, never an error', async () => {
  // keeps at most 25 calls in flight per connection, and a 429 waits and tries again
  {
    const g = standIn();
    const c = ctxOf(g);
    // A target of its own, so its one sign-in is counted here.
    const fresh = graphConnectorTarget();
    await fresh.register(c, Object.values(INDEX_SCHEMAS));
    g.throttle = 10;
    const changes = Array.from({ length: 120 }, (_, i) => ({ op: 'put' as const, item: page(`page_${i}`) }));
    const r = await fresh.apply(c, changes);
    expect(r.failed).toEqual([]);
    expect(g.items.size).toBe(120);
    expect(g.peak.get('vantagedocs')).toBe(25);
    expect(g.tokens).toBe(1);
  }
  // a 504 on an existence check is tried again, and one that never answers is unknown, not an error
  {
    const g = standIn();
    const c = ctxOf(g, { backoffSeconds: 0, tries: 3 });
    await target.register(c, Object.values(INDEX_SCHEMAS));
    await target.apply(c, [{ op: 'put', item: page('page_a') }, { op: 'put', item: page('page_b') }]);
    g.failing.set('page_a', 2);
    g.failing.set('page_b', 3);
    expect(await target.held(c, 'documents', ['page_a', 'page_b', 'page_c'])).toEqual({ held: new Set(['page_a']), unknown: new Map([['page_b', '504 UnknownError']]) });
    expect(g.calls.filter((x) => x === 'GET /v1.0/external/connections/vantagedocs/items/page_a')).toHaveLength(3);
  }
  // a 403 on one existence check leaves that item unknown, and the rest are checked
  {
    const g = standIn();
    const c = ctxOf(g, { backoffSeconds: 0, tries: 3 });
    await target.register(c, Object.values(INDEX_SCHEMAS));
    const ids = Array.from({ length: 40 }, (_, i) => `page_${i}`);
    await target.apply(c, ids.slice(0, 30).map((id) => ({ op: 'put' as const, item: page(id) })));
    g.refused.add('page_7');
    expect(await target.held(c, 'documents', ids)).toEqual({
      held: new Set(ids.slice(0, 30).filter((id) => id !== 'page_7')),
      unknown: new Map([['page_7', "403 AccessDenied The client doesn't have permission to perform the action."]]),
    });
  }
});

test('each connection keeps a members group by object id, and a person is found by mail or principal name only when one alone matches', async () => {
  // keeps a members group in each connection, adding and removing people by object id
  {
    const g = standIn();
    const c = ctxOf(g);
    await target.register(c, Object.values(INDEX_SCHEMAS));
    expect(await target.syncMembers(c, [{ workspaceId: 'w_1', add: ['oid-ada', 'oid-ben'], remove: [] }])).toEqual({ done: ['w_1'], failed: [] });
    expect(await target.syncMembers(c, [{ workspaceId: 'w_1', add: [], remove: ['oid-ben'] }])).toEqual({ done: ['w_1'], failed: [] });
    for (const conn of ['vantagedocs', 'vantagework']) expect(g.groups.get(`${conn}/${membersGroupId('w_1')}`)).toEqual(new Set(['oid-ada']));
  }
  // finds a person by mail or user principal name, and leaves out one it cannot name alone
  {
    const g = standIn();
    g.people.push({ mail: 'ada@example.com', upn: 'ada@example.onmicrosoft.com', id: 'oid-ada' }, { mail: '', upn: "o'neil@example.com", id: 'oid-oneil' }, { mail: 'twin@example.com', upn: 'twin1@example.com', id: 'oid-t1' }, { mail: 'twin@example.com', upn: 'twin2@example.com', id: 'oid-t2' });
    const found = await target.objectIds(ctxOf(g), ['Ada@Example.com', "o'neil@example.com", 'twin@example.com', 'ghost@example.com']);
    expect(found).toEqual(new Map([['Ada@Example.com', 'oid-ada'], ["o'neil@example.com", 'oid-oneil']]));
  }
});

