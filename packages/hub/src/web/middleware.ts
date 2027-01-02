/**
 * Request middleware: a request id and span, structured start and end
 * lines, security headers, authentication, CSRF for cookie sessions, the
 * read-only door for a viewer token that spans workspaces (VAN-2014), and
 * the error handler that turns HttpError into JSON for clients and a page
 * for a browser.
 */
import type { Context, MiddlewareHandler } from 'hono';
import { routePath } from 'hono/route';
import { context, propagation, SpanKind, SpanStatusCode } from '@opentelemetry/api';
import type { AppContext } from '../context.ts';
import { authenticate } from '../auth/authenticate.ts';
import { callerAddress } from '../guard/address.ts';
import type { Watch } from '../guard/watch.ts';
import { followDoorPhoto } from '../auth/photos.ts';
import { randomId } from '../crypto.ts';
import { HttpError } from '../http.ts';
import { foldedPath } from '../identity/folded.ts';
import type { HubEnv } from './env.ts';
import { calledBy, callerFields, type Surface } from '../audit.ts';
import { PictureTooLargeError } from '@vantage/render';
import { readsOnly } from '../auth/principal.ts';
import { PoolBusyError } from '../render/pool.ts';
import { GIVEN_UP_WORDS, givenUp, TRY_AGAIN_S } from '../db/lanes.ts';
import { isPageRequest, pageError } from './page-errors.ts';
import { callerOf, currentWork, within } from '../load/work.ts';
import { asCall } from '../areas/mark.ts';
import { PAGE_HEADER, SEEN_HEADER } from './app-paths.ts';
import { feedBound } from '../tracking/feed.ts';
import { cookieHeader, readCookie } from '../auth/session.ts';
import { savedFacts } from '../tracking/item-facts.ts';

/** The cookie that carries the newest feed position a browser wrote. */
export const WROTE_COOKIE = 'vantage_wrote';
/** Long past any lag a model is let run, so the cookie never outlives its use by much. */
const WROTE_SECONDS = 3600;

/** Answers that the process is up; it reads nothing and asks no one to sign in. */
export const HEALTH_ROUTE = '/healthz';

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

/** A request id a caller may name: short, and nothing a log line could be broken with. */
const REQUEST_ID = /^[\w.:-]{1,100}$/;

/** A path as a log and a trace keep it: a guest link's token, an upload's signed address, and a mail's stop link do something, so they are left out. */
export const quietPath = (path: string): string => path.replace(/((?:^|\/)g\/|\/uploads\/|\/unfollow\/|\/solved\/(?:yes|no|rate)\/)[^/?]+/g, '$1[redacted]');

const surfaceOf = (path: string): Surface => (path.startsWith('/mcp') ? 'mcp' : path.startsWith('/api/v1') ? 'api' : 'browser');

/** Counts how a request's sign-in went and why it was refused, once its answer is known: a key a door takes for itself is no refused sign-in. */
async function watched(c: Context<HubEnv>, watch: Watch): Promise<void> {
  const { status } = c.res;
  const p = c.get('principal');
  const address = c.get('address');
  const surface = surfaceOf(c.req.path);
  const refused = c.get('refusedSignIn');
  // A person's browser is sent to sign in again, which turns that session away too.
  const turnedAway = status === 401 || status === 403 || status === 404 || status === 302;
  if (p) await watch.signIn(surface, address, { outcome: 'ok' });
  else if (refused && turnedAway) await watch.signIn(surface, address, refused);
  // A run's or a listener's own key, which its door did not take.
  else if (status === 401 && c.req.header('authorization')) await watch.signIn(surface, address, { outcome: 'refused', reason: 'the door did not take its key' });
  const said = c.get('refusal');
  const reason = said?.reason ?? (status === 401 ? 'unsigned' : status === 403 ? 'forbidden' : status === 429 ? 'limited' : undefined);
  if (reason) await watch.refused(reason, address, said?.tried);
  if (p && (status === 403 || (status === 404 && !c.get('absent')))) await watch.probed({ userId: p.viewAs?.by ?? p.userId, orgId: p.orgId, agent: p.agent?.id, connector: p.connector }, address, `${c.req.method} ${c.req.path}`);
}

