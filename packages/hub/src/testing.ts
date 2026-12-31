/** Test fixtures: an app context over a database of its own on the machine's test Postgres and an in-memory blob store. */
import { isUnread, type Unread, type WidgetData, type WidgetSlot } from './web/today-model.ts';
import type { WidgetKind } from './widgets/kinds.ts';
import type { Meter } from '@opentelemetry/api';
import { scoped } from './db/test-scope.ts';
import { eventReadsChecked } from './db/event-reads.ts';
import { silentLogger } from './log.ts';
import type { AppContext } from './context.ts';
import type { Db } from './db/db.ts';
import { ensureUser, type Identity } from './auth/identity.ts';
import { DEFAULT_ORG } from './auth/authenticate.ts';
import type { Principal, SystemRole } from './auth/principal.ts';
import { createHubApp } from './web/app.ts';
import { createToken } from './auth/tokens.ts';
import type { Connector } from '@vantage/connectors';
import type { IndexTarget } from '@vantage/publish';
import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT, type JWK } from 'jose';
import { connectorTokensFrom } from './auth/connector-token.ts';
import { issuerTokensFrom } from './auth/issuer-token.ts';
import { follow } from './models/model.ts';
import { MODELS } from './models/models.ts';
import { buildDesks, markMoved } from './models/desk.ts';
import { factsPass } from './tracking/item-facts.ts';
import { cellsPass } from './program/cells.ts';
import { countPass } from './analytics/count.ts';
import type { ItemModel } from './web/item-model.ts';
import type { WorkView } from './web/work-page.ts';
import { FRAME_PATH, PAGE_HEADER } from './web/app-paths.ts';
import type { PageModel } from './web/app-page.ts';
import type { FrameModel } from './web/frame-model.ts';
import type { ViewKind, ViewOf } from './web/views.ts';
import { noNetwork, scratchContext, tighten } from './scratch.ts';
import { testPool } from './db/test-pool.ts';

export { noNetwork, tighten };

export const TEST_CONNECTOR_ISSUER = 'https://login.example/tenant/v2.0';
export const TEST_CONNECTOR_AUDIENCE = 'api://hub-client-id';
export const TEST_CONNECTOR_ROLE = 'Vantage.Connector';
export const TEST_POOL_ROLE = 'Vantage.ConnectorPool';
export const TEST_MODULE_ROLE = 'Vantage.Module';
export const TEST_API_SCOPE = 'access_as_user';

export interface ServedIssuer {
  readonly url: string;
  /** A connector app's token, as the issuer signs it for the audience it serves. */
  sign(clientId: string): Promise<string>;
  stop(): void;
}

/** An issuer served over HTTP, discovery and keys, for a hub started as its own process (a bench) that fetches them. */
export async function servedIssuer(audience: string, role = TEST_CONNECTOR_ROLE): Promise<ServedIssuer> {
  const { privateKey, publicKey } = await generateKeyPair('RS256');
  const jwk: JWK = { ...(await exportJWK(publicKey)), kid: 'served', alg: 'RS256', use: 'sig' };
  let url = '';
  const server = Bun.serve({
    port: 0,
    fetch(req): Response {
      const path = new URL(req.url).pathname;
      if (path === '/.well-known/openid-configuration') return Response.json({ issuer: url, jwks_uri: `${url}/keys` });
      if (path === '/keys') return Response.json({ keys: [jwk] });
      return new Response('not found', { status: 404 });
    },
  });
  url = `http://127.0.0.1:${server.port}`;
  const sign = (clientId: string): Promise<string> => new SignJWT({ azp: clientId, idtyp: 'app', roles: [role] }).setProtectedHeader({ alg: 'RS256', kid: 'served' }).setIssuer(url).setAudience(audience).setSubject(`sp-${clientId}`).setIssuedAt().setExpirationTime('2h').sign(privateKey);
  return { url, sign, stop: () => void server.stop(true) };
}

let issuer: ReturnType<typeof generateKeyPair> | undefined;

/** The test issuer's key pair, made once: an RSA key costs a tenth of a second of work, and every test hub wants one. */
function issuerKey(): ReturnType<typeof generateKeyPair> {
  issuer ??= generateKeyPair('RS256');
  return issuer;
}

