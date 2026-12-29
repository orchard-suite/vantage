// upstream: t3code sidebar.list@c2da1308b99c5ab66675a1eb1a61d2c2f2bb211c
/**
 * The conversation list's sections, from T3's thread list: pinned at the
 * top in the order the person placed them, then the rest under the day the
 * person last wrote, newest first unless they moved them, then two shelves that open and close:
 * snoozed, soonest to wake first, and settled, the most recently settled
 * first, a page at a time. A side chat shows beside its conversation, never
 * here. The conversation on screen stays in view on a closed shelf. Above
 * them all, the conversation that stands for today, where Sprout is the
 * person's chief of staff (VAN-5042 point 4). The hub settles an earlier
 * day's, which sits among the rest once its person brings it back.
 */
import type { ConversationSummary } from '../../../../hub/src/sprout/contract.ts';
import { dayOf, dayStart, shortDay } from '../../../../hub/src/day.ts';
import { effectiveSnoozed } from './snooze.ts';
import { activeAt, sortActive, sortPinned, sortSettled } from './sort.ts';

export const SETTLED_INITIAL_COUNT = 10;
export const SETTLED_PAGE_COUNT = 25;

export type ListSection = 'pinned' | 'active' | 'snoozed' | 'settled';

export function resolveListSection(input: { readonly snoozed: boolean; readonly settled: boolean; readonly pinned: boolean }): ListSection {
  if (input.snoozed) return 'snoozed';
  if (input.settled) return 'settled';
  if (input.pinned) return 'pinned';
  return 'active';
}

export function sectionOf(c: ConversationSummary, now: string): ListSection {
  return resolveListSection({ snoozed: effectiveSnoozed(c, { now }), settled: c.settledAt !== undefined, pinned: c.pinnedAt !== undefined });
}

/**
 * The conversation that stands for today: the one the person's first
 * message of the day made, or, until then, yesterday's while its turn is
 * still at work or waits on them, so a new day never cuts a turn in half.
 * None is the new chat whose first message makes today's.
 */
export function todayOf<T extends ConversationSummary>(list: readonly T[], day: string): T | undefined {
  const days = list.filter((c) => c.day !== undefined && !c.side);
  return days.find((c) => c.day === day) ?? days.filter((c) => c.day! < day && (c.state === 'working' || c.state === 'waiting')).sort((a, b) => b.day!.localeCompare(a.day!))[0];
}

export interface ListPartition<T> {
  /** The conversation that stands for today, above every section; none until the person's first message of the day makes it. */
  readonly today: T | undefined;
  readonly pinned: readonly T[];
  readonly active: readonly T[];
  readonly snoozed: readonly T[];
  readonly settled: readonly T[];
  /** Every listed conversation, in the order the sections show them. */
  readonly ordered: readonly T[];
  /** When the next snoozed conversation wakes, for a timer that redraws the list then. */
  readonly nextWakeAt: string | null;
}

const firstValidMs = (iso: string | undefined): number => {
  const ms = iso === undefined ? NaN : Date.parse(iso);
  return Number.isNaN(ms) ? 0 : ms;
};

export function partitionList<T extends ConversationSummary>(conversations: readonly T[], now: string): ListPartition<T> {
  const groups: Record<ListSection, T[]> = { pinned: [], active: [], snoozed: [], settled: [] };
  const today = todayOf(conversations, dayOf(now));
  for (const c of conversations) if (!c.side && c !== today) groups[sectionOf(c, now)].push(c);
  const pinned = sortPinned(groups.pinned);
  const active = sortActive(groups.active);
  const snoozed = [...groups.snoozed].sort((a, b) => firstValidMs(a.snoozedUntil) - firstValidMs(b.snoozedUntil));
  const settled = sortSettled(groups.settled);
  return { today, pinned, active, snoozed, settled, ordered: [...(today ? [today] : []), ...pinned, ...active, ...snoozed, ...settled], nextWakeAt: snoozed.find((c) => c.snoozedUntil !== undefined)?.snoozedUntil ?? null };
}

const dayName = (day: string, options: Intl.DateTimeFormatOptions): string => new Intl.DateTimeFormat('en-US', { ...options, timeZone: 'UTC' }).format(new Date(`${day}T00:00:00Z`));
const DAY_MS = 86_400_000;

/** A calendar day in full, as the row of a chief of staff's day says it: Sunday, December 27, with the year when it is not this one. */
export const longDay = (day: string, today: string = dayOf()): string => dayName(day, { weekday: 'long', month: 'long', day: 'numeric', ...(day.slice(0, 4) === today.slice(0, 4) ? {} : { year: 'numeric' }) });

/** A day over its conversations: Today, Yesterday, a weekday within the week, else its date. */
export function dayLabel(day: string, today: string): string {
  const ago = Math.round((Date.parse(today) - Date.parse(day)) / DAY_MS);
  return ago > 1 && ago < 7 ? dayName(day, { weekday: 'long' }) : shortDay(day, today);
}

