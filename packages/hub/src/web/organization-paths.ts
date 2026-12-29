/** The Organization room's address, its tabs, and its tree's filters, for the hub and the app alike. */

export const ORGANIZATION = '/admin/organization';
/** The organization's own pages in the guide, a page of the room. */
export const ORG_GUIDE_ROOM = `${ORGANIZATION}/guide`;

export const ORG_TABS = ['scope', 'rules', 'move', 'access'] as const;
export type OrgTab = (typeof ORG_TABS)[number];
export const ORG_SHOWS = ['all', 'look', 'nospace', 'nosteward'] as const;
export type OrgShow = (typeof ORG_SHOWS)[number];

/** The room's address for a scope, a tab, and a filter, each left out when it is the default. */
export function orgHref(o: { readonly scope?: string | undefined; readonly tab?: OrgTab; readonly show?: OrgShow; readonly person?: string | undefined }): string {
  const q = new URLSearchParams();
  if (o.scope) q.set('scope', o.scope);
  if (o.tab && o.tab !== 'scope') q.set('tab', o.tab);
  if (o.show && o.show !== 'all') q.set('show', o.show);
  if (o.person) q.set('person', o.person);
  return `${ORGANIZATION}${q.size ? `?${q}` : ''}`;
}