/** A signing key that stands in for the issuer: connector tokens the test hub accepts, and ones it must refuse. */
export async function connectorIssuer() {
  const { privateKey, publicKey } = await issuerKey();
  const jwk: JWK = { ...(await exportJWK(publicKey)), kid: 'k1', alg: 'RS256', use: 'sig' };
  const sign = (clientId: string, claims: Record<string, unknown> = {}, opts: { aud?: string; iss?: string } = {}) =>
    new SignJWT({ azp: clientId, idtyp: 'app', roles: [TEST_CONNECTOR_ROLE], ...claims })
      .setProtectedHeader({ alg: 'RS256', kid: 'k1' })
      .setIssuer(opts.iss ?? TEST_CONNECTOR_ISSUER)
      .setAudience(opts.aud ?? TEST_CONNECTOR_AUDIENCE)
      .setSubject(`sp-${clientId}`)
      .setIssuedAt()
      .setExpirationTime('1h')
      .sign(privateKey);
  const tokens = connectorTokensFrom({ issuer: TEST_CONNECTOR_ISSUER, audiences: [TEST_CONNECTOR_AUDIENCE], role: TEST_CONNECTOR_ROLE, poolRole: TEST_POOL_ROLE, moduleRole: TEST_MODULE_ROLE, keys: createLocalJWKSet({ keys: [jwk] }) }, silentLogger);
  /** A person's token for the hub that an app got from the issuer on their behalf: Entra's shape, a sub of the app's own and the person's oid. */
  const delegated = (clientId: string, person: { oid: string; email: string }) =>
    new SignJWT({ azp: clientId, scp: TEST_API_SCOPE, oid: person.oid, email: person.email })
      .setProtectedHeader({ alg: 'RS256', kid: 'k1' })
      .setIssuer(TEST_CONNECTOR_ISSUER)
      .setAudience(TEST_CONNECTOR_AUDIENCE)
      .setSubject(`${person.oid}-for-${clientId}`)
      .setIssuedAt()
      .setExpirationTime('1h')
      .sign(privateKey);
  const people = issuerTokensFrom({ issuer: TEST_CONNECTOR_ISSUER, audiences: [TEST_CONNECTOR_AUDIENCE], scopeName: TEST_API_SCOPE, groupsClaim: 'groups', personClaim: 'oid', objectIdClaim: 'oid', keys: createLocalJWKSet({ keys: [jwk] }) }, silentLogger);
  return { sign, tokens, delegated, people };
}

export const TEST_ENV: Record<string, string> = {
  // Off here, so a test that is not about approvals makes a connector that sends at once; a held one still waits.
  PUBLICATION_APPROVAL: 'false',
  CONNECTOR_APPROVAL: 'false',
  DATABASE_URL: 'pglite://memory',
  PUBLIC_URL: 'http://hub.test',
  AUTH_MODE: 'none',
  SESSION_SECRET: 'test-session-secret-test-session-secret',
  SECRETS_KEY: 'test-secrets-key-test-secrets-key-xx',
  RETENTION_VERSIONS: '3',
  RENDER_THREADS: '0',
};

export interface TestOptions {
  readonly env?: Record<string, string>;
  /** Connectors the test registers; the default registry's network connectors stay out of tests. */
  readonly connectors?: readonly Connector[];
  readonly fetch?: typeof fetch;
  /** Index targets the test registers, such as the fixture index. */
  readonly indexTargets?: readonly IndexTarget[];
  /** A meter the hub's metrics and the load's timings record on; none records nothing. */
  readonly meter?: Meter;
  /** The migrated database it runs on; one from the pool when absent. */
  readonly db?: Db;
}

/** A hub's context on a clean database from the process's pool, given back when the test that opened it ends. */
export async function testContext(opts: TestOptions = {}): Promise<AppContext> {
  return contextOn(opts.db ?? (await testPool.take()).db, opts);
}

async function contextOn(db: Db, opts: TestOptions): Promise<AppContext> {
  const ctx = await scratchContext({ ...opts, env: { ...TEST_ENV, ...(opts.env ?? {}) }, db, wrap: (lent) => eventReadsChecked(scoped(lent), () => testPool.planning()) });
  return { ...ctx, loose: true };
}

/** One request a fakeFetch saw; header names are lowercase. */
export interface FakeCall {
  readonly url: string;
  readonly method: string;
  readonly headers: Record<string, string>;
  readonly body: string | undefined;
}

