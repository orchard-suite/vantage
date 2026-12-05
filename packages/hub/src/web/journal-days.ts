/**
 * The Journal's calendar words (VAN-3083), pure so the app draws them: the
 * day before and after, the month before and after, a day's long name, the
 * cells of a month whose weeks start on the reader's first day, and a link
 * on the tab.
 */

export const MONTH = /^\d{4}-\d{2}$/;

/** The day `days` from `day`, both YYYY-MM-DD. */
export const shiftDay = (day: string, days: number): string => new Date(Date.parse(`${day}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);

/** The month `by` from `month`, both YYYY-MM. */
export function shiftMonth(month: string, by: number): string {
  const d = new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)) - 1 + by, 1));
  return d.toISOString().slice(0, 7);
}

/** A day as people say it: Friday, December 5, 2026. */
export const longDay = (day: string): string => new Date(`${day}T12:00:00Z`).toLocaleDateString('en-US', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric', timeZone: 'UTC' });

/** A month as people say it: December 2026. */
export const longMonth = (month: string): string => new Date(`${month}-01T00:00:00Z`).toLocaleDateString('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' });

/** The month's weekday heads and its cells, blank ones first so day 1 sits under its weekday. */
export function monthCells(month: string, sunday: boolean): { readonly heads: readonly string[]; readonly cells: readonly (string | null)[] } {
  const first = new Date(`${month}-01T00:00:00Z`);
  const lead = sunday ? first.getUTCDay() : (first.getUTCDay() + 6) % 7;
  const length = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0)).getUTCDate();
  const days = Array.from({ length }, (_, i) => `${month}-${String(i + 1).padStart(2, '0')}`);
  const heads = sunday ? ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'] : ['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su'];
  return { heads, cells: [...Array.from({ length: lead }, () => null), ...days] };
}

/** A link on a space's Journal tab. */
export const journalHref = (slug: string, params: Readonly<Record<string, string>> = {}): string => `/w/${encodeURIComponent(slug)}?${new URLSearchParams({ tab: 'journal', ...params }).toString()}`;
