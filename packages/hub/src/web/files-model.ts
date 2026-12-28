/** The names and addresses of the Library's tabs (VAN-5028 point 12), for the hub that serves them and the app that draws them. Pure. */
import type { ViewTab } from './view-tabs.ts';

export const FILES_TAB = 'Your files';

/** The tab, looking for `q` when it is given. */
export const filesTabHref = (q = ''): string => `/library?tab=files${q.trim() ? `&q=${encodeURIComponent(q.trim())}` : ''}`;

/** The Library's two tabs, the current one marked. */
export const libraryTabs = (at: 'shared' | 'files'): readonly ViewTab[] => [
  { label: 'Shared knowledge', href: '/library', ...(at === 'shared' ? { current: true } : {}) },
  { label: FILES_TAB, href: filesTabHref(), ...(at === 'files' ? { current: true } : {}) },
];
