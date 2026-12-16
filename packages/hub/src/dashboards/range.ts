/**
 * What a dashboard reads its panels over (VAN-5072): a time range, and the
 * choices at its top. Pure: the hub keeps them, and the page draws them.
 */

/** The time ranges a dashboard reads its numbers over (VAN-5072); a reader picks another on the page. */
export const RANGES = ['24h', '7d', '30d', '90d', '1y'] as const;
export type Range = (typeof RANGES)[number];
export const RANGE_WORD: Readonly<Record<Range, string>> = { '24h': 'Last 24 hours', '7d': 'Last 7 days', '30d': 'Last 30 days', '90d': 'Last 90 days', '1y': 'Last year' };
export const RANGE_MS: Readonly<Record<Range, number>> = { '24h': 86_400_000, '7d': 7 * 86_400_000, '30d': 30 * 86_400_000, '90d': 90 * 86_400_000, '1y': 365 * 86_400_000 };
export const DEFAULT_RANGE: Range = '30d';

/** A choice at the top of a dashboard (VAN-5072): resources of one Orrery blueprint, which every panel naming `$<id>` reads. */
export interface DashboardVar {
  readonly id: string;
  readonly title: string;
  readonly blueprint: string;
}

/** What a dashboard reads every panel over: its time range, and its choices. */
export interface DashboardFilters {
  readonly range?: Range;
  readonly vars?: readonly DashboardVar[];
}
