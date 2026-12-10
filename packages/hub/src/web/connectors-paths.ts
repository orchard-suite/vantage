/** The Connectors and drift room's address, its tabs, and the connector it opens, for the hub and the app alike. */

export const CONNECTORS_ROOM = '/admin/connectors';

export const CONNECTORS_TABS = ['connectors', 'drift', 'publications'] as const;
export type ConnectorsTab = (typeof CONNECTORS_TABS)[number];

/** The room's address for a tab and an open connector, each left out when it is the default. */
export function connectorsHref(o: { readonly tab?: ConnectorsTab | undefined; readonly open?: string | undefined } = {}): string {
  const q = new URLSearchParams();
  if (o.tab && o.tab !== 'connectors') q.set('tab', o.tab);
  if (o.open) q.set('open', o.open);
  return `${CONNECTORS_ROOM}${q.size ? `?${q}` : ''}`;
}
