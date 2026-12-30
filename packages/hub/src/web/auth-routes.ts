/** Sign-in, sign-out, and the device code flow for agents. */
import { Hono, type Context } from 'hono';
import { AuthorizationResponseError, ResponseBodyError } from 'openid-client';
import type { AppContext } from '../context.ts';
import type { HubEnv } from './env.ts';
import type { OidcProvider } from '../auth/oidc.ts';
import { safeReturn } from '../auth/oidc.ts';
import { ensureUser } from '../auth/identity.ts';
import { savePhoto } from '../auth/photos.ts';
import { DEFAULT_ORG, refusedSignIn } from '../auth/authenticate.ts';
import { cookieHeader, endSession, FLOW_COOKIE, sealSession, readCookie, SESSION_COOKIE } from '../auth/session.ts';
import { clearViewAs } from '../auth/view-as.ts';
import { clearOpened } from '../areas/open.ts';
import { approveDevice, pollDevice, startDevice, waitingDevice } from '../auth/device.ts';
import { audit } from '../audit.ts';
import { badRequest, HttpError, unauthorized } from '../http.ts';
import { deviceApproveHtml, messageHtml, signInHtml } from './html.ts';
import { createRateLimiter } from '../ratelimit.ts';
import { addressKey } from '../guard/address.ts';
import { guess, waitWords } from '../guard/guesses.ts';

/** What the issuer said when it refused a step of the sign-in: its error, HTTP status, and description (Entra's carries the AADSTS code). */
function issuerSaid(err: unknown): Record<string, unknown> {
  if (!(err instanceof ResponseBodyError) && !(err instanceof AuthorizationResponseError)) return {};
  const description = err instanceof ResponseBodyError ? err.cause['error_description'] : err.cause.get('error_description');
  return { issuerError: err.error, ...(err instanceof ResponseBodyError ? { issuerStatus: err.status } : {}), ...(typeof description === 'string' ? { issuerDescription: description.slice(0, 500) } : {}) };
}

/**
 * Signing in and signing out are a person's own move to that address. A
 * browser says what each request is for, and a page that loads an address as
 * a picture, a video, a sound, or from a script is no person choosing to go
 * there: a picture's address could otherwise sign its reader out. A client
 * that is no browser says nothing, and is answered.
 */
function refuseUnlessNavigation(dest: string | undefined): void {
  if (dest !== undefined && dest !== 'document') throw new HttpError(403, 'this address answers only a person who opens it');
}

