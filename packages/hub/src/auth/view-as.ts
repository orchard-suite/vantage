/**
 * View as (VAN-2019): a Platform admin sees the hub as another person. The view
 * is a sealed cookie naming the admin and the person. After authentication
 * the admin's principal is swapped for the one the person's own sign-in
 * would make, with `viewAs` naming the admin, so every check runs unchanged.
 * It only reads: a write is refused, a read sent as a POST passes, and a
 * presence beat is dropped so nobody sees the person where they never were.
 */
import type { MiddlewareHandler } from 'hono';
import type { AppContext } from '../context.ts';
import type { Db } from '../db/db.ts';
import type { HubEnv } from '../web/env.ts';
import { auditRow } from '../audit.ts';
import { open, seal } from '../crypto.ts';
import { HttpError } from '../http.ts';
import { memberTeams, userById } from './identity.ts';
import { cookieHeader, readCookie } from './session.ts';
import type { Principal } from './principal.ts';
import { VIEW_AS_EXIT_PATH, VIEW_AS_PATH } from './view-as-paths.ts';
import { overrides } from '../roles.ts';

export const VIEW_AS_COOKIE = 'vantage_view_as';

export { VIEW_AS_EXIT_PATH, VIEW_AS_PATH };

/** The routes that act as the admin while a view is on: starting, switching, and leaving it, and signing out. */
const AS_ADMIN = new Set([VIEW_AS_PATH, VIEW_AS_EXIT_PATH, '/auth/logout']);

/** The routes that take a POST only to read: a preview, a check, and the browser's telemetry, which stays the admin's. */
const READ_POSTS = [/^\/api\/v1\/preview$/, /^\/api\/v1\/kinds\/[^/]+\/flow\/preview$/, /^\/api\/v1\/workspaces\/[^/]+\/check$/, /^\/api\/telemetry$/];

/** A presence beat: answered and dropped, so the person never shows as present. */
const PRESENCE = [/^\/api\/presence$/, /^\/w\/[^/]+\/[^/]+\/api\/presence$/];

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

interface Sealed {
  readonly by: string;
  readonly as: string;
}

export function sealViewAs(secret: string, by: string, as: string): Promise<string> {
  return seal(secret, JSON.stringify({ by, as } satisfies Sealed));
}

async function openViewAs(secret: string, raw: string): Promise<Sealed | undefined> {
  const plain = await open(secret, raw);
  if (!plain) return undefined;
  const v = JSON.parse(plain) as Partial<Sealed>;
  return typeof v.by === 'string' && typeof v.as === 'string' ? { by: v.by, as: v.as } : undefined;
}

export function viewAsCookie(value: string, secure: boolean): string {
  // Twelve hours at most; Exit or signing out ends it sooner.
  return cookieHeader(VIEW_AS_COOKIE, value, { maxAge: 43_200, secure });
}

export function clearViewAs(secure: boolean): string {
  return cookieHeader(VIEW_AS_COOKIE, '', { maxAge: 0, secure });
}

/** Whether a principal may view as someone: a Platform admin signed in through the browser as themselves, never a token or an agent. */
export function mayViewAs(p: Principal): boolean {
  return overrides(p) && !p.token && !p.agent && !p.viewAs && !p.connector && (p.via === 'session' || p.via === 'proxy' || p.via === 'none');
}

/** The principal the person's own sign-in would make, for the admin to view as; undefined for nobody, a disabled person, or the admin themselves. */
export async function viewedPrincipal(db: Db, real: Principal, userId: string): Promise<Principal | undefined> {
  const user = await userById(db, userId);
  if (!user || user.disabled_at || user.org_id !== real.orgId || user.id === real.userId) return undefined;
  return {
    userId: user.id,
    orgId: user.org_id,
    subject: user.subject,
    ...(user.system_role ? { system: user.system_role } : {}),
    ...(user.is_reader ? { reader: true as const } : {}),
    teamIds: await memberTeams(db, user.id, user.org_id),
    surface: real.surface,
    via: real.via,
    // The admin keeps their own look.
    ...(real.theme ? { theme: real.theme } : {}),
    viewAs: { by: real.userId },
  };
}

