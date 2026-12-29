/**
 * Starting, switching, and leaving a view as someone else (VAN-2019). Each
 * acts as the admin: the view's middleware lets these paths through
 * unswapped. A start or a switch is audited in the admin's name.
 */
import { Hono, type Context } from 'hono';
import type { AppContext } from '../context.ts';
import type { HubEnv } from './env.ts';
import { orgHref } from './organization-paths.ts';
import { audit } from '../audit.ts';
import { badRequest, forbidden, notFound, unauthorized } from '../http.ts';
import { safeReturn } from '../auth/oidc.ts';
import { clearViewAs, mayViewAs, sealViewAs, viewAsCookie, viewedPrincipal, VIEW_AS_EXIT_PATH, VIEW_AS_PATH } from '../auth/view-as.ts';
import { overrides } from '../roles.ts';

/** What a form or a JSON body sent, as text fields. */
async function fields(c: Context<HubEnv>): Promise<Record<string, string>> {
  const raw: Record<string, unknown> = c.req.header('content-type')?.includes('application/json') ? ((await c.req.json().catch(() => ({}))) as Record<string, unknown>) : await c.req.parseBody();
  return Object.fromEntries(Object.entries(raw).filter((e): e is [string, string] => typeof e[1] === 'string'));
}

/** Where to land after: the page the form named, else the page it was sent from on this hub, else the fallback. */
function back(c: Context<HubEnv>, publicUrl: string, given: string | undefined, fallback: string): string {
  if (given) return safeReturn(given);
  const referer = c.req.header('referer');
  if (!referer) return fallback;
  const url = new URL(referer);
  return url.origin === new URL(publicUrl).origin ? safeReturn(url.pathname + url.search) : fallback;
}

export function viewAsRoutes(ctx: AppContext): Hono<HubEnv> {
  const app = new Hono<HubEnv>();
  const secure = ctx.config.PUBLIC_URL.startsWith('https://');

  app.post(VIEW_AS_PATH, async (c) => {
    const real = c.get('principal');
    if (!real) throw unauthorized();
    const log = ctx.log.child({ requestId: c.get('requestId') });
    const f = await fields(c);
    if (!mayViewAs(real)) {
      log.warn('view_as.refused', { userId: real.userId, viewing: f['person'] ?? null, reason: 'not a Platform admin signed in through the browser' });
      throw forbidden('only a Platform admin, signed in as themselves, may view the hub as someone else');
    }
    const person = f['person'];
    if (!person) throw badRequest('name the person to view as');
    if (person === real.userId) throw badRequest('that is you: pick someone else to view as');
    const viewed = await viewedPrincipal(ctx.db, real, person);
    if (!viewed) throw notFound('person');
    await audit(ctx.db, log, { orgId: real.orgId, who: real.userId, what: 'view_as.start', surface: 'browser', target: `user:${viewed.userId}`, details: { about: viewed.userId, admin: overrides(viewed), reader: viewed.reader === true, teams: viewed.teamIds.length } });
    const from = back(c, ctx.config.PUBLIC_URL, f['back'], '/');
    // A view starts on an admin page, which most people may not open: they start on their own first page.
    const headers = new Headers({ location: /^\/admin\b/.test(from) && !overrides(viewed) ? '/' : from });
    headers.append('set-cookie', viewAsCookie(await sealViewAs(ctx.config.SESSION_SECRET, real.userId, viewed.userId), secure));
    return new Response(null, { status: 303, headers });
  });

  app.post(VIEW_AS_EXIT_PATH, async (c) => {
    const real = c.get('principal');
    if (!real) throw unauthorized();
    const f = await fields(c);
    ctx.log.info('view_as.end', { requestId: c.get('requestId'), userId: real.userId });
    const headers = new Headers({ location: back(c, ctx.config.PUBLIC_URL, f['back'], orgHref({ tab: 'access' })) });
    headers.append('set-cookie', clearViewAs(secure));
    return new Response(null, { status: 303, headers });
  });

  return app;
}
