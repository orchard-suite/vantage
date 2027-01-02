/** Assembles the hub: middleware, pages, auth, API, MCP, and health. */
import { oauthRoutes } from './oauth-routes.ts';
import { Hono } from 'hono';
import { compress } from 'hono/compress';
import type { AppContext } from '../context.ts';
import type { HubEnv } from './env.ts';
import { viewAsMiddleware } from '../auth/view-as.ts';
import { viewAsRoutes } from './view-as-routes.ts';
import { visitPass } from './visit-pass.ts';
import { authMiddleware, csrfGuard, errorHandler, graderGuard, HEALTH_ROUTE, readOnlyGuard, requestLog, securityHeaders } from './middleware.ts';
import { shutDoors } from '../guard/doors.ts';
import { createWatch } from '../guard/watch.ts';
import { peopleNames } from './people.ts';
import { pageRoutes } from './pages.ts';
import { isPageRequest, pageError } from './page-errors.ts';
import { authRoutes } from './auth-routes.ts';
import { apiRoutes } from '../api/index.ts';
import { mcpRoutes } from '../mcp/index.ts';
import { browserTelemetryRoutes } from './browser-telemetry.ts';
import { installRoutes } from './install.ts';
import { releaseFileRoutes } from './release-files.ts';
import { RELEASE_HEADER } from './app-paths.ts';
import { besideRoutes } from './beside-routes.ts';
import { officeRoutes } from './office-routes.ts';
import { frameRoutes } from './frame-model.ts';
import type { Live } from '../live.ts';
import { createLive } from '../live.ts';
import { liveRoutes } from './live-routes.ts';
import { PRESENCE_CHANNEL_PREFIX } from '../presence.ts';
import { KIND_CHANNEL_PREFIX, PERSON_CHANNEL_PREFIX } from '../tracking/store.ts';
import type { OidcProvider } from '../auth/oidc.ts';
import { HUB_VERSION } from '../version.ts';
import { hostedChats, type SproutChats } from '../sprout/chats.ts';
import { tenderRoutes } from '../tender/door.ts';
import { sproutReadRoutes } from '../sprout/chat-reads.ts';
import { sproutSayRoutes } from '../sprout/say-routes.ts';
import { siteRoutes } from '../sites/routes.ts';
import { sproutRoutes } from '../sprout/routes.ts';
import { reviewRoutes } from '../review/routes.ts';
import { solvedRoutes } from './solved-routes.ts';
import { unfollowRoutes } from './unfollow-routes.ts';
import { planRefreshRoutes } from './plan-refresh-routes.ts';
import { goRoutes } from '../go/routes.ts';
import { recordRoutes } from '../sprout/record-routes.ts';
import type { ListModels } from '../sprout/models.ts';
import { CONVERSATION_CHANNEL_PREFIX, SPROUT_PERSON_PREFIX } from '../sprout/store.ts';

/** Shared with the process: set when the pod is stopping, so /readyz takes it out of the load balancer first. */
export interface Lifecycle {
  draining: boolean;
}

export interface HubAppOptions {
  readonly live?: Live;
  /** The presence channels; one is made when not given. */
  readonly presence?: Live;
  readonly oidc?: OidcProvider | undefined;
  readonly lifecycle?: Lifecycle;
  /** Where Sprout's conversations go, and their streams; made here when not given. */
  readonly sprout?: SproutParts;
}

/** Where Sprout's conversations go, their streams, and their people's list streams: the process drains the streams. */
export interface SproutParts {
  readonly chats: SproutChats;
  readonly conversations: Live;
  readonly lists: Live;
  /** Reads the models a person may pick; Claude Code's own list when not given. */
  readonly models?: ListModels;
}

export function sproutParts(ctx: AppContext): SproutParts {
  return { chats: hostedChats(ctx), conversations: createLive(ctx.db, ctx.log, CONVERSATION_CHANNEL_PREFIX), lists: createLive(ctx.db, ctx.log, SPROUT_PERSON_PREFIX) };
}

