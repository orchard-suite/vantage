/** Test fixtures: an app context over PGlite and an in-memory blob store. */
import { syncBroker } from './events/outbox.ts';
import { syncCatalogPush } from './catalog/push.ts';
import { syncIndexPush } from './indexing/feed.ts';
import { trace, type Meter } from '@opentelemetry/api';
import { PGlite, type PGliteOptions } from '@electric-sql/pglite';
import { connectPglite, outOfRoom } from './db/pglite.ts';
import { scoped } from './db/test-scope.ts';
import { eventReadsChecked } from './db/event-reads.ts';
import { migrate } from './db/migrate.ts';
import { memoryBlobStore } from './blob/blob.ts';
import { loadConfig, type Config } from './config.ts';
import { silentLogger } from './log.ts';
import { createHubMetrics, createLoadMetrics } from './metrics.ts';
import type { AppContext } from './context.ts';
import type { Db } from './db/db.ts';
import { ensureUser, type Identity } from './auth/identity.ts';
import { DEFAULT_ORG } from './auth/authenticate.ts';
import type { Principal } from './auth/principal.ts';
import { createHubApp } from './web/app.ts';
import { createToken } from './auth/tokens.ts';
import { createRegistry, type Connector } from '@vantage/connectors';
import { defaultTargets, IndexTargetRegistry, type IndexTarget } from '@vantage/publish';
import { createRenderPool } from './render/pool.ts';
import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT, type JWK } from 'jose';
import { connectorTokensFrom } from './auth/connector-token.ts';
import { issuerTokensFrom } from './auth/issuer-token.ts';
import { providerFromConfig } from './revise/provider.ts';
import { Load } from './load/load.ts';
import { measuredBlob, measuredDb, measuredFetch, measuredRender } from './load/measure.ts';
import { follow } from './models/model.ts';
import { MODELS } from './models/models.ts';
import { buildDesks, markMoved } from './models/desk.ts';
import type { ItemModel } from './web/item-model.ts';
import type { WorkView } from './web/work-page.ts';
import { FRAME_PATH, PAGE_HEADER } from './web/app-paths.ts';
import type { PageModel } from './web/app-page.ts';
import type { FrameModel } from './web/frame-model.ts';
import type { ViewKind, ViewOf } from './web/views.ts';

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

/** A signing key that stands in for the issuer: connector tokens the test hub accepts, and ones it must refuse. */
export async function connectorIssuer() {
  const { privateKey, publicKey } = await generateKeyPair('RS256');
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
}

interface Template {
  /** The migrated database's files, which every copy starts from. */
  readonly dump: Blob;
  /** Postgres compiled once, so a copy only loads the files. */
  readonly options: PGliteOptions;
}

let template: Promise<Template> | undefined;

/**
 * One migrated database per process, which each test context starts a copy
 * of. A copy costs a fraction of starting a database and running every
 * migration, and a test still gets a database of its own.
 */
function migratedTemplate(): Promise<Template> {
  template ??= (async () => {
    const file = (name: string) => Bun.file(new URL(name, import.meta.resolve('@electric-sql/pglite')));
    const [pglite, initdb, data] = await Promise.all([file('pglite.wasm').arrayBuffer(), file('initdb.wasm').arrayBuffer(), file('pglite.data').arrayBuffer()]);
    const options: PGliteOptions = { pgliteWasmModule: await WebAssembly.compile(pglite), initdbWasmModule: await WebAssembly.compile(initdb), fsBundle: new Blob([data]) };
    const pg = await PGlite.create(options);
    await migrate(connectPglite(pg), silentLogger);
    // Tests set the clock back and back-date events, so the log's months reach a year behind (VAN-3122).
    await pg.query("select item_event_months(now() - interval '1 year', now() + interval '3 months')");
    // Written out, a copy starts without replaying the migrations' log.
    await pg.exec('checkpoint');
    const dump = await pg.dumpDataDir('none');
    await pg.close();
    return { dump, options };
  })();
  return template;
}

