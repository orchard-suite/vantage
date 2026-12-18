/**
 * The views a list can show and the densities it draws in (VAN-5017): the
 * names the display preferences (display.ts) keep, and the page in the
 * browser reads. Pure.
 */
export const VIEWS = ['focus', 'list', 'board', 'ranked', 'schedule', 'initiatives', 'timeline', 'flow', 'table', 'tree', 'picture', 'heat'] as const;
/** The views the roadmap surface draws inside a list (VAN-3168, VAN-3180): Builders, Initiatives, and Timeline for a roadmap kind, Ranked as a work kind's backlog, and a saved query's Timeline and Flow of waits (VAN-3068). */
export const MOUNTED = ['schedule', 'initiatives', 'ranked', 'timeline', 'flow'] as const;
export type MountedView = (typeof MOUNTED)[number];
export const isMounted = (v: string): v is MountedView => (MOUNTED as readonly string[]).includes(v);
export type ViewId = (typeof VIEWS)[number];
export const isView = (v: string | undefined): v is ViewId => (VIEWS as readonly string[]).includes(v ?? '');

/** Row sizes: compact is S, one line; comfortable is M, the facts on a second line; roomy is L, the labels on a third. */
export const DENSITIES = ['comfortable', 'compact', 'roomy'] as const;
export type Density = (typeof DENSITIES)[number];
