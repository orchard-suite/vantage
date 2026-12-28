/** The Sprout room's address and tabs (VAN-5048 point 4); imports nothing, so the app may read it too. */
export const SPROUT_ROOM = '/admin/sprout';
export const SPROUT_TABS = ['overview', 'settings', 'instructions', 'personas', 'agents', 'form', 'tools', 'use'] as const;
export type SproutTab = (typeof SPROUT_TABS)[number];

export const sproutHref = (tab: SproutTab, month?: string): string => {
  const q = [tab === 'overview' ? '' : `tab=${tab}`, month ? `month=${month}` : ''].filter(Boolean).join('&');
  return q ? `${SPROUT_ROOM}?${q}` : SPROUT_ROOM;
};