export function requestLog(ctx: AppContext, watch: Watch): MiddlewareHandler<HubEnv> {
  return async (c, next) => {
    const said = c.req.header('x-request-id');
    const requestId = said && REQUEST_ID.test(said) ? said : randomId(8);
    c.set('requestId', requestId);
    c.set('watch', watch);
    const address = callerAddress(c.req.raw, ctx.config.TRUSTED_HOPS, c.env?.peer, ctx.config.TRUSTED_ADDRESS_HEADER);
    c.set('address', address);
    const path = quietPath(c.req.path);
    c.set('nonce', randomId(12));
    // The monotonic clock, to the fraction of a millisecond: a request that ends in the millisecond it began still took time.
    const started = performance.now();
    const log = ctx.log.child({ requestId });
    // A caller's traceparent (a browser span, another service) is continued, so one trace spans both.
    const parent = propagation.extract(context.active(), Object.fromEntries(c.req.raw.headers));
    // The request is one piece of work in the load ledger (VAN-3107); its parts add to it as it runs.
    const work = ctx.load.request({ method: c.req.method, path });
    // What the browser last wrote, so a read model this request reads waits for it (VAN-3123).
    const told = Number(readCookie(c.req.header('cookie'), WROTE_COOKIE)) || 0;
    if (told > 0) work.wrote = told;
    await within(work, () => ctx.tracer.startActiveSpan(`${c.req.method} ${path}`, { kind: SpanKind.SERVER, attributes: { 'http.request.method': c.req.method, 'url.path': path, 'client.address': address, 'request.id': requestId } }, parent, async (span) => {
      try {
        log.debug('request.start', { method: c.req.method, path });
        await next();
        await watched(c, watch).catch((err: unknown) => log.warn('watch.failed', { error: err as Error }));
        // A save's kept facts are worked out before it answers, so the next read sees them (VAN-3123 point 1); the pass is the authority, so a miss here is only late.
        if (work.items?.size) await savedFacts(ctx.db, work.items).catch((err: unknown) => log.warn('facts.save.failed', { error: err as Error }));
        // After next() the route index points at the handler that answered.
        const route = routePath(c);
        span.updateName(`${c.req.method} ${route}`);
        span.setAttributes({ 'http.route': route, 'http.response.status_code': c.res.status });
        span.setStatus({ code: c.res.status >= 500 ? SpanStatusCode.ERROR : SpanStatusCode.OK });
        const ms = performance.now() - started;
        ctx.load.endRequest(work, { method: c.req.method, route, path, status: c.res.status, ms, bytes: Number(c.res.headers.get('content-length') ?? 0) || 0 });
        c.res = ctx.load.sent(c.res, work, c.req.method, route);
        c.res.headers.set('x-request-id', requestId);
        if (ctx.config.LOAD_TRACE) c.res.headers.set('x-vantage-trace', encodeURIComponent(JSON.stringify(ctx.load.trace(work, ms))));
        const p = c.get('principal');
        // The hub's own part of the wait, so a caller tells it from the wire (VAN-0012); a signed-out caller learns no timing but the health check's, which reads nothing.
        if (p || route === HEALTH_ROUTE) c.res.headers.set('server-timing', `hub;dur=${ms.toFixed(1)}`);
        // A browser that wrote carries the position on to its next page.
        if (work.wrote && work.wrote > told && p && (p.via === 'session' || p.via === 'proxy')) c.res.headers.append('set-cookie', cookieHeader(WROTE_COOKIE, String(work.wrote), { maxAge: WROTE_SECONDS, secure: ctx.config.PUBLIC_URL.startsWith('https://') }));
        // While an admin views as someone (VAN-2019), every line and span names the admin beside the person.
        if (p?.viewAs) span.setAttribute('vantage.view_as.by', p.viewAs.by);
        const fields = { method: c.req.method, route, path, address, status: c.res.status, ms: Math.round(ms), user: p?.userId ?? null, ...callerFields(p), ...(p?.viewAs ? { viewAsBy: p.viewAs.by } : {}) };
        if (c.res.status >= 500) log.error('request.end', fields);
        // A viewer posts presence beats every few seconds, up to five a second while presenting; their outcome is logged as presence.*.
        else if (c.res.status < 400 && route.endsWith('/api/presence')) log.debug('request.end', fields);
        else log.info('request.end', fields);
      } finally {
        span.end();
      }
    }));
  };
}