export function authRoutes(ctx: AppContext, oidc: OidcProvider | undefined): Hono<HubEnv> {
  const app = new Hono<HubEnv>();
  const secure = ctx.config.PUBLIC_URL.startsWith('https://');
  const deviceLimiter = createRateLimiter(30, 60_000);

  // The sign-in page: one way in, the organization's identity provider, and where the reader was going.
  app.get('/signin', (c) => {
    if (!oidc) return c.html(messageHtml('Sign in', `Sign-in runs in ${ctx.config.AUTH_MODE} mode; there is no login page.`, c.get('nonce')));
    const returnTo = safeReturn(c.req.query('return'));
    if (c.get('principal')) return c.redirect(returnTo);
    return c.html(signInHtml(c.get('nonce'), returnTo));
  });

  app.get('/auth/login', async (c) => {
    refuseUnlessNavigation(c.req.header('sec-fetch-dest'));
    if (!oidc) return c.html(messageHtml('Sign in', `Sign-in runs in ${ctx.config.AUTH_MODE} mode; there is no login page.`, c.get('nonce')));
    const { url, flowCookie } = await oidc.begin(c.req.query('return') ?? '/');
    return new Response(null, { status: 302, headers: { location: url, 'set-cookie': cookieHeader(FLOW_COOKIE, flowCookie, { maxAge: 600, secure }) } });
  });

  app.get('/auth/callback', async (c) => {
    if (!oidc) throw badRequest('oidc is not configured');
    const log = ctx.log.child({ requestId: c.get('requestId') });
    let completed: Awaited<ReturnType<OidcProvider['complete']>>;
    try {
      completed = await oidc.complete(new URL(c.req.url).search, readCookie(c.req.header('cookie'), FLOW_COOKIE));
    } catch (err) {
      log.warn('auth.callback.failed', { error: err as Error, ...issuerSaid(err) });
      return c.html(signInHtml(c.get('nonce'), '/', 'Sign-in did not finish. Try again; if it keeps failing, your identity provider may have refused this hub.'), 400);
    }
    if (refusedSignIn(ctx.config, completed.signIn.groups)) {
      log.warn('auth.signin.refused', { reason: 'not in SIGN_IN_GROUPS', groups: completed.signIn.groups?.length ?? 0 });
      return c.html(messageHtml('Not for this account', 'This hub is open to members of the organization only. If you should have access, ask an admin to add you to the right group.', c.get('nonce')), 403);
    }
    const { user } = await ensureUser(ctx.db, log, DEFAULT_ORG, completed.signIn);
    if (user.disabled_at) return c.html(messageHtml('Account disabled', 'This account is disabled on this hub. An admin can turn it back on.', c.get('nonce')), 403);
    if (completed.photo !== undefined) await savePhoto(ctx.db, ctx.blob, log, { orgId: user.org_id, userId: user.id }, completed.photo).catch((err: unknown) => log.warn('photo.save.failed', { error: err as Error }));
    await audit(ctx.db, log, { orgId: user.org_id, who: user.id, what: 'auth.signin', surface: 'browser', target: `user:${user.id}`, details: { mode: 'oidc' } });
    const headers = new Headers({ location: safeReturn(completed.returnTo) });
    headers.append('set-cookie', cookieHeader(SESSION_COOKIE, await sealSession(ctx.config.SESSION_SECRET, user.id), { maxAge: 7 * 86_400, secure }));
    headers.append('set-cookie', cookieHeader(FLOW_COOKIE, '', { maxAge: 0, secure }));
    return new Response(null, { status: 302, headers });
  });

  app.get('/auth/logout', async (c) => {
    refuseUnlessNavigation(c.req.header('sec-fetch-dest'));
    const p = c.get('principal');
    if (p) await audit(ctx.db, ctx.log, { orgId: p.orgId, who: p.userId, what: 'auth.signout', surface: 'browser', target: `user:${p.userId}` });
    // The session ends for whoever holds a copy of it, not only in this browser.
    const csrf = c.get('csrf');
    if (csrf) await endSession(ctx.db, csrf);
    const headers = new Headers({ location: '/' });
    headers.append('set-cookie', cookieHeader(SESSION_COOKIE, '', { maxAge: 0, secure }));
    // Signing out ends a view as someone else too (VAN-2019).
    headers.append('set-cookie', clearViewAs(secure));
    // And closes every area a Platform admin opened (VAN-2039).
    headers.append('set-cookie', clearOpened(secure));
    return new Response(null, { status: 302, headers });
  });

  app.post('/auth/device', async (c) => {
    if (!deviceLimiter.allow(addressKey(c.get('address')))) throw new HttpError(429, 'too many device requests');
    const raw = (await c.req.json().catch(() => ({}))) as Record<string, unknown>;
    const text = (k: string): string | undefined => (typeof raw[k] === 'string' && (raw[k] as string).trim() ? (raw[k] as string).trim() : undefined);
    const name = text('name') ?? 'device';
    const start = await startDevice(ctx.db, DEFAULT_ORG, { name, client: text('client'), host: text('host') });
    ctx.log.info('device.start', { name, client: text('client') ?? null });
    return c.json({ device_code: start.deviceCode, user_code: start.userCode, verification_uri: `${ctx.config.PUBLIC_URL}/auth/device/approve`, verification_uri_complete: `${ctx.config.PUBLIC_URL}/auth/device/approve?code=${start.userCode}`, expires_in: start.expiresIn, interval: 5 });
  });

  app.post('/auth/device/token', async (c) => {
    if (!deviceLimiter.allow(addressKey(c.get('address')))) throw new HttpError(429, 'too many device requests');
    const body = (await c.req.json().catch(() => ({}))) as { device_code?: string };
    if (!body.device_code) throw badRequest('device_code is required');
    const poll = await pollDevice(ctx.db, ctx.config.SECRETS_KEY, body.device_code);
    if (poll.status === 'approved') return c.json({ access_token: poll.token, token_type: 'bearer' });
    // An app that asks on after its code lapsed sends the same one, so only many different ones are a guesser's.
    if (poll.status === 'expired') c.set('refusal', { reason: 'sign_in_code', tried: body.device_code });
    return c.json({ error: poll.status === 'pending' ? 'authorization_pending' : 'expired_token' }, 400);
  });

  /** Judges one try at a device's code. The code could be anyone's, so what is counted is who tries. */
  const tryCode = async (c: Context<HubEnv>, userId: string, judge: () => Promise<boolean>): Promise<Response | undefined> => {
    const g = await guess(ctx.db, 'device_code', userId, judge);
    if (g.verdict === 'right') return undefined;
    c.set('refusal', { reason: 'device_code' });
    ctx.log.warn('device.code.wrong', { userId, address: c.get('address'), verdict: g.verdict, total: g.total });
    if (g.verdict === 'wait') return c.html(deviceApproveHtml(c.get('nonce'), { state: 'wait', wait: waitWords(g.wait) }), 429, { 'retry-after': String(g.wait) });
    return c.html(deviceApproveHtml(c.get('nonce'), { state: 'unknown' }), 404);
  };

  app.get('/auth/device/approve', async (c) => {
    const code = c.req.query('code')?.trim();
    const p = c.get('principal');
    if (!p) {
      if (oidc) return c.redirect(`/signin?return=${encodeURIComponent(c.req.path + (code ? `?code=${encodeURIComponent(code)}` : ''))}`);
      throw unauthorized();
    }
    if (!code) return c.html(deviceApproveHtml(c.get('nonce'), { state: 'form' }));
    let device: Awaited<ReturnType<typeof waitingDevice>>;
    const refused = await tryCode(c, p.userId, async () => (device = await waitingDevice(ctx.db, p.orgId, code)) !== undefined);
    return refused ?? c.html(deviceApproveHtml(c.get('nonce'), { state: 'asks', code, device: device! }));
  });

  app.post('/auth/device/approve', async (c) => {
    const p = c.get('principal');
    if (!p || p.via === 'token' || p.via === 'issuer' || p.via === 'connector') throw unauthorized('approve devices from a browser session');
    const form = await c.req.parseBody();
    const code = typeof form['code'] === 'string' ? form['code'] : '';
    const refused = await tryCode(c, p.userId, () => approveDevice(ctx.db, ctx.log, ctx.config.SECRETS_KEY, p.orgId, code, p.userId));
    if (refused) return refused;
    await audit(ctx.db, ctx.log, { orgId: p.orgId, who: p.userId, what: 'token.create', surface: 'browser', target: `user:${p.userId}`, details: { via: 'device' } });
    return c.html(deviceApproveHtml(c.get('nonce'), { state: 'approved' }));
  });

  return app;
}
