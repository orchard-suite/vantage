/**
 * Microsoft Graph connectors (VAN-3084): the custom synced connector that
 * Microsoft 365 Copilot and Microsoft Search read. Each collection is its
 * own connection, so tracked items never outrank documents. The app signs
 * in with client credentials, a secret or a workload identity token file;
 * the tenant's app registration and its consent are the estate's.
 *
 * Every call to a connection waits for a place among at most 25 in flight,
 * and a 429 or any 5xx waits as the answer says, or longer each time, and
 * tries again. An existence check that still has no answer, whatever its
 * status, leaves that one item unknown. People the hub has no object id for are looked up in the
 * tenant's directory by email, which needs the app's `User.Read.All`.
 */
import { readFileSync } from 'node:fs';
import { z } from 'zod';
import type { TargetContext } from '../target.ts';
import { changeId, type AccessEntry, type Held, type IndexChange, type IndexCollection, type IndexedItem, type IndexSchema, type IndexTarget, type MembersChange } from '../index-target.ts';

const Connection = z.object({
  id: z.string().regex(/^[A-Za-z0-9]{3,32}$/).describe('The connection id: 3 to 32 letters and digits'),
  name: z.string().min(1).max(128),
});

const Config = z
  .object({
    tenantId: z.string().min(1).describe('The Entra tenant id'),
    clientId: z.string().min(1).describe("The app registration's client id"),
    secret: z.string().default('graph-client-secret').describe('Secret reference holding the client secret, unless assertionFile is set'),
    assertionFile: z.string().optional().describe('A workload identity token file, read on every sign-in, used in place of a client secret'),
    connections: z
      .object({ documents: Connection, work: Connection })
      .default({ documents: { id: 'vantagedocs', name: 'Vantage documents' }, work: { id: 'vantagework', name: 'Vantage work' } }),
    graphUrl: z.string().url().default('https://graph.microsoft.com/v1.0'),
    loginUrl: z.string().url().default('https://login.microsoftonline.com'),
    inFlight: z.number().int().min(1).max(25).default(25).describe('Calls in flight per connection; Graph allows 25'),
    schemaWaitSeconds: z.number().int().min(0).max(3600).default(600).describe('How long a register waits for a schema to be ready before it gives up until the next try'),
    pollSeconds: z.number().min(0).max(60).default(10),
    tries: z.number().int().min(1).max(10).default(6).describe('Tries per call when Graph throttles or fails (429 or 5xx)'),
    backoffSeconds: z.number().min(0).max(30).default(2).describe('The first wait before trying a call again when Graph names none; each later wait doubles, up to a minute'),
  })
  .strict();

export type GraphConnectorConfig = z.output<typeof Config>;

const sleep = (seconds: number): Promise<void> => new Promise((r) => setTimeout(r, seconds * 1000));

/** The id a workspace's members group has in every connection: letters and digits only. */
export const membersGroupId = (workspaceId: string): string => `ws${workspaceId.replace(/[^A-Za-z0-9]/g, '')}`.slice(0, 128);

/** A collection's schema as Graph takes it. */
export function graphSchema(schema: IndexSchema): { baseType: string; properties: Record<string, unknown>[] } {
  return {
    baseType: 'microsoft.graph.externalItem',
    properties: schema.properties.map((p) => ({
      name: p.name,
      type: p.type === 'dateTime' ? 'DateTime' : 'String',
      ...(p.searchable ? { isSearchable: true } : {}),
      ...(p.queryable ? { isQueryable: true } : {}),
      ...(p.retrievable ? { isRetrievable: true } : {}),
      ...(p.refinable ? { isRefinable: true } : {}),
      ...(p.label ? { labels: [p.label] } : {}),
    })),
  };
}

/** An access entry as a Graph ACL entry. */
export function graphAcl(a: AccessEntry): { type: string; value: string; accessType: 'grant' } {
  if (a.kind === 'person') return { type: 'user', value: a.objectId, accessType: 'grant' };
  if (a.kind === 'group') return { type: 'group', value: a.groupId, accessType: 'grant' };
  return { type: 'externalGroup', value: membersGroupId(a.workspaceId), accessType: 'grant' };
}

/** An indexed item as the body Graph takes for it. */
export function graphItem(item: IndexedItem): Record<string, unknown> {
  return { acl: item.acl.map(graphAcl), properties: { ...item.properties }, content: { type: 'text', value: item.content } };
}

