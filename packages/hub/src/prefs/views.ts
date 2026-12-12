/**
 * The views a list can show and the densities it draws in (VAN-5017): the
 * names the display preferences (display.ts) keep, and the page in the
 * browser reads. Pure.
 */
export const VIEWS = ['focus', 'list', 'board', 'backlog', 'timeline', 'table', 'tree', 'picture', 'heat'] as const;
export type ViewId = (typeof VIEWS)[number];
export const isView = (v: string | undefined): v is ViewId => (VIEWS as readonly string[]).includes(v ?? '');

export const DENSITIES = ['comfortable', 'compact'] as const;
export type Density = (typeof DENSITIES)[number];
