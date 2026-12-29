// upstream: t3code sidebar.select@c2da1308b99c5ab66675a1eb1a61d2c2f2bb211c
/**
 * Dragging a conversation in the list, from T3's sidebar drop: among the
 * pins or the rest it takes the key between its new neighbors, so the move
 * writes that one conversation; into the pins it pins, out of them it
 * unpins, onto the settled shelf it settles, and out of the settled or the
 * snoozed it comes back. Among the unpinned a drop lands in one day: the
 * order it is given is that day's, between the day's own ends. A snoozed shelf takes no drop: a snooze needs a time.
 */
import type { ChatMark, ConversationChange, ConversationSummary } from '../../../../hub/src/sprout/contract.ts';
import type { DayGroup, ListSection } from './sections.ts';
import { activeOrderKeyAt, activeSortKey, planPinnedReorder } from './sort.ts';

export type DropSection = 'pinned' | 'active' | 'settled';

export type DropVerb = 'pin' | 'unpin' | 'settle' | 'unsettle' | 'wake';

type Assignment = { readonly id: string; readonly orderKey: string };

export type DropPlan =
  | { readonly kind: 'none' }
  | { readonly kind: 'settle' }
  | { readonly kind: 'reorder-pinned'; readonly assignments: readonly Assignment[] }
  | { readonly kind: 'pin'; readonly orderKey: string | undefined; readonly extraAssignments: readonly Assignment[] }
  | { readonly kind: 'move-active'; readonly assignments: readonly Assignment[]; readonly unpin: boolean; readonly unsettle: boolean; readonly unsnooze: boolean };

/** What a drop from one section to another does, for the words the drop target shows; none within a section. */
export function resolveDropVerb(from: ListSection, to: ListSection | null): DropVerb | null {
  if (to === null || to === from || to === 'snoozed') return null;
  if (to === 'pinned') return 'pin';
  if (to === 'settled') return 'settle';
  if (from === 'pinned') return 'unpin';
  if (from === 'settled') return 'unsettle';
  return 'wake';
}

/** `order` with `moved` taken out and put back at `index` of what is left. */
export function insertAt(order: readonly string[], moved: string, index: number): string[] {
  const rest = order.filter((id) => id !== moved);
  const at = Math.max(0, Math.min(index, rest.length));
  return [...rest.slice(0, at), moved, ...rest.slice(at)];
}

const same = (a: readonly string[], b: readonly string[]): boolean => a.length === b.length && a.every((id, i) => id === b[i]);

/** What stands for a day's two ends in its order: never a conversation, so never written. */
const DAY_TOP = 'day:top';
const DAY_END = 'day:end';

/** A drop at `index` of a day's conversations, as `planDrop` reads the unpinned: the day's order between its ends, each row by the key it stands at. */
export function dayDrop(group: DayGroup<ConversationSummary>, moved: string, index: number): { readonly order: string[]; readonly activeOrder: string[]; readonly activeKeys: Map<string, string> } {
  const ids = group.conversations.map((c) => c.id);
  return {
    order: [DAY_TOP, ...insertAt(ids, moved, index), DAY_END],
    activeOrder: [DAY_TOP, ...ids, DAY_END],
    activeKeys: new Map([[DAY_TOP, activeOrderKeyAt(group.from)], ...group.conversations.map((c) => [c.id, activeSortKey(c)] as const), [DAY_END, activeOrderKeyAt(group.to)]]),
  };
}