/** At most `n` at once. */
function gate(n: number): <T>(f: () => Promise<T>) => Promise<T> {
  let active = 0;
  const waiting: (() => void)[] = [];
  return async (f) => {
    if (active >= n) await new Promise<void>((r) => waiting.push(r));
    active++;
    try {
      return await f();
    } finally {
      active--;
      waiting.shift()?.();
    }
  };
}

interface Answer {
  readonly status: number;
  readonly body: Record<string, unknown>;
  readonly location: string | null;
}

/** One target's sign-in and its gates, kept for the life of the process. */
interface Session {
  token?: { value: string; until: number } | undefined;
  readonly gates: Map<string, <T>(f: () => Promise<T>) => Promise<T>>;
  /** Members groups known to exist, as `connection/group`. */
  readonly groups: Set<string>;
}

/** A body as JSON, or nothing when it is empty or not JSON. */
function parsed(text: string): Record<string, unknown> {
  try {
    return text ? (JSON.parse(text) as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

const why = (a: Answer): string => {
  const e = a.body['error'] as { code?: string; message?: string } | undefined;
  return `${a.status} ${e?.code ?? ''} ${e?.message ?? ''}`.replace(/\s+/g, ' ').trim();
};

export function graphConnectorTarget(): IndexTarget<GraphConnectorConfig> {
  const sessions = new Map<string, Session>();
  const sessionOf = (c: GraphConnectorConfig): Session => {
    const key = `${c.tenantId}/${c.clientId}/${c.graphUrl}`;
    const s = sessions.get(key) ?? { gates: new Map(), groups: new Set<string>() };
    sessions.set(key, s);
    return s;
  };

  async function token(ctx: TargetContext<GraphConnectorConfig>, s: Session): Promise<string> {
    if (s.token && s.token.until > Date.now() + 60_000) return s.token.value;
    const c = ctx.config;
    const form = new URLSearchParams({ client_id: c.clientId, grant_type: 'client_credentials', scope: `${new URL(c.graphUrl).origin}/.default` });
    if (c.assertionFile) {
      form.set('client_assertion_type', 'urn:ietf:params:oauth:client-assertion-type:jwt-bearer');
      form.set('client_assertion', readFileSync(c.assertionFile, 'utf8').trim());
    } else form.set('client_secret', await ctx.secrets(c.secret));
    const res = await ctx.fetch(`${c.loginUrl.replace(/\/$/, '')}/${c.tenantId}/oauth2/v2.0/token`, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: form });
    const body = (await res.json().catch(() => ({}))) as { access_token?: string; expires_in?: number; error_description?: string };
    if (!res.ok || !body.access_token) throw new Error(`Graph sign-in failed: ${res.status} ${body.error_description ?? ''}`.trim());
    s.token = { value: body.access_token, until: Date.now() + (body.expires_in ?? 3600) * 1000 };
    ctx.log.info('graph.signed_in', { tenant: c.tenantId, expiresIn: body.expires_in ?? 3600 });
    return s.token.value;
  }

  /** One call to Graph through the connection's gate, waiting and trying again when told to. */
  async function call(ctx: TargetContext<GraphConnectorConfig>, connection: string, method: string, path: string, body?: unknown): Promise<Answer> {
    const s = sessionOf(ctx.config);
    const g = s.gates.get(connection) ?? gate(ctx.config.inFlight);
    s.gates.set(connection, g);
    const url = path.startsWith('http') ? path : `${ctx.config.graphUrl.replace(/\/$/, '')}${path}`;
    return g(async () => {
      for (let attempt = 1; ; attempt++) {
        const res = await ctx.fetch(url, {
          method,
          headers: { authorization: `Bearer ${await token(ctx, s)}`, ...(body === undefined ? {} : { 'content-type': 'application/json' }) },
          ...(body === undefined ? {} : { body: JSON.stringify(body) }),
          ...(ctx.signal ? { signal: ctx.signal } : {}),
        });
        const text = await res.text();
        const answer: Answer = { status: res.status, body: parsed(text), location: res.headers.get('location') };
        if ((res.status === 429 || res.status >= 500) && attempt < ctx.config.tries) {
          const told = res.headers.get('retry-after');
          const seconds = told !== null && Number.isFinite(Number(told)) && Number(told) >= 0 ? Number(told) : Math.min(60, ctx.config.backoffSeconds * 2 ** (attempt - 1));
          ctx.log.warn('graph.retry', { connection, method, status: res.status, attempt, seconds, error: why(answer) });
          await sleep(seconds);
          continue;
        }
        if (res.status === 401) s.token = undefined;
        return answer;
      }
    });
  }

  /** Waits until the poll says ready, or gives up after the config's wait. */
  async function waitFor(ctx: TargetContext<GraphConnectorConfig>, what: string, poll: () => Promise<'ready' | 'waiting'>): Promise<void> {
    const until = Date.now() + ctx.config.schemaWaitSeconds * 1000;
    for (;;) {
      if ((await poll()) === 'ready') return;
      if (Date.now() >= until) throw new Error(`${what} is not ready yet; the next push tries again`);
      await sleep(ctx.config.pollSeconds);
    }
  }

  async function registerOne(ctx: TargetContext<GraphConnectorConfig>, schema: IndexSchema): Promise<void> {
    const conn = ctx.config.connections[schema.collection];
    const base = `/external/connections/${conn.id}`;
    const found = await call(ctx, conn.id, 'GET', base);
    if (found.status === 404) {
      const made = await call(ctx, conn.id, 'POST', '/external/connections', { id: conn.id, name: conn.name, description: schema.description });
      if (made.status >= 300 && made.status !== 409) throw new Error(`Graph refused connection ${conn.id}: ${why(made)}`);
      ctx.log.info('graph.connection.created', { connection: conn.id });
    } else if (found.status >= 300) throw new Error(`Graph did not answer for connection ${conn.id}: ${why(found)}`);
    const want = graphSchema(schema);
    const held = await call(ctx, conn.id, 'GET', `${base}/schema`);
    const names = new Set(((held.body['properties'] as { name?: string }[] | undefined) ?? []).map((p) => p.name));
    if (held.status >= 300 || want.properties.some((p) => !names.has(String(p['name'])))) {
      const patched = await call(ctx, conn.id, 'PATCH', `${base}/schema`, want);
      // A 409 is a schema already on its way; the connection's state says when it lands.
      if (patched.status >= 300 && patched.status !== 409) throw new Error(`Graph refused the schema of ${conn.id}: ${why(patched)}`);
      ctx.log.info('graph.schema.sent', { connection: conn.id, properties: want.properties.length, status: patched.status });
      if (patched.location) {
        await waitFor(ctx, `the schema of ${conn.id}`, async () => {
          const op = await call(ctx, conn.id, 'GET', patched.location!);
          if (op.body['status'] === 'failed') throw new Error(`Graph failed the schema of ${conn.id}: ${JSON.stringify(op.body['error'] ?? {})}`);
          return op.body['status'] === 'completed' ? 'ready' : 'waiting';
        });
      }
    }
    await waitFor(ctx, `connection ${conn.id}`, async () => {
      const c = await call(ctx, conn.id, 'GET', base);
      const state = String(c.body['state'] ?? '');
      if (state === 'limitExceeded') throw new Error(`connection ${conn.id} is over the tenant's item limit`);
      return state === 'ready' ? 'ready' : 'waiting';
    });
    ctx.log.info('graph.connection.ready', { connection: conn.id });
  }

  async function change(ctx: TargetContext<GraphConnectorConfig>, c: IndexChange): Promise<string | undefined> {
    const collection: IndexCollection = c.op === 'put' ? c.item.collection : c.collection;
    const conn = ctx.config.connections[collection].id;
    const path = `/external/connections/${conn}/items/${changeId(c)}`;
    const a = c.op === 'put' ? await call(ctx, conn, 'PUT', path, graphItem(c.item)) : await call(ctx, conn, 'DELETE', path);
    if (a.status < 300 || (c.op === 'remove' && a.status === 404)) return undefined;
    return why(a);
  }

  async function members(ctx: TargetContext<GraphConnectorConfig>, m: MembersChange): Promise<string | undefined> {
    const s = sessionOf(ctx.config);
    const group = membersGroupId(m.workspaceId);
    for (const conn of [ctx.config.connections.documents.id, ctx.config.connections.work.id]) {
      const groups = `/external/connections/${conn}/groups`;
      if (!s.groups.has(`${conn}/${group}`)) {
        const made = await call(ctx, conn, 'POST', groups, { id: group, displayName: `Vantage workspace ${m.workspaceId}` });
        if (made.status >= 300 && made.status !== 409) return `group ${group} in ${conn}: ${why(made)}`;
        s.groups.add(`${conn}/${group}`);
      }
      const results = await Promise.all([
        ...m.add.map(async (id) => {
          const a = await call(ctx, conn, 'POST', `${groups}/${group}/members`, { id, type: 'user', identitySource: 'azureActiveDirectory' });
          return a.status < 300 || a.status === 409 ? undefined : `add ${id} to ${group} in ${conn}: ${why(a)}`;
        }),
        ...m.remove.map(async (id) => {
          const a = await call(ctx, conn, 'DELETE', `${groups}/${group}/members/${id}`);
          return a.status < 300 || a.status === 404 ? undefined : `remove ${id} from ${group} in ${conn}: ${why(a)}`;
        }),
      ]);
      const failed = results.filter(Boolean);
      if (failed.length) return failed.join('; ');
    }
    return undefined;
  }

  return {
    id: 'graph-connector',
    description: 'Microsoft Graph connectors, which Microsoft 365 Copilot and Microsoft Search read',
    configSchema: Config,
    async register(ctx, schemas) {
      for (const schema of schemas) await registerOne(ctx, schema);
    },
    async apply(ctx, changes) {
      const reasons = await Promise.all(changes.map((c) => change(ctx, c)));
      const failed = changes.flatMap((c, i) => (reasons[i] ? [{ id: changeId(c), reason: reasons[i]! }] : []));
      ctx.log.info('graph.applied', { changes: changes.length, failed: failed.length });
      return { done: changes.filter((_, i) => !reasons[i]).map(changeId), failed };
    },
    async syncMembers(ctx, changes) {
      const reasons = await Promise.all(changes.map((m) => members(ctx, m)));
      const failed = changes.flatMap((m, i) => (reasons[i] ? [{ id: m.workspaceId, reason: reasons[i]! }] : []));
      ctx.log.info('graph.members', { groups: changes.length, added: changes.reduce((n, m) => n + m.add.length, 0), removed: changes.reduce((n, m) => n + m.remove.length, 0), failed: failed.length });
      return { done: changes.filter((_, i) => !reasons[i]).map((m) => m.workspaceId), failed };
    },
    async held(ctx, collection, ids): Promise<Held> {
      const conn = ctx.config.connections[collection].id;
      const answers = await Promise.all(ids.map((id) => call(ctx, conn, 'GET', `/external/connections/${conn}/items/${id}`)));
      const held = new Set<string>();
      const unknown = new Map<string, string>();
      answers.forEach((a, i) => {
        if (a.status < 300) held.add(ids[i]!);
        // Any other answer than held or not held, even a refusal, is no answer for this one item: asked again next pass.
        else if (a.status !== 404) unknown.set(ids[i]!, why(a));
      });
      // Only the connection itself, gone, ends the pass; a failed sign-in already threw.
      if (unknown.size) {
        const found = await call(ctx, conn, 'GET', `/external/connections/${conn}`);
        if (found.status === 404) throw new Error(`Graph has no connection ${conn}: ${why(found)}`);
      }
      if (unknown.size) ctx.log.warn('graph.held.unknown', { connection: conn, asked: ids.length, unknown: unknown.size, first: [...unknown].slice(0, 3).map(([id, reason]) => `${id}: ${reason}`) });
      return { held, unknown };
    },
    async objectIds(ctx, emails) {
      const out = new Map<string, string>();
      let none = 0, many = 0, failed = 0;
      await Promise.all(
        emails.map(async (email) => {
          const quoted = email.replace(/'/g, "''");
          const filter = encodeURIComponent(`mail eq '${quoted}' or userPrincipalName eq '${quoted}'`);
          const a = await call(ctx, 'directory', 'GET', `/users?$filter=${filter}&$select=id&$top=2`);
          if (a.status >= 300) {
            failed++;
            if (failed === 1) ctx.log.warn('graph.people.failed', { status: a.status, error: why(a) });
            return;
          }
          const found = ((a.body['value'] as { id?: string }[] | undefined) ?? []).filter((u) => typeof u.id === 'string');
          if (found.length === 1) out.set(email, found[0]!.id!);
          else if (found.length) many++;
          else none++;
        }),
      );
      ctx.log.info('graph.people', { asked: emails.length, found: out.size, none, many, failed });
      return out;
    },
  };
}