/** A fetch that answers from a table of URL substrings to JSON bodies, and records every call. */
export function fakeFetch(routes: readonly { match: string; status?: number; json?: unknown }[]): { fetch: typeof fetch; calls: FakeCall[] } {
  const calls: FakeCall[] = [];
  const fetchImpl = Object.assign(
    async (input: string | URL | Request, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      calls.push({ url, method: init?.method ?? 'GET', headers: Object.fromEntries(new Headers(init?.headers).entries()), body: typeof init?.body === 'string' ? init.body : undefined });
      const route = routes.find((r) => url.includes(r.match));
      if (!route) return new Response(JSON.stringify({ error: `no route for ${url}` }), { status: 404, headers: { 'content-type': 'application/json' } });
      return new Response(JSON.stringify(route.json ?? {}), { status: route.status ?? 200, headers: { 'content-type': 'application/json' } });
    },
    { preconnect: () => undefined },
  );
  return { fetch: fetchImpl, calls };
}

export async function testUser(ctx: AppContext, subject: string, opts: { groups?: string[]; admin?: boolean; system?: SystemRole | null; reader?: boolean } = {}): Promise<{ identity: Identity; principal: Principal }> {
  const identity = await ensureUser(ctx.db, ctx.log, DEFAULT_ORG, { subject, email: `${subject}@example.com`, name: subject, groups: opts.groups, objectId: `oid-${subject}` });
  const role = opts.system !== undefined ? opts.system : opts.admin !== undefined ? (opts.admin ? 'platform' : null) : identity.user.system_role;
  if (role !== identity.user.system_role) await ctx.db.query('update users set system_role = $2 where id = $1', [identity.user.id, role]);
  if (opts.reader !== undefined) await ctx.db.query('update users set is_reader = $2 where id = $1', [identity.user.id, opts.reader]);
  const reader = opts.reader ?? identity.user.is_reader;
  return { identity, principal: { userId: identity.user.id, orgId: DEFAULT_ORG, subject, ...(role ? { system: role } : {}), ...(reader ? { reader: true as const } : {}), teamIds: identity.teamIds, surface: 'api', via: 'token' } };
}

export const SAMPLE_YAML = `title: Sample
nodes:
  - name: Shoppers
    type: users
  - name: Shop API
    type: api
    subtitle: node service
    description: Takes orders
  - name: Orders DB
    type: database
relations:
  - { from: shoppers, to: shop-api, label: buys, tags: [context] }
  - { from: shop-api, to: orders-db, label: writes, tags: [context] }
views:
  - id: context
    title: Context
    question: Who talks to whom?
    include: { tags: [context] }
`;

export interface TestApp {
  readonly ctx: AppContext;
  /** A bearer header for a connector's own client: an app-only token the test issuer signs. */
  connector(clientId: string, claims?: Record<string, unknown>): Promise<Record<string, string>>;
  /** A bearer header for a person, from a token the issuer gave an app (a module) to act for them. */
  actingFor(clientId: string, person: { oid: string; email: string }): Promise<Record<string, string>>;
  /** A bearer header for the shared connector pool's own app. */
  pool(clientId?: string): Promise<Record<string, string>>;
  readonly app: ReturnType<typeof createHubApp>;
  /** A bearer header for a fresh personal token of this user. */
  bearer(subject: string, opts?: { groups?: string[]; admin?: boolean; system?: SystemRole | null; reader?: boolean }): Promise<{ headers: Record<string, string>; principal: Principal; token: string }>;
  json(path: string, init?: RequestInit & { headers?: Record<string, string> }): Promise<{ status: number; body: Record<string, unknown> }>;
}

/** An app in proxy mode so requests without credentials are anonymous; tests authenticate with bearer tokens. */
export async function testApp(opts: TestOptions = {}): Promise<TestApp> {
  return appOn(await testContext({ ...opts, env: { AUTH_MODE: 'proxy', ...(opts.env ?? {}) } }));
}

