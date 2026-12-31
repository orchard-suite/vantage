/**
 * A person's page (VAN-5102): the front of their own space, which anyone in
 * the organization may open, and its second tab, every badge there is,
 * which only they do. Their space's own Overview is a tab beside them, for
 * whoever may open the space. Someone with no space yet has the same page
 * at /people/<them>.
 */
import { Hono, type Context } from 'hono';
import type { AppContext } from '../context.ts';
import type { HubEnv } from './env.ts';
import type { Principal } from '../auth/principal.ts';
import { userWho, type Who } from '../auth/address.ts';
import { memberWorkspaces, workspaceBySlug, type AccessibleWorkspace } from '../authz.ts';
import { allBadges, ownPart, type AllBadges, type OwnPart } from '../badges/progress.ts';
import { newSince, type NewsLine } from '../badges/news.ts';
import { badgeHub } from '../badges/read.ts';

import { OVERVIEW, OVERVIEW_NAME } from '../dashboards/model.ts';
import { nearDay, dayOf, shortDay } from '../day.ts';
import { unauthorized } from '../http.ts';
import { namedIn, namedList, type NamedList } from '../identity/linked.ts';
import { isMine, personNamed, profileHref, profileOf, type Lately, type Profile } from '../people/profile.ts';
import { readPrefs } from '../prefs/repo.ts';
import { can } from '../roles.ts';
import { sendPage } from './app-page.ts';
import { adminPersonHref } from './admin-pane/paths.ts';
import { PEOPLE_HREF, personHref, sendEveryone } from './people-page.ts';
import type { ViewTab } from './view-tabs.ts';

/** The tab's name in an address. */
export const BADGES_TAB = 'badges';

export interface PersonPage {
  readonly tabs: readonly ViewTab[];
  readonly who: Who;
  /** The reader's own page, with what only they see. */
  readonly mine: boolean;
  /** Their own page, drawn as everyone else gets it; its address without that. */
  readonly back?: string;
  readonly profile: Omit<Profile, 'lately'> & { readonly lately: readonly (Lately & { readonly day: string })[] };
  readonly own?: OwnPart;
  /** The pages, items, records, and journal passages that name them. */
  readonly named: NamedList;
  /** What is new since they last looked. */
  readonly fresh?: { readonly since: string; readonly lines: readonly NewsLine[] };
  /** What they keep to themselves. */
  readonly hide?: { readonly all: boolean; readonly ids: readonly string[] };
  /** Where a reader who may see everyone's access changes this person's. */
  readonly manage?: string;
  /** When this was read: telling the hub they looked names it. */
  readonly readAt: string;
}

export interface BadgesPage {
  readonly tabs: readonly ViewTab[];
  readonly who: Who;
  readonly name: string;
  readonly all: AllBadges;
  readonly readAt: string;
}

/** The tabs over a person's page: the profile, their badges for them alone, and their space for whoever may open it. */
export async function personTabs(ctx: AppContext, p: Principal, ws: Pick<AccessibleWorkspace, 'slug' | 'owner_user_id'>, at: 'profile' | typeof BADGES_TAB | typeof OVERVIEW, opens: boolean): Promise<ViewTab[]> {
  const home = `/w/${encodeURIComponent(ws.slug)}`;
  const mine = !!ws.owner_user_id && isMine(p, ws.owner_user_id);
  const on = mine && (await badgeHub(ctx.dbRead, p.orgId)).state === 'on';
  const tab = (slug: typeof at, label: string, href: string, icon: ViewTab['icon']): ViewTab => ({ label, href, ...(icon ? { icon } : {}), ...(slug === at ? { current: true as const } : {}) });
  const tabs = [tab('profile', 'Profile', home, 'user'), ...(on ? [tab(BADGES_TAB, 'All badges', `${home}?tab=${BADGES_TAB}`, 'star')] : []), ...(opens ? [tab(OVERVIEW, OVERVIEW_NAME, `${home}?tab=${OVERVIEW}`, 'layers')] : [])];
  return tabs.length > 1 ? tabs : [];
}