/** The view, the cookie names it: the request swaps to the person, and only reads. A cookie that is not this admin's, or whose admin no longer may, is cleared. */
export function viewAsMiddleware(ctx: AppContext): MiddlewareHandler<HubEnv> {
  const secure = ctx.config.PUBLIC_URL.startsWith('https://');
  return async (c, next) => {
    const raw = readCookie(c.req.header('cookie'), VIEW_AS_COOKIE);
    if (!raw || AS_ADMIN.has(c.req.path)) return next();
    const log = ctx.log.child({ requestId: c.get('requestId') });
    const real = c.get('principal');
    const sealed = await openViewAs(ctx.config.SESSION_SECRET, raw);
    const allowed = real && sealed && sealed.by === real.userId && mayViewAs(real) && !c.req.path.startsWith('/mcp');
    const viewed = allowed ? await viewedPrincipal(ctx.db, real, sealed.as) : undefined;
    if (!viewed || !real) {
      log.warn('view_as.ignored', { userId: real?.userId ?? null, viewing: sealed?.as ?? null, reason: !sealed ? 'unreadable' : !real ? 'not signed in' : sealed.by !== real.userId ? 'another admin’s view' : allowed ? 'person gone or disabled' : 'not an admin in the browser' });
      c.header('set-cookie', clearViewAs(secure), { append: true });
      return next();
    }
    c.set('principal', viewed);
    if (!SAFE_METHODS.has(c.req.method)) {
      if (PRESENCE.some((r) => r.test(c.req.path))) {
        log.debug('view_as.presence_dropped', { by: real.userId, viewing: viewed.userId });
        return c.body(null, 204);
      }
      if (!READ_POSTS.some((r) => r.test(c.req.path))) {
        log.info('view_as.refused', { by: real.userId, viewing: viewed.userId, method: c.req.method, path: c.req.path });
        throw new HttpError(403, 'viewing as someone else only reads: exit the view to make a change');
      }
    }
    log.debug('view_as', { by: real.userId, viewing: viewed.userId, path: c.req.path });
    return next();
  };
}

/** The people an admin may view as, for the switcher: everyone enabled in the organization but the admin. */
export async function viewablePeople(db: Db, orgId: string, adminId: string): Promise<{ id: string; name: string; email: string | null }[]> {
  const rows = await db.query<{ id: string; name: string | null; email: string | null; subject: string }>(
    'select id, display_name as name, email, subject from users where org_id = $1 and disabled_at is null and id <> $2 order by lower(coalesce(display_name, email, subject))',
    [orgId, adminId],
  );
  return rows.map((r) => ({ id: r.id, name: r.name?.trim() || r.email || r.subject, email: r.email }));
}

/**
 * Keeps an admin's read of the person's day or a transcript, in a view, in
 * the admin's name (VAN-2036 point 4); nothing for a person's own read. The
 * row holds the day and never what it showed. A day is kept once a view: a
 * read of the same day since the view began adds no row.
 */
export async function auditViewRead(db: Db, p: Principal, what: 'day.read_as' | 'transcript.read_as' | 'said.read_as' | 'call.read_as' | 'meeting.read_as', day?: string): Promise<void> {
  if (!p.viewAs) return;
  const who = p.viewAs.by;
  if (day) {
    const seen = await db.query(
      `select 1 from audit a
        where a.org_id = $1 and a.who = $2 and a.what = $3 and a.details ->> 'about' = $4 and a.details ->> 'day' = $5
          and a.at >= coalesce((select max(v.at) from audit v where v.org_id = $1 and v.who = $2 and v.what = 'view_as.start' and v.target = $6), 'epoch'::timestamptz)
        limit 1`,
      [p.orgId, who, what, p.userId, day, `user:${p.userId}`],
    );
    if (seen.length) return;
  }
  await auditRow(db, { orgId: p.orgId, who, what, surface: p.surface, target: `user:${p.userId}`, details: { about: p.userId, ...(day ? { day } : {}) } });
}