export function planDrop(input: {
  readonly moved: string;
  readonly from: ListSection;
  readonly to: DropSection;
  /** The target section's order once the drop lands, the moved conversation in it. */
  readonly order: readonly string[];
  readonly pinnedOrder: readonly string[];
  readonly pinnedKeys: ReadonlyMap<string, string | undefined>;
  readonly activeOrder: readonly string[];
  readonly activeKeys: ReadonlyMap<string, string | undefined>;
}): DropPlan {
  const { moved, from, to, order } = input;
  const arrange = (keys: ReadonlyMap<string, string | undefined>) => {
    const rows = new Set(order.filter((id) => id !== DAY_TOP && id !== DAY_END));
    return planPinnedReorder({ orderedIds: order, keysById: keys, movedId: moved, writableIds: rows }).filter((a) => rows.has(a.id));
  };
  switch (to) {
    case 'settled':
      return from === 'settled' ? { kind: 'none' } : { kind: 'settle' };
    case 'active': {
      if (from === 'active' && same(order, input.activeOrder)) return { kind: 'none' };
      const assignments = arrange(input.activeKeys);
      return { kind: 'move-active', assignments, unpin: from === 'pinned', unsettle: from === 'settled', unsnooze: from === 'snoozed' };
    }
    case 'pinned': {
      if (from === 'pinned' && same(order, input.pinnedOrder)) return { kind: 'none' };
      const assignments = arrange(input.pinnedKeys);
      if (from === 'pinned') return assignments.length === 0 ? { kind: 'none' } : { kind: 'reorder-pinned', assignments };
      return { kind: 'pin', orderKey: assignments.find((a) => a.id === moved)?.orderKey, extraAssignments: assignments.filter((a) => a.id !== moved) };
    }
  }
}

/** The changes a drop sends the hub, one for each conversation it moves. */
export function dropChanges(plan: DropPlan, moved: string): ReadonlyArray<{ readonly id: string; readonly change: ConversationChange }> {
  switch (plan.kind) {
    case 'none':
      return [];
    case 'settle':
      return [{ id: moved, change: { settled: true, pinned: false, activeKey: null, snoozedUntil: null } }];
    case 'reorder-pinned':
      return plan.assignments.map((a) => ({ id: a.id, change: { pinKey: a.orderKey } }));
    case 'pin':
      return [{ id: moved, change: { pinned: true, settled: false, snoozedUntil: null, ...(plan.orderKey !== undefined ? { pinKey: plan.orderKey } : {}) } }, ...plan.extraAssignments.map((a) => ({ id: a.id, change: { pinKey: a.orderKey } }))];
    case 'move-active': {
      const own = plan.assignments.find((a) => a.id === moved);
      const leaving = { ...(plan.unpin ? { pinned: false } : {}), ...(plan.unsettle ? { settled: false } : {}), ...(plan.unsnooze ? { snoozedUntil: null } : {}) };
      return [{ id: moved, change: { ...leaving, ...(own ? { activeKey: own.orderKey } : {}) } }, ...plan.assignments.filter((a) => a.id !== moved).map((a) => ({ id: a.id, change: { activeKey: a.orderKey } }))];
    }
  }
}

/** A mark with one of its facts gone, until the hub reads it again. */
function without(mark: ChatMark, gone: 'stand' | 'goesAt'): ChatMark {
  const { [gone]: _, ...rest } = mark;
  return rest;
}

/** A conversation as a change leaves it, shown at once while the hub writes it. */
export function applyChange<T extends ConversationSummary>(c: T, change: ConversationChange, now: string): T {
  const next: Record<string, unknown> = { ...(c as ConversationSummary) };
  const drop = (...keys: string[]) => keys.forEach((k) => delete next[k]);
  if (change.title !== undefined) next['title'] = change.title;
  if (change.pinned === true) next['pinnedAt'] = c.pinnedAt ?? now;
  if (change.pinned === false) drop('pinnedAt', 'pinKey');
  if (change.pinKey !== undefined) next['pinKey'] = change.pinKey;
  if (change.activeKey === null) drop('activeKey');
  else if (change.activeKey !== undefined) next['activeKey'] = change.activeKey;
  if (change.settled === true) {
    next['settledAt'] = now;
    drop('settledWhy');
    // Put away, its row no longer says what it waits for.
    if (c.mark?.stand) next['mark'] = without(c.mark, 'stand');
  }
  if (change.settled === false && c.settledAt !== undefined) {
    drop('settledAt', 'settledWhy');
    next['unsettledAt'] = now;
    if (c.mark?.goesAt) next['mark'] = without(c.mark, 'goesAt');
  }
  if (change.snoozedUntil === null) drop('snoozedUntil', 'snoozedAt');
  else if (change.snoozedUntil !== undefined) Object.assign(next, { snoozedUntil: change.snoozedUntil, snoozedAt: now });
  if (change.visited === 'now') next['visitedAt'] = now;
  if (change.visited === 'unread') {
    if (c.endedAt === undefined) drop('visitedAt');
    else next['visitedAt'] = new Date(Date.parse(c.endedAt) - 1).toISOString();
  }
  return next as T;
}
