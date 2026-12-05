/**
 * Money and months as a person reads them, for the hub's pages and the app
 * alike: it imports nothing.
 */
export interface Money {
  readonly currency: string;
  readonly amount: number;
}

const MONTH_NAMES = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** A YYYY-MM as its short month name, with its year when `year` is set. */
export const monthName = (key: string, year = false): string => `${MONTH_NAMES[Number(key.slice(5, 7)) - 1] ?? key}${year ? ` ${key.slice(0, 4)}` : ''}`;

export function money(m: Money): string {
  try {
    return new Intl.NumberFormat('en-US', { style: 'currency', currency: m.currency, maximumFractionDigits: m.amount < 100 ? 2 : 0 }).format(m.amount);
  } catch {
    return `${m.amount.toFixed(2)} ${m.currency}`;
  }
}