/** A database of the test's own, started from the migrated template. */
async function migratedCopy(): Promise<PGlite> {
  const { dump, options } = await migratedTemplate();
  // A start with no room aborts the runtime, and every later test in the process fails; the error names what the process holds.
  return PGlite.create({ ...options, loadDataDir: dump }).catch((e: unknown) => Promise.reject(outOfRoom(e)));
}

export async function testContext(opts: TestOptions = {}): Promise<AppContext> {
  const config: Config = loadConfig({ ...TEST_ENV, ...(opts.env ?? {}) });
  const raw = scoped(connectPglite(await migratedCopy()));
  const load = new Load(raw, silentLogger, createLoadMetrics(opts.meter));
  const db = measuredDb(eventReadsChecked(raw), load);
  await syncBroker(db, config);
  await syncCatalogPush(db, config);
  await syncIndexPush(db, config);
  const fetchImpl: typeof fetch = measuredFetch(opts.fetch ?? noNetwork(), load);
  const render = measuredRender(createRenderPool({ threads: config.RENDER_THREADS, timeoutMs: config.RENDER_TIMEOUT_SECONDS * 1000, maxQueue: config.RENDER_QUEUE, log: silentLogger }), load);
  return { config, db, dbRead: db, blob: measuredBlob(memoryBlobStore(), load), log: silentLogger, tracer: trace.getTracer('test'), metrics: createHubMetrics(opts.meter), load, connectors: createRegistry(opts.connectors ?? []), targets: defaultTargets(), indexTargets: (opts.indexTargets ?? []).reduce((r, x) => r.register(x), new IndexTargetRegistry()), fetch: fetchImpl, render, ai: providerFromConfig(config, fetchImpl, silentLogger) };
}

/** A fetch that answers every request with a failure, so a test that reaches the network fails loudly. */
export function noNetwork(): typeof fetch {
  return Object.assign(async (_input: string | URL | Request, _init?: RequestInit) => new Response('no network in tests', { status: 599 }), { preconnect: () => undefined });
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

export async function testUser(ctx: AppContext, subject: string, opts: { groups?: string[]; admin?: boolean; reader?: boolean } = {}): Promise<{ identity: Identity; principal: Principal }> {
  const identity = await ensureUser(ctx.db, ctx.log, DEFAULT_ORG, { subject, email: `${subject}@example.com`, name: subject, groups: opts.groups, objectId: `oid-${subject}` });
  if (opts.admin !== undefined) await ctx.db.query('update users set is_admin = $2 where id = $1', [identity.user.id, opts.admin]);
  if (opts.reader !== undefined) await ctx.db.query('update users set is_reader = $2 where id = $1', [identity.user.id, opts.reader]);
  const admin = opts.admin ?? identity.user.is_admin;
  const reader = opts.reader ?? identity.user.is_reader;
  return { identity, principal: { userId: identity.user.id, orgId: DEFAULT_ORG, subject, admin, ...(reader ? { reader: true as const } : {}), teamIds: identity.teamIds, surface: 'api', via: 'token' } };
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
  bearer(subject: string, opts?: { groups?: string[]; admin?: boolean }): Promise<{ headers: Record<string, string>; principal: Principal; token: string }>;
  json(path: string, init?: RequestInit & { headers?: Record<string, string> }): Promise<{ status: number; body: Record<string, unknown> }>;
}

/** An app in proxy mode so requests without credentials are anonymous; tests authenticate with bearer tokens. */
export async function testApp(opts: TestOptions = {}): Promise<TestApp> {
  const base = await testContext({ ...opts, env: { AUTH_MODE: 'proxy', ...(opts.env ?? {}) } });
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
    for (const m of MODELS) moved += await follow(ctx.db, m);
    await markMoved(ctx.db);
    moved += await buildDesks(ctx, undefined, 100);
    if (!moved) return;
  }
  throw new Error('the read models never settled');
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
