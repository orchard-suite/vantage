/**
 * The mark a link to a site wears (VANW-7790), one address for every site.
 * An app the hub knows wears its own logo: a Microsoft app by its address,
 * and Orrery, GitLab, GitHub, or another Vantage by its own or by the
 * address a connector holds for it, which is how a site inside a network is
 * known though the hub never fetches from one. Any other site wears the
 * icon the hub kept for it, and a globe when it kept none. A read asks no
 * site for its icon, but for the few apps Sprout's own tools work in: their
 * list is fixed, so a maker learns only that some hub shows its logo.
 */
import { Hono } from 'hono';
import { BRAND, FileIconSource } from '@vantage/render';
import type { AppContext } from '../context.ts';
import type { HubEnv } from '../web/env.ts';
import { homeIcon } from '../files/icons.ts';
import { catalogAsk } from '../catalog/setting.ts';
import { maybe } from '../db/db.ts';
import { unauthorized } from '../http.ts';
import { PATHS } from '../web/icons.ts';
import { askSites, KEPT } from './linked.ts';
import { isAppSite } from '../sprout/apps.ts';

/** How long an answer waits for an icon a save has only just asked for. */
const WAIT_MS = 6_000;
const LOOK_MS = 250;
const GLOBE = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16" fill="none" stroke="${BRAND.globe}" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"><path d="${PATHS.globe}"/></svg>`;

type Forge = 'github' | 'gitlab';

const icons = new FileIconSource();
const brand = (name: Forge): string | undefined => icons.get(`brand/${name}`)?.replaceAll('currentColor', BRAND[name]);

type Mark = { readonly at: string } | { readonly brand: Forge };

/** An app known by its address alone. */
export function knownSite(host: string): Mark | undefined {
  const is = (...names: string[]): boolean => names.some((n) => host === n || host.endsWith(`.${n}`));
  if (/-my\.sharepoint\.com$/.test(host) || is('onedrive.live.com', '1drv.ms')) return { at: homeIcon('onedrive') };
  if (is('sharepoint.com')) return { at: homeIcon('sharepoint') };
  if (is('teams.microsoft.com', 'teams.live.com', 'teams.cloud.microsoft')) return { at: homeIcon('teams') };
  if (is('outlook.office.com', 'outlook.office365.com', 'outlook.live.com', 'outlook.cloud.microsoft')) return { at: homeIcon('outlook') };
  if (is('github.com')) return { brand: 'github' };
  if (is('gitlab.com')) return { brand: 'gitlab' };
  return undefined;
}

const MARKS = { vantage: { at: '/assets/brand/vantage-mark-color.svg' }, orrery: { at: '/assets/brand/orrery-mark.svg' } } as const;

/** An app this hub works with at this address: the catalog people open, whose connector may read it at another address, or one a connector reads here. */
async function connectedSite(ctx: AppContext, orgId: string, host: string): Promise<Mark | undefined> {
  const web = catalogAsk(ctx.config)?.web;
  if (web && new URL(web).hostname === host) return MARKS.orrery;
  const hit = await maybe<{ connector: string; forge: string | null }>(
    ctx.dbRead,
    `select connector, config ->> 'forge' as forge from sources
      where org_id = $1 and approval <> 'pending' and connector in ('orrery', 'vantage-hub', 'git') and lower(split_part(split_part(split_part(config ->> 'url', '://', 2), '/', 1), ':', 1)) = $2 limit 1`,
    [orgId, host],
  );
  if (!hit) return undefined;
  if (hit.connector === 'orrery') return MARKS.orrery;
  if (hit.connector === 'vantage-hub') return MARKS.vantage;
  return hit.forge === 'gitlab' ? { brand: 'gitlab' } : hit.forge === null || hit.forge === 'github' ? { brand: 'github' } : undefined;
}

type Kept = { readonly type: string | null; readonly bytes: Uint8Array | null };

/** What the hub kept for a site, waited for while a save's job is fetching it. */
async function keptIcon(ctx: AppContext, orgId: string, host: string): Promise<Kept | undefined> {
  const until = Date.now() + WAIT_MS;
  for (;;) {
    const kept = await maybe<Kept>(ctx.dbRead, `select type, bytes from sprout_site_icons where host = $1 and ${KEPT}`, [host]);
    if (kept || Date.now() > until) return kept;
    const under = await maybe(ctx.db, "select 1 from jobs where org_id = $1 and kind = 'site-icons' and payload -> 'sites' ? $2 limit 1", [orgId, host]);
    if (!under) return undefined;
    await Bun.sleep(LOOK_MS);
  }
}

const DAY = 86_400;
const headers = (type: string, seconds: number): Record<string, string> => ({
  'content-type': type,
  'x-content-type-options': 'nosniff',
  'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'; sandbox",
  'cache-control': `private, max-age=${seconds}`,
});

export function siteRoutes(ctx: AppContext): Hono<HubEnv> {
  const app = new Hono<HubEnv>();
  app.get('/api/sites/:host/icon', async (c) => {
    const p = c.get('principal');
    if (!p) throw unauthorized();
    const host = c.req.param('host').toLowerCase();
    const mark = knownSite(host) ?? (await connectedSite(ctx, p.orgId, host));
    if (mark && 'at' in mark) return new Response(null, { status: 302, headers: { location: mark.at, 'cache-control': `private, max-age=${DAY}` } });
    const drawn = mark && brand(mark.brand);
    if (drawn) return new Response(drawn, { headers: headers('image/svg+xml', DAY) });
    if (isAppSite(host)) await askSites(ctx.db, p.orgId, [host]);
    const kept = await keptIcon(ctx, p.orgId, host);
    if (kept?.type && kept.bytes) return new Response(kept.bytes.slice(), { headers: headers(kept.type, 7 * DAY) });
    // A site with no icon is asked for again before long: the next save that links it may bring one.
    return new Response(GLOBE, { headers: headers('image/svg+xml', kept ? 3_600 : 60) });
  });
  return app;
}
