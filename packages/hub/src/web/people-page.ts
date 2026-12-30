/**
 * The People page (VAN-5102): a space's at /w/<space>/people, and the
 * organization's in its own space, by team. /people leads to the
 * organization's, and is that page itself for a reader who may not open the
 * space it is in, or where there is none.
 */
import type { Context } from 'hono';
import type { AppContext } from '../context.ts';
import type { HubEnv } from './env.ts';
import type { Principal } from '../auth/principal.ts';
import { userWho, type Who } from '../auth/address.ts';
import type { AccessibleWorkspace } from '../authz.ts';
import { orgSpaceFor, peopleList, type PersonRow } from '../people/list.ts';
import { sendPage } from './app-page.ts';

export interface PeoplePage {
  readonly groups: readonly { readonly title?: string; readonly people: readonly (PersonRow & { readonly who: Who; readonly href: string })[] }[];
}

/** Everyone's page, and the first step of the breadcrumb on a person's. */
export const PEOPLE_HREF = '/people';
export const personHref = (id: string): string => `${PEOPLE_HREF}/${encodeURIComponent(id)}`;
export const spacePeopleHref = (slug: string): string => `/w/${encodeURIComponent(slug)}/people`;

/** The people of `ws`, as its page draws them: everyone, when it is the organization's own space or none is named. */
export async function peoplePage(ctx: AppContext, p: Principal, ws?: AccessibleWorkspace): Promise<PeoplePage> {
  const everyone = !ws || (await orgSpaceFor(ctx, p))?.id === ws.id;
  const groups = await peopleList(ctx, p, everyone ? undefined : ws);
  return { groups: groups.map((g) => ({ ...g, people: g.people.map((x) => ({ ...x, who: userWho(x.id, x.name), href: personHref(x.id) })) })) };
}

export async function sendEveryone(ctx: AppContext, c: Context<HubEnv>, p: Principal): Promise<Response> {
  const home = await orgSpaceFor(ctx, p);
  if (home) return c.redirect(spacePeopleHref(home.slug));
  return sendPage(ctx, c, { title: 'People', place: { kind: 'other' }, crumbs: [{ label: 'People' }], view: { kind: 'people', ...(await peoplePage(ctx, p)) } });
}
