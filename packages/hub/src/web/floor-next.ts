/**
 * Up next on the day of runs: each piece of started work that waits for
 * other work or for a free builder, on a line of its own under the
 * builders at work, with a bar where it is likely to start, as long as work
 * of its size takes. A start nobody can say has a bar that fades out from
 * now and says so. Under them, a plan nobody started that holds work a
 * builder is at says how much more it holds.
 */
import { userWho, type Who } from '../auth/address.ts';
import { dayOf, dayText, minuteText } from '../day.ts';
import type { NextItem, NextRead } from '../floor/next.ts';
import { itemHref } from './item-href.ts';

/** One piece of work that comes next, on its line. */
export interface NextRow {
  readonly key: string;
  readonly title: string;
  readonly href: string;
  /** Who started it: the face on its line. */
  readonly person: Who;
  /** Why it is not at work: "after SW-6", or "next free builder". */
  readonly tag: string;
  /** All the work it waits on that the reader may see, by key: each has a wire to it when the line is pointed at. */
  readonly waits: readonly string[];
  /** Its bar, as shares of the day; none when it starts after the day ends. */
  readonly bar?: { readonly from: number; readonly to: number };
  /** When it is likely to start; none when nobody can say, and the bar fades out. */
  readonly when?: string;
  /** Its size and how long that takes, or why nobody can say when it starts. */
  readonly tip: string;
  /** The reader may start it now, and whether that goes past what it waits on. */
  readonly start?: 'past' | 'line';
}

/** A plan nobody started: what more it holds. */
export interface NextPlan {
  readonly title: string;
  readonly href: string;
  readonly says: string;
}

export interface DayNext {
  readonly rows: readonly NextRow[];
  readonly plans: readonly NextPlan[];
}

const MINUTE = 60_000;
/** A start nobody can say draws its bar just right of now, so the two never touch. */
const PAST_NOW = 4 * MINUTE;
/** How long a bar with no usual time draws. */
const UNKNOWN = 30 * MINUTE;

function tipOf(r: NextItem): string {
  const usual = r.minutes === undefined ? undefined : `usually ${Math.max(1, Math.round(r.minutes))} min`;
  if (r.start !== undefined) return r.size && usual ? `Size ${r.size}, ${usual}` : r.size ? `Size ${r.size}, not measured yet` : 'No size yet';
  if (!r.after) return 'Nobody can say when a builder is free, so it has no time yet';
  const on = r.after.name ?? 'The work it waits on';
  const why = { late: 'is past its usual time', unmeasured: 'has no usual time yet', line: 'has no time yet itself', idle: 'is not started' }[r.after.open ?? 'late'];
  return `${on} ${why}, so nobody can say when this starts`;
}

/** What comes next, on a day that ends at `t1`; `share` places an instant on it, and `plan` is a plan's page on Orchestrate. */
export function dayNext(next: NextRead, day: { readonly t1: number; readonly share: (at: number) => number }, now: number, plan: (key: string) => string): DayNext | undefined {
  if (!next.items.length && !next.drafts.length) return undefined;
  const rows = next.items.map((r): NextRow => {
    const from = r.start ?? now + PAST_NOW;
    const later = r.start !== undefined && r.start >= day.t1;
    return {
      key: r.key,
      title: r.title,
      href: itemHref(r.workspace, r.key),
      person: userWho(r.person.id, r.person.name),
      tag: r.after ? `after ${r.after.name ?? 'other work'}` : 'next free builder',
      waits: r.waits,
      ...(later ? {} : { bar: { from: day.share(from), to: day.share(from + (r.minutes === undefined ? UNKNOWN : r.minutes * MINUTE)) } }),
      ...(r.start === undefined ? {} : { when: `${later ? `${dayText(dayOf(r.start))}, ` : ''}${minuteText(r.start)}` }),
      tip: tipOf(r),
      ...(r.starts ? { start: r.after ? ('past' as const) : ('line' as const) } : {}),
    };
  });
  const plans = next.drafts.map((d): NextPlan => ({ title: d.title, href: plan(d.key), says: `has ${d.more} more. ${d.more === 1 ? 'It starts' : 'They start'} only when ${d.yours ? 'you start the plan' : 'the plan starts'}.` }));
  return { rows, plans };
}
