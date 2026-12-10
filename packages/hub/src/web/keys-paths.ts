/** The Keys and secrets room's address and its tabs, for the hub and the app alike. */

export const KEYS_ROOM = '/admin/keys';

export const KEYS_TABS = ['tokens', 'secrets', 'links', 'rekey'] as const;
export type KeysTab = (typeof KEYS_TABS)[number];

/** The room's address for a tab, left out when it is the first. */
export function keysHref(tab?: KeysTab): string {
  return tab && tab !== 'tokens' ? `${KEYS_ROOM}?tab=${tab}` : KEYS_ROOM;
}