export function createHubApp(ctx: AppContext, opts: HubAppOptions = {}): Hono<HubEnv> {
  const app = new Hono<HubEnv>();
  const live = opts.live ?? createLive(ctx.db, ctx.log);
  const presence = opts.presence ?? createLive(ctx.db, ctx.log, PRESENCE_CHANNEL_PREFIX);
  const kinds = createLive(ctx.db, ctx.log, KIND_CHANNEL_PREFIX);
  const people = createLive(ctx.db, ctx.log, PERSON_CHANNEL_PREFIX);
  app.onError(errorHandler(ctx));
  // A stopping pod tells each client to close its connection after this answer, so the next
  // request opens one to a pod that stays, not to a socket that vanishes with this pod.
  // Every answer names the release that gave it, so an open page learns of a newer one.
  app.use('*', async (c, next) => {
    await next();
    c.header(RELEASE_HEADER, HUB_VERSION);
    if (opts.lifecycle?.draining) c.header('connection', 'close');
  });
  app.use('*', requestLog(ctx, createWatch(ctx)));
  app.use('*', securityHeaders(ctx.config.PUBLIC_URL));
  // A bundle carries every view as SVG and a layout kit as JSON: gzip cuts it
  // about eightfold. Event streams are left alone by the content type filter.
  app.use('*', compress());

  app.get(HEALTH_ROUTE, (c) => c.json({ ok: true, version: HUB_VERSION }));
  // Readiness takes a pod out of service only when that pod is stopping. The database and the
  // file store are shared: when they are down every pod is, and taking them all out turns a
  // wait the requests ride out into refusals. Their state is reported and logged, each check
  // with a deadline, and the file store asked at most every BLOB_CHECK_MS.
  let blobCheck: { at: number; result: string } = { at: 0, result: 'ok' };
  app.get('/readyz', async (c) => {
    const checks: Record<string, string> = {};
    checks['db'] = await within(ctx.db.query('select 1 as ok'), CHECK_DEADLINE_MS);
    if (Date.now() - blobCheck.at > BLOB_CHECK_MS) blobCheck = { at: Date.now(), result: await within(ctx.blob.ping(), CHECK_DEADLINE_MS) };
    checks['blob'] = blobCheck.result;
    if (opts.lifecycle?.draining) checks['draining'] = 'this pod is stopping';
    const healthy = Object.values(checks).every((v) => v === 'ok');
    if (!healthy) ctx.log.warn('readyz.degraded', { ...checks });
    // Anyone may ask, so the answer names the part that is down and the log alone says why.
    const shown = Object.fromEntries(Object.entries(checks).map(([k, v]) => [k, v === 'ok' || k === 'draining' ? v : 'down']));
    const ready = !opts.lifecycle?.draining;
    return c.json({ ok: healthy, ready, checks: shown, live: live.size() }, ready ? 200 : 503);
  });

  app.route('/', installRoutes());
  app.route('/', releaseFileRoutes(ctx));
  app.route('/', tenderRoutes(ctx));

  app.use('*', authMiddleware(ctx));
  // A call with no sign-in goes no further, unless its door is one the list leaves open.
  app.use('*', shutDoors());
  app.use('*', viewAsMiddleware(ctx));
  app.use('*', csrfGuard(ctx.config.PUBLIC_URL));
  app.use('*', readOnlyGuard());
  app.use('*', graderGuard());
  app.use('*', peopleNames(ctx));
  app.use('*', visitPass(ctx));
  app.route('/', authRoutes(ctx, opts.oidc));
  app.route('/', officeRoutes(ctx));
  app.route('/', besideRoutes(ctx));
  app.route('/', unfollowRoutes(ctx));
  app.route('/', solvedRoutes(ctx));
  app.route('/', viewAsRoutes(ctx));
  const api = apiRoutes(ctx);
  app.route('/api/v1', api.app);
  app.route('/', oauthRoutes(ctx));
  app.route('/', mcpRoutes(ctx));
  app.route('/', browserTelemetryRoutes(ctx));
  app.route('/', liveRoutes(ctx, live, presence, kinds, people));
  const sprout = opts.sprout ?? sproutParts(ctx);
  app.route('/', siteRoutes(ctx));
  app.route('/', recordRoutes(ctx));
  app.route('/', sproutSayRoutes(ctx));
  app.route('/', sproutReadRoutes(ctx));
  app.route('/', sproutRoutes(ctx, sprout.chats, sprout.conversations, sprout.lists, sprout.models));
  app.route('/', planRefreshRoutes(ctx, sprout.chats));
  app.route('/', reviewRoutes(ctx));
  app.route('/', goRoutes(ctx));
  app.route('/', frameRoutes(ctx));
  app.route('/', pageRoutes(ctx, api.routes));
  app.notFound((c) => (isPageRequest(c) ? pageError(c, ctx.config, 404) : c.json({ error: 'not found', path: c.req.path }, 404)));
  return app;
}

const CHECK_DEADLINE_MS = 2_000;
const BLOB_CHECK_MS = 30_000;

/** 'ok' when the promise settles in time, else why not. */
async function within(p: Promise<unknown>, ms: number): Promise<string> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<string>((resolve) => (timer = setTimeout(() => resolve(`no answer in ${ms} ms`), ms)));
  try {
    return await Promise.race([p.then(() => 'ok'), late]);
  } catch (err) {
    return (err as Error).message;
  } finally {
    clearTimeout(timer);
  }
}
