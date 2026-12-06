/**
 * What the revise section says about the reader's limits: what stops them
 * now, the warning once a limit is 80% spent, and the plain line of what
 * they have spent. Limits are counted in money. The hub's limits are the
 * ones that count; this only says them.
 */
import type { Allowance } from './hub.ts';

/** Share of a limit past which the reader is warned. */
const WARN_AT = 0.8;

export interface AllowanceNote {
  /** Why a revision cannot start now; undefined when it can. */
  readonly stop?: string;
  /** A limit that is nearly spent. */
  readonly warn?: string;
  /** What the reader has spent today and this month. */
  readonly line: string;
}

export function tokens(n: number): string {
  return n >= 1_000_000 ? `${+(n / 1_000_000).toFixed(1)}M` : n >= 1000 ? `${+(n / 1000).toFixed(1)}k` : String(n);
}

/** US dollars as a person reads them: `$4.20`, and `$0.004` for less than a cent. */
export function money(n: number): string {
  if (n > 0 && n < 0.01) return `$${n.toFixed(3)}`;
  return `$${n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

export function allowanceNote(a: Allowance): AllowanceNote {
  const line = `${money(a.today)}${a.daily !== null ? ` of ${money(a.daily)}` : ''} spent today, ${money(a.month)}${a.monthly !== null ? ` of ${money(a.monthly)}` : ''} this month.`;
  if (a.blocked) return { stop: 'An admin turned the model off for you.', line };
  const limits = [
    { used: a.orgMonth, cap: a.orgMonthly, stop: `The organization has reached this month's limit for the model. It resets on the first of the month (${a.timeZone}).`, warn: (p: number) => `The organization has spent ${p}% of this month's limit for the model.` },
    { used: a.month, cap: a.monthly, stop: `You have reached this month's limit. It resets on the first of the month (${a.timeZone}).`, warn: (p: number) => `You have spent ${p}% of this month's limit.` },
    { used: a.today, cap: a.daily, stop: `You have reached today's limit. It resets at midnight (${a.timeZone}).`, warn: (p: number) => `You have spent ${p}% of today's limit.` },
  ];
  const spent = limits.find((l) => l.cap !== null && l.used >= l.cap);
  if (spent) return { stop: spent.stop, line };
  const near = limits.filter((l) => l.cap !== null && l.used >= l.cap * WARN_AT).sort((x, y) => y.used / y.cap! - x.used / x.cap!)[0];
  return near ? { warn: near.warn(Math.floor((near.used / near.cap!) * 100)), line } : { line };
}

/** The allowance after a revision spent `usd` more dollars. */
export function spend(a: Allowance, usd: number): Allowance {
  return { ...a, today: a.today + usd, month: a.month + usd, orgMonth: a.orgMonth + usd };
}
