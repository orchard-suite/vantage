// upstream: t3code sidebar.list@c2da1308b99c5ab66675a1eb1a61d2c2f2bb211c
/**
 * The conversation list's sections, from T3's thread list: pinned at the
 * top in the order the person placed them, then the rest, newest first
 * unless the person moved them, then two shelves that open and close:
 * snoozed, soonest to wake first, and settled, the most recently settled
 * first, a page at a time. A side chat shows beside its conversation, never
 * here. The conversation on screen stays in view on a closed shelf. Above
 * them all, today's conversation, where Sprout is the person's chief of
 * staff (VAN-5042 point 4); an earlier day's sits among the rest.
 */
import type { ConversationSummary } from '../../../../hub/src/sprout/contract.ts';
import { dayOf } from '../../../../hub/src/day.ts';
import { effectiveSnoozed } from './snooze.ts';
import { sortActive, sortPinned, sortSettled } from './sort.ts';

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

export interface ListPartition<T> {
  /** Today's conversation, pinned above every section, once the person's first message of the day made it. */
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
  const day = dayOf(now);
  const today = conversations.find((c) => c.day === day && !c.side);
  for (const c of conversations) if (!c.side && c !== today) groups[sectionOf(c, now)].push(c);
  const pinned = sortPinned(groups.pinned);
  const active = sortActive(groups.active);
  const snoozed = [...groups.snoozed].sort((a, b) => firstValidMs(a.snoozedUntil) - firstValidMs(b.snoozedUntil));
  const settled = sortSettled(groups.settled);
  return { today, pinned, active, snoozed, settled, ordered: [...(today ? [today] : []), ...pinned, ...active, ...snoozed, ...settled], nextWakeAt: snoozed.find((c) => c.snoozedUntil !== undefined)?.snoozedUntil ?? null };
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