/** Sends a person's page, or their badges when they ask for those; anyone else asking gets the page. */
async function sendPerson(ctx: AppContext, c: Context<HubEnv>, p: Principal, id: string, ws?: Pick<AccessibleWorkspace, 'id' | 'slug' | 'owner_user_id'>): Promise<Response> {
  const readAt = new Date().toISOString();
  const x = await personNamed(ctx, p, id);
  const own = isMine(p, x.id);
  const href = ws ? `/w/${encodeURIComponent(ws.slug)}` : adminPersonHref(x.id);
  const asOthers = own && c.req.query('as') === 'others';
  const mine = own && !asOthers;
  const opens = !!ws && (await memberWorkspaces(ctx.db, p)).some((w) => w.id === ws.id);
  const frame = { place: own && ws ? ({ kind: 'workspace', slug: ws.slug } as const) : ({ kind: 'other' } as const) };
  if (mine && ws && c.req.query('tab') === BADGES_TAB) {
    const all = await allBadges(ctx.db, p);
    if (!all) return c.redirect(href);
    const name = x.displayName ?? 'You';
    return sendPage(ctx, c, { title: 'All badges', ...frame, crumbs: [{ label: 'People', href: PEOPLE_HREF }, { label: name, href }, { label: 'All badges' }], view: { kind: 'badges', tabs: await personTabs(ctx, p, ws, BADGES_TAB, opens), who: userWho(x.id, name), name, all, readAt } });
  }
  const [profile, named, prefs, tabs] = await Promise.all([profileOf(ctx, p, x, asOthers), namedIn(ctx, p, p.orgId, x.id).then((n) => namedList(ctx, p, n.sources)), mine ? readPrefs(ctx.db, x.id) : undefined, ws && !asOthers ? personTabs(ctx, p, ws, 'profile', opens) : []]);
  const [part, fresh] = mine && profile.badges ? await Promise.all([ownPart(ctx.db, p), newSince(ctx, p)]) : [];
  const view: PersonPage = {
    tabs,
    who: userWho(x.id, profile.name),
    mine,
    ...(asOthers ? { back: href } : {}),
    profile: { ...profile, lately: profile.lately.map((l) => ({ ...l, day: shortDay(dayOf(l.at)) })) },
    named,
    ...(part ? { own: part } : {}),
    ...(fresh ? { fresh: { since: nearDay(dayOf(fresh.since)), lines: fresh.lines } } : {}),
    ...(!asOthers && can(p, 'people', 'read') ? { manage: adminPersonHref(x.id) } : {}),
    ...(prefs ? { hide: prefs['badges.hide'] } : {}),
    readAt,
  };
  return sendPage(ctx, c, { title: profile.name, ...frame, crumbs: [{ label: 'People', href: PEOPLE_HREF }, { label: profile.name }], view: { kind: 'person', ...view } });
}

export function profileRoutes(ctx: AppContext): Hono<HubEnv> {
  const app = new Hono<HubEnv>();
  // Every tab but these two is the space's, and its own page checks who may open it.
  app.get('/w/:workspace', async (c, next) => {
    const p = c.get('principal');
    if (!p) throw unauthorized();
    const tab = c.req.query('tab');
    if (tab && tab !== BADGES_TAB) return next();
    const ws = await workspaceBySlug(ctx.db, p.orgId, c.req.param('workspace'));
    if (ws?.kind !== 'personal' || !ws.owner_user_id) return next();
    return sendPerson(ctx, c, p, ws.owner_user_id, ws);
  });

  // Everyone here, by team.
  app.get(PEOPLE_HREF, (c) => {
    const p = c.get('principal');
    if (!p) throw unauthorized();
    return sendEveryone(ctx, c, p);
  });

  // Any face or name leads here: by an address or an account's id, and by "me" to one's own.
  app.get('/people/:who', async (c) => {
    const p = c.get('principal');
    if (!p) throw unauthorized();
    const who = c.req.param('who');
    const x = await personNamed(ctx, p, who === 'me' ? p.userId : who);
    const href = await profileHref(ctx, p.orgId, x.id);
    return href.startsWith('/w/') ? c.redirect(href) : sendPerson(ctx, c, p, x.id);
  });
  return app;
}