async function appOn(base: AppContext): Promise<TestApp> {
  const issuer = await connectorIssuer();
  const ctx: AppContext = { ...base, connectorTokens: issuer.tokens, issuerTokens: issuer.people };
  const app = createHubApp(ctx);
  return {
    ctx,
    app,
    async connector(clientId, claims = {}) {
      return { authorization: `Bearer ${await issuer.sign(clientId, claims)}` };
    },
    async actingFor(clientId, person) {
      return { authorization: `Bearer ${await issuer.delegated(clientId, person)}` };
    },
    async pool(clientId = 'pool-app') {
      return { authorization: `Bearer ${await issuer.sign(clientId, { roles: [TEST_POOL_ROLE] })}` };
    },
    async bearer(subject, opts = {}) {
      const { principal } = await testUser(ctx, subject, opts);
      const { plaintext } = await createToken(ctx.db, { orgId: principal.orgId, userId: principal.userId, kind: 'personal', name: `test ${subject}` });
      return { headers: { authorization: `Bearer ${plaintext}` }, principal: { ...principal, via: 'token' }, token: plaintext };
    },
    async json(path, init = {}) {
      const headers = { 'content-type': 'application/json', ...(init.headers ?? {}) };
      const res = await app.request(path, { ...init, headers });
      const text = await res.text();
      let body: Record<string, unknown> = {};
      try {
        body = text ? (JSON.parse(text) as Record<string, unknown>) : {};
      } catch {
        body = { raw: text };
      }
      return { status: res.status, body: withReader(res, body) };
    },
  };
}

/** What a world keeps beside its rows: what its builder answered, and the files the hub stored. */
interface KeptWorld {
  readonly made: unknown;
  readonly files: readonly (readonly [string, Uint8Array])[];
}

let worlds = 0;

/** A hub a test starts from. `over` is the test's own wiring (a fetch, connectors, env), laid over the world's; the rows are the world's either way. */
export type World<T> = (over?: TestOptions) => Promise<TestApp & { readonly made: T }>;

/**
 * A seeded hub that many tests start from. `build` seeds it through the
 * hub's own doors once in a process; the pool keeps the rows and files it
 * wrote, and every test that asks gets a hub holding exactly those, with
 * what `build` answered as `made`. What it answers is plain data (tokens,
 * headers, ids): each test gets a copy of its own, on an app of its own.
 */
export function world<T>(build: (t: TestApp) => Promise<T>, opts: TestOptions = {}): World<T> {
  const name = `world ${++worlds}`;
  const on = (db: Db, over: TestOptions): Promise<TestApp> => contextOn(db, { ...opts, ...over, env: { AUTH_MODE: 'proxy', ...(opts.env ?? {}), ...(over.env ?? {}) } }).then(appOn);
  const start: World<T> = async (over = {}) => {
    const loan = await testPool.take(name);
    const kept = loan.kept as KeptWorld | undefined;
    if (!kept) {
      const t = await on(loan.db, {});
      const made = await build(t);
      const keys = await t.ctx.blob.list('');
      const files = await Promise.all(keys.map(async (key) => [key, (await t.ctx.blob.get(key))!] as const));
      await loan.keep({ made, files } satisfies KeptWorld);
      await loan.db.close();
      return start(over);
    }
    const t = await on(loan.db, over);
    await Promise.all(kept.files.map(([key, data]) => t.ctx.blob.put(key, data, 'application/octet-stream')));
    return { ...t, made: structuredClone(kept.made) as T };
  };
  return start;
}

/** The hub nothing was written to, for a test that makes the few rows it reads. Rows that many tests in a file need belong in a `world`. */
export async function bare(over: TestOptions = {}): Promise<TestApp> {
  return testApp(over);
}

/** A bundle response's body with its X-Vantage-Reader fields laid over it, the way the viewer reads it. */
export function withReader(res: Response, body: Record<string, unknown>): Record<string, unknown> {
  const reader = res.headers.get('x-vantage-reader');
  return reader ? { ...body, ...(JSON.parse(Buffer.from(reader, 'base64url').toString('utf8')) as Record<string, unknown>) } : body;
}

/** A document's head version, for a save that names the version it started from (VAN-3066). */
export async function headVersionOf(t: Pick<TestApp, 'ctx'>, workspace: string, document: string): Promise<string> {
  const rows = await t.ctx.db.query<{ id: string }>('select d.head_version_id as id from documents d join workspaces w on w.id = d.workspace_id where w.slug = $1 and d.slug = $2', [workspace, document]);
  if (!rows[0]?.id) throw new Error(`no saved document ${workspace}/${document}`);
  return rows[0].id;
}

/** Does what a worker does for the read models until nothing is left (VAN-3123): folds the feed into each, and builds every Desk that waits. */
export async function settleModels(ctx: AppContext): Promise<void> {
  for (let pass = 0; pass < 50; pass++) {
    let moved = 0;
    for (const m of MODELS) for (let n = 1; n; moved += n) n = await follow(ctx.db, m);
    moved += (await factsPass(ctx.db)).rows;
    moved += (await cellsPass(ctx.db)).spaces;
    moved += await countPass(ctx.db);
    await markMoved(ctx.db);
    moved += await buildDesks(ctx, undefined, 100);
    if (!moved) return;
  }
  throw new Error('the read models never settled');
}

