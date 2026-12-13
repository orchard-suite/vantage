/**
 * The views a list can show and the densities it draws in (VAN-5017): the
 * names the display preferences (display.ts) keep, and the page in the
 * browser reads. Pure.
 */
export const VIEWS = ['focus', 'list', 'board', 'ranked', 'schedule', 'timeline', 'table', 'tree', 'picture', 'heat'] as const;
/** The views the roadmap surface draws inside a list (VAN-3168): the same looks a roadmap view in a document opens on. */
export const MOUNTED = ['schedule', 'ranked', 'timeline'] as const;
export type MountedView = (typeof MOUNTED)[number];
export const isMounted = (v: string): v is MountedView => (MOUNTED as readonly string[]).includes(v);
export type ViewId = (typeof VIEWS)[number];
export const isView = (v: string | undefined): v is ViewId => (VIEWS as readonly string[]).includes(v ?? '');

export const DENSITIES = ['comfortable', 'compact'] as const;
export type Density = (typeof DENSITIES)[number];
