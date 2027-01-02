/** The pages of the Desk (VAN-5108), as its tabs: each opens for the people its desk shows it to. */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { CUSTOMERS_PAGE } from '../service-desk/customers/shape.ts';
import { numbersHref } from '../service-desk/numbers/shape.ts';
import { desksOf, works, type MyDesk } from '../service-desk/roster.ts';

export type DeskTabId = 'queue' | 'customers' | 'team' | 'numbers' | 'playbook';

export const teamHref = (slug: string): string => `/desk/team/${encodeURIComponent(slug)}`;

export interface DeskTab {
  readonly label: string;
  readonly href: string;
  readonly on: boolean;
}

/** The tabs of someone's Desk with one open, and every desk they stand on. A page of one desk keeps the others on that desk. */
export async function deskTabs(ctx: AppContext, p: Principal, on: DeskTabId, at?: { readonly slug: string; readonly standing?: unknown }): Promise<{ readonly tabs: readonly DeskTab[]; readonly desks: readonly MyDesk[] }> {
  const desks = await desksOf(ctx.dbRead, p);
  const own = at ? desks.find((d) => d.slug === at.slug) : (desks.find((d) => d.standing === 'manager') ?? desks[0]);
  if (!own) return { tabs: [], desks };
  // A desk they only read shows no team, so the tab keeps to one they work.
  const team = works(own) ? own : desks.find(works);
  const tabs = [...(desks.some(works) ? [{ id: 'queue', label: 'Queue', href: '/desk' }, { id: 'customers', label: 'Customers', href: CUSTOMERS_PAGE }] : []), ...(team ? [{ id: 'team', label: 'Team', href: teamHref(team.slug) }] : []), { id: 'numbers', label: 'Numbers', href: numbersHref(own.slug) }, { id: 'playbook', label: 'Playbook', href: `/playbook/${encodeURIComponent(own.slug)}` }];
  return { tabs: tabs.map(({ id, ...t }) => ({ ...t, on: id === on })), desks };
}
