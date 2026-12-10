/** The Records and standards room's address and its tabs, for the hub and the app alike. */

export const RECORDS_ROOM = '/admin/records';
export const RECORDS_TABS = ['rulers', 'findings', 'standards', 'kinds'] as const;
export type RecordsTab = (typeof RECORDS_TABS)[number];

export const recordsHref = (tab: RecordsTab): string => (tab === 'rulers' ? RECORDS_ROOM : `${RECORDS_ROOM}?tab=${tab}`);