export function securityHeaders(publicUrl: string): MiddlewareHandler<HubEnv> {
  const secure = publicUrl.startsWith('https://');
  return async (c, next) => {
    await next();
    // A browser that came over https once never asks for this host in the clear again.
    if (secure) c.res.headers.set('strict-transport-security', 'max-age=31536000');
    c.res.headers.set('x-content-type-options', 'nosniff');
    c.res.headers.set('referrer-policy', 'strict-origin-when-cross-origin');
    // A page names the viewer script by the hub's version, so a browser must ask for the page again to get a new release.
    if (c.res.headers.get('content-type')?.startsWith('text/html') && !c.res.headers.has('cache-control')) c.res.headers.set('cache-control', 'no-cache');
    if (!c.res.headers.has('content-security-policy')) {
      c.res.headers.set('content-security-policy', csp(c.get('nonce')));
    }
  };
}

/**
 * The policy the viewer runs under: self plus a nonce for the inline boot
 * script; fonts and images may be data URIs. A page frames nowhere, and an
 * embed frames in the hub and the origins it is given. A page shows frames
 * of the hub alone, and of the origins in `frames`, and pictures of the
 * origins in `images` too.
 */
export function csp(nonce: string, opts: { embedIn?: readonly string[]; frames?: readonly string[]; images?: readonly string[] } = {}): string {
  return [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}'`,
    "style-src 'self' 'unsafe-inline'",
    `img-src ${["'self' data: blob:", ...(opts.images ?? [])].join(' ')}`,
    "font-src 'self' data:",
    // A voice walkthrough plays from the hub, or from the browser's own take before it is saved.
    "media-src 'self' blob:",
    "connect-src 'self'",
    `frame-src ${["'self'", ...(opts.frames ?? [])].join(' ')}`,
    "object-src 'none'",
    "base-uri 'none'",
    `frame-ancestors ${opts.embedIn ? ["'self'", ...opts.embedIn].join(' ') : "'none'"}`,
  ].join('; ');
}

/**
 * The place in the item feed a page is about to be read at: every change up
 * to it is on the page, so a write pressed there is checked against only
 * what came after (tracking/seen.ts). A page that reads a replica has seen
 * no more than the replica holds.
 */
async function pageSeen(ctx: AppContext): Promise<number> {
  if (!ctx.config.DATABASE_READ_URL) return feedBound(ctx.db);
  const [bound, held] = await Promise.all([feedBound(ctx.db), ctx.dbRead.query<{ n: string | null }>('select max(position)::text as n from item_events')]);
  return Math.min(bound, Number(held[0]?.n ?? 0));
}

/** The place a write says its page was read at, or none. */
function toldSeen(c: Context<HubEnv>): number | undefined {
  const told = Number(c.req.header(SEEN_HEADER) || NaN);
  return Number.isSafeInteger(told) && told >= 0 ? told : undefined;
}

