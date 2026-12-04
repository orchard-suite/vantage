/**
 * An install's budget (VAN-3119): what its runs may spend, in US dollars,
 * over a rolling window that ends now, as `per` whole days or hours. The
 * runtime reads it back and holds its runs to the same window.
 */
import { z } from 'zod';

export interface InstallBudget {
  readonly amount: number;
  /** The window: `<n>d` or `<n>h`. */
  readonly per: string;
}

/** The longest window: the meter reads the catalog's runs back further than this. */
export const MAX_WINDOW_DAYS = 90;

const HOUR_MS = 3_600_000;
const PER = /^([1-9]\d{0,3})([dh])$/;

/** A window's length in milliseconds, or undefined when it is not `<n>d` or `<n>h` within the longest. */
export function windowMs(per: string): number | undefined {
  const m = PER.exec(per);
  if (!m) return undefined;
  const ms = Number(m[1]) * (m[2] === 'd' ? 24 : 1) * HOUR_MS;
  return ms <= MAX_WINDOW_DAYS * 24 * HOUR_MS ? ms : undefined;
}

export const BudgetSchema = z
  .object({
    amount: z.number().min(0).max(1_000_000),
    per: z.string().refine((s) => windowMs(s) !== undefined, `per is a window of whole days or hours, such as 7d or 36h, at most ${MAX_WINDOW_DAYS}d`),
  })
  .strict();

/** When the window that ends at `now` began. */
export const windowStart = (b: InstallBudget, now: Date): Date => new Date(now.getTime() - windowMs(b.per)!);

/** A budget in words: `$100.00 per 7d`. */
export const budgetText = (b: InstallBudget): string => `$${b.amount.toFixed(2)} per ${b.per}`;
