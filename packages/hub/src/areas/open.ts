/**
 * A Platform admin opens a restricted area from the Control room (VAN-2039):
 * one click, no question. The areas opened stay open to that browser
 * session, read only, until the admin signs out: their ids ride in a
 * session cookie the hub honors only for a Platform admin signed in as
 * themselves. Opening is VAN-2023's explicit ask, so each area's first
 * open in a session keeps one audit row, which no page shows.
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { audit } from '../audit.ts';
import { maybe } from '../db/db.ts';
import { notFound } from '../http.ts';
import { cookieHeader, readCookie } from '../auth/session.ts';
import { overrides } from '../roles.ts';
import { RESTRICTED } from '../authz.ts';

export const OPENED_COOKIE = 'vantage_areas';

/** How many areas one session holds open; past it, the oldest closes. */
const OPENED_MAX = 40;

const ID = /^[A-Za-z0-9_-]{1,64}$/;

/** The ids of the areas a request's cookie holds open. */
export function openedIn(cookie: string | undefined): string[] {
  return (readCookie(cookie, OPENED_COOKIE) ?? '').split('.').filter((id) => ID.test(id));
}

/** Whether the caller may hold areas open: a Platform admin in the browser as themselves, never a token, an agent, or a view as someone. */
export function opensAreas(p: Principal): boolean {
  return overrides(p) && !p.token && !p.agent && !p.connector && !p.viewAs && (p.via === 'session' || p.via === 'proxy' || p.via === 'none');
}

/** The cookie that holds these areas open; it has no age, so the browser drops it when the session ends. */
export function openedCookie(ids: readonly string[], secure: boolean): string {
  return cookieHeader(OPENED_COOKIE, ids.join('.'), { secure });
}

export function clearOpened(secure: boolean): string {
  return cookieHeader(OPENED_COOKIE, '', { maxAge: 0, secure });
}

/** Opens one restricted area to the caller's session: the ids to hold, with this one added, and its slug. Logs the first open in a session only. */
export async function openArea(ctx: AppContext, p: Principal, slug: string, held: readonly string[]): Promise<{ readonly ids: string[]; readonly slug: string }> {
  const area = await maybe<{ id: string; slug: string; owner_user_id: string | null }>(
    ctx.db,
    "select id, slug, owner_user_id from workspaces where org_id = $1 and slug = $2 and kind = 'area' and level = $3 and disabled_at is null",
    [p.orgId, slug, RESTRICTED],
  );
  if (!area) throw notFound(`restricted area ${slug}`);
  if (held.includes(area.id)) return { ids: [...held], slug: area.slug };
  await audit(ctx.db, ctx.log, { orgId: p.orgId, who: p.userId, what: 'restricted.read', surface: p.surface, target: `workspace:${area.id}`, details: { slug: area.slug, via: 'open', ...(area.owner_user_id ? { about: area.owner_user_id } : {}) } });
  return { ids: [...held, area.id].slice(-OPENED_MAX), slug: area.slug };
}