export function authMiddleware(ctx: AppContext): MiddlewareHandler<HubEnv> {
  return async (c, next) => {
    const surface = surfaceOf(c.req.path);
    const log = ctx.log.child({ requestId: c.get('requestId') });
    // A page's place in the feed is read in the sign-in's own trip, and before the page reads anything.
    const page = c.req.method === 'GET' && (c.req.header(PAGE_HEADER) === '1' || isPageRequest(c));
    let reading: Promise<number> | undefined;
    const read = (): Promise<number> => (reading ??= pageSeen(ctx));
    const { principal: signedIn, csrf, doorPhoto, refused } = await authenticate(ctx.db, ctx.config, log, c.req.raw, surface, ctx.issuerTokens, ctx.connectorTokens, page ? () => void read().catch(() => undefined) : undefined);
    const seen = !page ? toldSeen(c) : signedIn && (await read());
    const principal = signedIn && !page && seen !== undefined ? { ...signedIn, seen } : signedIn;
    if (principal) c.set('principal', principal);
    if (page && principal && seen !== undefined) c.set('seen', seen);
    if (refused) c.set('refusedSignIn', refused);
    if (principal && doorPhoto !== undefined && ctx.config.PROXY_PHOTO_URL) void followDoorPhoto(ctx.db, ctx.blob, log, ctx.config.PROXY_PHOTO_URL, { orgId: principal.orgId, userId: principal.userId }, doorPhoto);
    if (csrf) c.set('csrf', csrf);
    // Who asked is known now: the ledger counts the request under them, and a token past its budget on calls is refused here (VAN-3107).
    const work = currentWork();
    if (work) ctx.load.ask(work, callerOf(principal), principal?.orgId, { method: c.req.method, path: c.req.path });
    // Every audit row this request writes names the caller's agent and run (VAN-2009).
    await calledBy(principal, () => asCall(`${c.req.method} ${c.req.path}`, next));
    if (c.get('seen') !== undefined && c.req.header(PAGE_HEADER) === '1') c.res.headers.set(SEEN_HEADER, String(c.get('seen')));
  };
}

/** Browser-authenticated writes (session cookie, or proxy headers a browser carries) must come from our own origin or carry the session's CSRF token. Tokens and the local developer are exempt. */
export function csrfGuard(publicUrl: string): MiddlewareHandler<HubEnv> {
  const origin = new URL(publicUrl).origin;
  return async (c, next) => {
    const p = c.get('principal');
    if (p && (p.via === 'session' || p.via === 'proxy') && !SAFE_METHODS.has(c.req.method)) {
      const reqOrigin = c.req.header('origin') ?? (c.req.header('referer') ? new URL(c.req.header('referer')!).origin : undefined);
      const header = c.req.header('x-csrf-token');
      const ok = reqOrigin === origin || (header !== undefined && header === c.get('csrf'));
      if (!ok) c.set('refusal', { reason: 'cross_site' });
      if (!ok) throw new HttpError(403, 'cross-site request rejected', { expectedOrigin: origin });
    }
    await next();
  };
}

/** A viewer token that spans workspaces (VAN-2014) reads and never writes: every method but GET, HEAD, and OPTIONS is refused, on the API, MCP, and pages alike. */
export function readOnlyGuard(): MiddlewareHandler<HubEnv> {
  return async (c, next) => {
    const p = c.get('principal');
    if (p && readsOnly(p) && !SAFE_METHODS.has(c.req.method)) throw new HttpError(403, 'a viewer token for many spaces only reads');
    await next();
  };
}

/** A judge's agent (VAN-3216) reads the API and sends one grade: every other call, and every call to /mcp, is refused, so a reviewer never changes what it grades. */
export function graderGuard(): MiddlewareHandler<HubEnv> {
  return async (c, next) => {
    const p = c.get('principal');
    const reads = SAFE_METHODS.has(c.req.method) && c.req.method !== 'OPTIONS' && c.req.path.startsWith('/api/v1/');
    if (p?.grader && !reads && !(c.req.method === 'POST' && c.req.path === '/api/v1/jobs/grades')) throw new HttpError(403, 'a reviewer reads, and writes only its grade (POST /api/v1/jobs/grades)');
    await next();
  };
}