export interface DayGroup<T> {
  readonly day: string;
  readonly label: string;
  readonly conversations: readonly T[];
  /** The instants the day's order runs between, newest first: a conversation dropped at either end stays in the day. */
  readonly from: number;
  readonly to: number;
}

/** The unpinned under the day each stands at, the newest day first. Today is there while it is empty when nothing else is, so a drop has a place to land. */
export function groupByDay<T extends ConversationSummary>(active: readonly T[], now: string): DayGroup<T>[] {
  const today = dayOf(now);
  const byDay = new Map<string, T[]>(active.length ? [] : [[today, []]]);
  for (const c of active) {
    const at = dayOf(activeAt(c));
    // A clock a little ahead of this one is still today.
    const day = at > today ? today : at;
    byDay.set(day, [...(byDay.get(day) ?? []), c]);
  }
  return [...byDay].map(([day, conversations]) => {
    const first = conversations[0];
    const start = +dayStart(Math.min(Date.parse(now), first ? activeAt(first) : Date.parse(now)));
    // Room is left at the top of today for the conversations written in later.
    const end = day === today ? Math.max(Date.parse(now), first ? activeAt(first) + 1 : 0) : +dayStart(start + 1.5 * DAY_MS);
    return { day, label: dayLabel(day, today), conversations, from: end, to: start };
  });
}

/** The settled under the day each was put away, in the order they stand, for the shelf. */
export function settledByDay<T extends ConversationSummary>(settled: readonly T[], today: string): readonly { readonly day: string; readonly label: string; readonly conversations: readonly T[] }[] {
  const byDay = new Map<string, T[]>();
  for (const c of settled) {
    const at = dayOf(c.settledAt ?? c.updatedAt);
    const day = at > today ? today : at;
    byDay.set(day, [...(byDay.get(day) ?? []), c]);
  }
  return [...byDay].map(([day, conversations]) => ({ day, label: dayLabel(day, today), conversations }));
}

export interface ShelvesInput<T> {
  readonly snoozed: readonly T[];
  readonly settled: readonly T[];
  readonly snoozedExpanded: boolean;
  readonly settledExpanded: boolean;
  /** The conversation on screen, when it sits on a shelf. */
  readonly shown: string | null;
  readonly settledLimit: number;
}

export interface Shelves<T> {
  readonly visibleSnoozed: readonly T[];
  readonly visibleSettled: readonly T[];
  readonly hiddenSettledCount: number;
}

/** What each shelf shows: all it holds, a page of the settled, or, closed, only the conversation on screen. */
export function deriveShelves<T extends { readonly id: string }>(input: ShelvesInput<T>): Shelves<T> {
  const onlyShown = (list: readonly T[]): readonly T[] => list.filter((c) => c.id === input.shown);
  const paged = input.settled.slice(0, input.settledLimit);
  const shownBeyond = input.settled.find((c, i) => i >= input.settledLimit && c.id === input.shown);
  const settledPage = shownBeyond ? [...paged, shownBeyond] : paged;
  return {
    visibleSnoozed: input.snoozedExpanded ? input.snoozed : onlyShown(input.snoozed),
    visibleSettled: input.settledExpanded ? settledPage : onlyShown(input.settled),
    hiddenSettledCount: input.settledExpanded ? Math.max(0, input.settled.length - settledPage.length) : 0,
  };
}

/** The conversation to show after the one on screen leaves the list: the next below it, else the one above, else none. */
export function adjacentAfterRemoval<T extends { readonly id: string }>(ordered: readonly T[], removed: ReadonlySet<string>, shown: string | null): string | null {
  if (shown === null || !removed.has(shown)) return shown;
  const at = ordered.findIndex((c) => c.id === shown);
  if (at === -1) return null;
  for (let i = at + 1; i < ordered.length; i++) if (!removed.has(ordered[i]!.id)) return ordered[i]!.id;
  for (let i = at - 1; i >= 0; i--) if (!removed.has(ordered[i]!.id)) return ordered[i]!.id;
  return null;
}

/** The conversation before or after the one on screen; with none on screen, the last or the first. No wrap at either end. */
export function resolveAdjacentThreadId<T>(input: { readonly threadIds: readonly T[]; readonly currentThreadId: T | null; readonly direction: 'previous' | 'next' }): T | null {
  const { currentThreadId, direction, threadIds } = input;
  if (threadIds.length === 0) return null;
  if (currentThreadId === null) return direction === 'previous' ? (threadIds.at(-1) ?? null) : (threadIds[0] ?? null);
  const currentIndex = threadIds.indexOf(currentThreadId);
  if (currentIndex === -1) return null;
  if (direction === 'previous') return currentIndex > 0 ? (threadIds[currentIndex - 1] ?? null) : null;
  return currentIndex < threadIds.length - 1 ? (threadIds[currentIndex + 1] ?? null) : null;
}
