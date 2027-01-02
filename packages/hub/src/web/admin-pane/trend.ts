/**
 * How a tool has been doing, a day at a time (VAN-3225): its calls and its
 * failures over the last two weeks, whether it still gives trouble, and the
 * words for that. One count over a month says a tool mended last week is
 * broken; the days say it is not. Pure, so a person's page, the Control
 * room, and its text agree.
 */

/** How many days a trend covers, today included. */
export const TREND_DAYS = 14;
const TODAY = TREND_DAYS - 1;
/** A failure from before this many days back is no longer trouble now: today and the three before it, so a Friday's still shows on a Monday. */
const RECENT = 4;
/** Up to this share of the recent calls fails for a tool that works. */
const SHARE = 0.05;

/** One day a tool was called: which of the days, the last one today; how many calls; and how many failed. */
export type TrendDay = readonly [day: number, calls: number, failed: number];
/** The days a tool was called, in order. A day nobody called it is not here. */
export type Trend = readonly TrendDay[];

const of = (t: Trend, i: 1 | 2): number => t.reduce((n, d) => n + d[i], 0);
export const callsIn = (t: Trend): number => of(t, 1);
export const failedIn = (t: Trend): number => of(t, 2);

/** Some trends as one. */
export function together(all: readonly Trend[]): Trend {
  const by = new Map<number, [number, number]>();
  for (const [day, n, f] of all.flat()) {
    const at = by.get(day) ?? [0, 0];
    by.set(day, [at[0] + n, at[1] + f]);
  }
  return [...by].sort((a, b) => a[0] - b[0]).map(([day, [n, f]]) => [day, n, f] as const);
}

/** Each day it worked every time since it last failed. */
const since = (t: Trend): Trend => t.slice(t.findLastIndex((d) => d[2] > 0) + 1);

/** It failed lately, more than now and then, and no whole day of use has gone well since. */
export function inTrouble(t: Trend | undefined): boolean {
  const lately = (t ?? []).filter(([day]) => day > TODAY - RECENT);
  const failed = failedIn(lately);
  return failed > 0 && failed / callsIn(lately) > SHARE && !since(t!).some(([day]) => day < TODAY);
}

/** How it stands now, in words; `days` names each of the days. */
export function standSays(t: Trend | undefined, days: readonly string[]): string {
  if (!t?.length) return 'Not used in chats';
  if (!failedIn(t)) return 'Works';
  const lately = t.filter(([day]) => day > TODAY - RECENT);
  if (inTrouble(t)) return failedIn(lately) === callsIn(lately) ? 'Fails each time' : 'Comes and goes';
  const well = since(t)[0];
  if (well) return well[0] === TODAY ? 'Works again today' : `Worked since ${days[well[0]] ?? 'then'}`;
  if (lately.length) return 'Fails now and then';
  return `Failed ${failedIn(t) === callsIn(t) ? 'each time' : 'at times'}, last used ${days[t.at(-1)![0]] ?? 'before'}`;
}

/** One day, as its bar says it. */
export const daySays = (day: string, n: number, failed: number): string => `${day}: ${n ? `${failed.toLocaleString('en-US')} of ${n.toLocaleString('en-US')} ${n === 1 ? 'call' : 'calls'} failed` : 'not used'}`;