/** A query parameter that holds the words of a search, which leave the hub in no log or telemetry (VAN-3127). */
const WORDS_PARAM = /^q(uery)?$/i;

/** A query parameter whose value may open something: a token, a seal, a sign-in code, a key. */
const SECRET_PARAM = /token|secret|password|passcode|^seal$|^code$|^key$|^sig(nature)?$/i;

/**
 * The query of a refused request, so its log line says what was asked for
 * (an address, a filter); a value that may open something, and a search's
 * words, are logged as `[redacted]`. Undefined when there is no query.
 */
export function refusedQuery(url: string): Record<string, string> | undefined {
  const params = new URL(url).searchParams;
  const out: Record<string, string> = {};
  for (const [k, v] of params) out[k] = SECRET_PARAM.test(k) || WORDS_PARAM.test(k) ? '[redacted]' : quietPath(v.slice(0, 600));
  return Object.keys(out).length ? out : undefined;
}

export function errorHandler(ctx: AppContext) {
  return async (err: Error, c: Context<HubEnv>): Promise<Response> => {
    if (err instanceof HttpError) {
      ctx.log.info('request.error', { requestId: c.get('requestId'), status: err.status, message: err.message, page: isPageRequest(c), path: quietPath(c.req.path), address: c.get('address'), query: refusedQuery(c.req.url) });
      // An address in an archived mirror opens the same thing in its team's space (VAN-3209).
      const moved = err.details?.['moved'];
      const p = c.get('principal');
      const to = typeof moved === 'string' && p && (c.req.method === 'GET' || c.req.method === 'HEAD') ? await foldedPath(ctx.db, p, new URL(c.req.url), String(err.details?.['from'])) : undefined;
      if (to) return c.redirect(to, isPageRequest(c) ? 302 : 307);
      if (isPageRequest(c)) return pageError(c, ctx.config, err.status, err.details?.['exists'] === true ? err.message : undefined);
      // A refusal that time alone lifts, such as a budget until the hour turns, says when to ask again.
      const retry = err.details?.['retryAfter'];
      return c.json({ error: err.message, ...(err.details ? { details: err.details } : {}) }, err.status as 400, typeof retry === 'number' ? { 'retry-after': String(retry) } : {});
    }
    const gaveUp = givenUp(err);
    if (gaveUp) {
      ctx.log.warn('request.db_gave_up', { requestId: c.get('requestId'), path: quietPath(c.req.path), why: gaveUp });
      if (isPageRequest(c)) return pageError(c, ctx.config, 503, gaveUp === 'stopped' ? 'this took too long, so Vantage stopped it. Try again in a few seconds' : undefined);
      return c.json({ error: GIVEN_UP_WORDS[gaveUp] }, 503, { 'retry-after': String(TRY_AGAIN_S) });
    }
    if (err instanceof PoolBusyError) {
      ctx.log.warn('request.busy', { requestId: c.get('requestId'), path: quietPath(c.req.path), queued: err.queued });
      if (isPageRequest(c)) return pageError(c, ctx.config, 503);
      return c.json({ error: 'the hub is busy drawing; try again shortly' }, 503, { 'retry-after': '5' });
    }
    if (err.name === PictureTooLargeError.NAME) {
      ctx.log.info('request.error', { requestId: c.get('requestId'), status: 422, message: err.message, page: isPageRequest(c) });
      if (isPageRequest(c)) return pageError(c, ctx.config, 422);
      return c.json({ error: err.message }, 422);
    }
    ctx.log.error('request.failed', { requestId: c.get('requestId'), path: quietPath(c.req.path), error: err });
    if (isPageRequest(c)) return pageError(c, ctx.config, 500);
    return c.json({ error: 'internal error', requestId: c.get('requestId') }, 500);
  };
}