/** Has a person make the check step in the space `slug` names (VAN-3152), for a test of what waits on that person at review. */
export async function personCheck(db: Db, slug: string): Promise<void> {
  await db.query(`update workspaces set settings = jsonb_set(coalesce(settings, '{}'::jsonb), '{steps}', '{"check": "person"}'::jsonb) where slug = $1`, [slug]);
}

/** Ends the live jobs `where` names as a worker would: each leaves the queue for its history, in `state`, finished `ago` in the past. */
export async function endJobs(db: Db, where: string, params: readonly unknown[] = [], opts: { state?: 'done' | 'failed'; ago?: string } = {}): Promise<number> {
  const rows = await db.query(
    `with gone as (delete from jobs where ${where} returning *)
     insert into job_history (id, org_id, kind, payload, state, attempts, max_attempts, locked_by, locked_at, run_at, log, last_error, created_at, updated_at, dedupe_key)
     select id, org_id, kind, payload, '${opts.state ?? 'done'}', attempts, max_attempts, null, locked_at, run_at, log, last_error, created_at, now() - interval '${opts.ago ?? '0 seconds'}', dedupe_key from gone returning id`,
    params,
  );
  return rows.length;
}

/** One widget's data on a page's dashboard, by its kind; a widget that could not read its thing fails the test. */
export function partOf<K extends WidgetKind>(board: { readonly widgets: readonly WidgetSlot[] }, kind: K): Exclude<WidgetData[K], Unread> {
  const slot = board.widgets.find((w) => w.kind === kind);
  if (!slot) throw new Error(`the dashboard holds no ${kind}: ${board.widgets.map((w) => w.kind).join(', ')}`);
  if ('failed' in slot) throw new Error(`${kind}'s read failed`);
  if (slot.data && isUnread(slot.data)) throw new Error(`${kind} could not read: ${slot.data.missing}`);
  return slot.data as Exclude<WidgetData[K], Unread>;
}

/** A page's model, as the app asks for it: the view narrowed to the kind the test expects. */
export async function pageModel<K extends ViewKind>(t: Pick<TestApp, 'app'>, path: string, headers: Record<string, string>, kind: K): Promise<PageModel & { view: ViewOf<K> }> {
  const r = await t.app.request(path, { headers: { ...headers, [PAGE_HEADER]: '1' } });
  const m = (await r.json()) as PageModel;
  if (m.view.kind !== kind) throw new Error(`${path} drew ${m.view.kind}, not ${kind}`);
  return m as PageModel & { view: ViewOf<K> };
}

/** An item's page as the app draws it. */
export async function itemPage(t: Pick<TestApp, 'app'>, path: string, headers: Record<string, string>): Promise<ItemModel> {
  return (await pageModel(t, path, headers, 'item')).view.item;
}

/** A space's Work tab as the app draws it. */
export async function workPage(t: Pick<TestApp, 'app'>, path: string, headers: Record<string, string>): Promise<WorkView> {
  return (await pageModel(t, path, headers, 'work')).view.work;
}

/** A space's settings as the app draws them. */
export async function spaceSettings(t: Pick<TestApp, 'app'>, slug: string, headers: Record<string, string>): Promise<ViewOf<'space-settings'>> {
  return (await pageModel(t, `/settings/spaces/${encodeURIComponent(slug)}`, headers, 'space-settings')).view;
}

/** The page and frame a browser's first load carries in the app shell. */
export function bootOf(html: string): { page: PageModel; frame: FrameModel } {
  const raw = /<script type="application\/json" id="vt-boot">([^<]*)<\/script>/.exec(html)?.[1];
  if (!raw) throw new Error('no app shell boot in the page');
  return JSON.parse(raw) as { page: PageModel; frame: FrameModel };
}

/** The reader's frame, as the app reads it: the rail, the Spaces panel, their preferences, and who they are. */
export async function frameOf(t: Pick<TestApp, 'app'>, headers: Record<string, string>): Promise<FrameModel> {
  const r = await t.app.request(FRAME_PATH, { headers });
  if (r.status !== 200) throw new Error(`the frame answered ${r.status}`);
  return (await r.json()) as FrameModel;
}
