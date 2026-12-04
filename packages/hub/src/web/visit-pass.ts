/**
 * The visit's pass (VAN-3114). A personal job acts as its person, and the
 * job runtime needs a grant the sign-in provider gave for them. When a
 * signed-in person loads a hub page in their own browser and the hub's
 * flag says the runtime holds none, the page goes through the runtime's
 * silent pass and comes back to the same address. The browser is marked
 * when it is sent, so it goes once until it closes, whatever comes back.
 * A page load reads only the flag the person's row already carries.
 */
import type { MiddlewareHandler } from 'hono';
import type { AppContext } from '../context.ts';
import type { HubEnv } from './env.ts';
import { cookieHeader, readCookie } from '../auth/session.ts';
import { keepGrant, passUrl } from '../jobs/grant.ts';
import { isPageRequest } from './page-errors.ts';

/** Marks a browser the hub already sent through the pass. */
export const PASS_COOKIE = 'vt_pass';
/** What the runtime adds to the page's address on the way back: how the pass went, and why when it did not. */
const HOW = 'graft';
const WHY = 'reason';

export function visitPass(ctx: AppContext): MiddlewareHandler<HubEnv> {
  return async (c, next) => {
    const p = c.get('principal');
    // Only a person in their own browser passes: never an agent, a token, or an admin viewing as them.
    if (!p || (p.via !== 'session' && p.via !== 'proxy') || p.agent || p.viewAs || !isPageRequest(c)) return next();
    const url = new URL(c.req.url);
    const how = url.searchParams.get(HOW);
    if (how) {
      if (how === 'granted') await keepGrant(ctx.db, p.userId, 'held');
      ctx.log.info('jobs.pass.back', { user: p.userId, how, reason: url.searchParams.get(WHY) ?? '' });
      url.searchParams.delete(HOW);
      url.searchParams.delete(WHY);
      return c.redirect(`${url.pathname}${url.search}`, 302);
    }
    if (!p.ungranted || readCookie(c.req.header('cookie'), PASS_COOKIE)) return next();
    const address = (await ctx.db.query<{ email: string | null }>('select lower(email) as email from users where id = $1', [p.userId]))[0]?.email;
    const to = address ? passUrl(ctx, address, `${ctx.config.PUBLIC_URL}${url.pathname}${url.search}`) : undefined;
    if (!to) return next();
    ctx.log.info('jobs.pass.sent', { user: p.userId });
    return new Response(null, { status: 302, headers: { location: to, 'set-cookie': cookieHeader(PASS_COOKIE, '1', { secure: ctx.config.PUBLIC_URL.startsWith('https://') }) } });
  };
}
