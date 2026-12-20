/**
 * The shipped kinds whose items are not a space's work (VAN-3201): the
 * agents' watchlist, orders, plans, proposals, insights, goals, and
 * milestones.
 * The Work tab's one list, its Kind facet, its counts, and the Spaces
 * panel's Work line read every kind but these. A module with no imports
 * but a type, since the app's panel reads it too.
 */
import type { BaseKind } from '@vantage/model';

export const OFF_THE_LIST: readonly BaseKind[] = ['follow-up', 'order', 'plan', 'proposal', 'insight', 'goal', 'milestone'];
