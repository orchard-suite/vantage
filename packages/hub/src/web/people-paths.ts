/** The People and agents room's address and its tabs, for the hub and the app alike. */

export const PEOPLE_ROOM = '/admin/people-and-agents';

export const PEOPLE_TABS = ['people', 'agents', 'teams'] as const;
export type PeopleTab = (typeof PEOPLE_TABS)[number];
export const PEOPLE_TAB_WORDS: Readonly<Record<PeopleTab, string>> = { people: 'People', agents: 'Agents', teams: 'Teams' };
export const PEOPLE_SHOWS = ['all', 'in', 'pending', 'disabled'] as const;
export type PeopleShow = (typeof PEOPLE_SHOWS)[number];

/** The room's address for a tab and a filter, each left out when it is the default. */
export function peopleHref(o: { readonly tab?: PeopleTab | undefined; readonly show?: PeopleShow | undefined }): string {
  const q = new URLSearchParams();
  if (o.tab && o.tab !== 'people') q.set('tab', o.tab);
  if (o.show && o.show !== 'all') q.set('show', o.show);
  return `${PEOPLE_ROOM}${q.size ? `?${q}` : ''}`;
}

/** Badges, a tab beside the people who earn them (VAN-5101). */
export const ADMIN_BADGES = '/admin/badges';
