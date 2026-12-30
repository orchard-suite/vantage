// upstream: t3code sidebar.select@c2da1308b99c5ab66675a1eb1a61d2c2f2bb211c
/**
 * Dragging a conversation in the list, from T3's sidebar drop: among the
 * pins it takes the key between its new neighbors, so the move writes that
 * one conversation; into the pins it pins, onto the settled shelf it
 * settles, and onto the spaces it comes back from wherever it was. Its place
 * there is its own space's to give, so a drop among the spaces places
 * nothing. A snoozed shelf takes no drop: a snooze needs a time.
 */
import type { ChatMark, ConversationChange, ConversationSummary } from '../../../../hub/src/sprout/contract.ts';
import type { ListSection } from './sections.ts';
import { planPinnedReorder } from './sort.ts';

export type DropSection = 'pinned' | 'active' | 'settled';

type Assignment = { readonly id: string; readonly orderKey: string };

export type DropPlan =
  | { readonly kind: 'none' }
  | { readonly kind: 'settle' }
  | { readonly kind: 'reorder-pinned'; readonly assignments: readonly Assignment[] }
  | { readonly kind: 'pin'; readonly orderKey: string | undefined; readonly extraAssignments: readonly Assignment[] }
  | { readonly kind: 'bring-back'; readonly from: Exclude<ListSection, 'active'> };

/** Whether a drop from one section onto another changes anything, so the target says so only then. */
export const takesDrop = (from: ListSection, to: DropSection): boolean => to === 'pinned' || from !== to;

/** `order` with `moved` taken out and put back at `index` of what is left. */
export function insertAt(order: readonly string[], moved: string, index: number): string[] {
  const rest = order.filter((id) => id !== moved);
  const at = Math.max(0, Math.min(index, rest.length));
  return [...rest.slice(0, at), moved, ...rest.slice(at)];
}

export function planDrop(input: {
  readonly moved: string;
  readonly from: ListSection;
  readonly to: DropSection;
  /** Where among the pins it lands, once it is taken out of them. */
  readonly index: number;
  readonly pinnedOrder: readonly string[];
  readonly pinnedKeys: ReadonlyMap<string, string | undefined>;
}): DropPlan {
  const { moved, from, to, index, pinnedOrder, pinnedKeys } = input;
  if (to === 'settled') return from === 'settled' ? { kind: 'none' } : { kind: 'settle' };
  if (to === 'active') return from === 'active' ? { kind: 'none' } : { kind: 'bring-back', from };
  const order = insertAt(pinnedOrder, moved, index);
  if (from === 'pinned' && order.every((id, i) => id === pinnedOrder[i])) return { kind: 'none' };
  const assignments = planPinnedReorder({ orderedIds: order, keysById: pinnedKeys, movedId: moved, writableIds: new Set(order) });
  if (from === 'pinned') return { kind: 'reorder-pinned', assignments };
  return { kind: 'pin', orderKey: assignments.find((a) => a.id === moved)?.orderKey, extraAssignments: assignments.filter((a) => a.id !== moved) };
}

/** The changes a drop sends the hub, one for each conversation it moves. */
export function dropChanges(plan: DropPlan, moved: string): ReadonlyArray<{ readonly id: string; readonly change: ConversationChange }> {
  switch (plan.kind) {
    case 'none':
      return [];
    case 'settle':
      return [{ id: moved, change: { settled: true, pinned: false, snoozedUntil: null } }];
    case 'reorder-pinned':
      return plan.assignments.map((a) => ({ id: a.id, change: { pinKey: a.orderKey } }));
    case 'pin':
      return [{ id: moved, change: { pinned: true, settled: false, snoozedUntil: null, ...(plan.orderKey !== undefined ? { pinKey: plan.orderKey } : {}) } }, ...plan.extraAssignments.map((a) => ({ id: a.id, change: { pinKey: a.orderKey } }))];
    case 'bring-back':
      return [{ id: moved, change: plan.from === 'pinned' ? { pinned: false } : plan.from === 'settled' ? { settled: false } : { snoozedUntil: null } }];
  }
}

/** A mark with one of its facts gone, until the hub reads it again. */
function without(mark: ChatMark, gone: 'stand' | 'goesAt'): ChatMark {
  const { [gone]: _, ...rest } = mark;
  return rest;
}

/** A conversation as a change leaves it, shown at once while the hub writes it. */
export function applyChange<T extends ConversationSummary>(c: T, change: ConversationChange, now: string, nameOf: (slug: string) => string = (slug) => slug): T {
  const next: Record<string, unknown> = { ...(c as ConversationSummary) };
  const drop = (...keys: string[]) => keys.forEach((k) => delete next[k]);
  if (change.title !== undefined) next['title'] = change.title;
  if (change.pinned === true) next['pinnedAt'] = c.pinnedAt ?? now;
  if (change.pinned === false) drop('pinnedAt', 'pinKey');
  if (change.pinKey !== undefined) next['pinKey'] = change.pinKey;
  if (change.settled === true) {
    next['settledAt'] = now;
    drop('settledWhy');
    // Put away, its row no longer says what it waits for.
    if (c.mark?.stand) next['mark'] = without(c.mark, 'stand');
    drop('work');
  }
  if (change.settled === false && c.settledAt !== undefined) {
    drop('settledAt', 'settledWhy');
    next['unsettledAt'] = now;
    if (c.mark?.goesAt) next['mark'] = without(c.mark, 'goesAt');
  }
  if (change.space === null) drop('space');
  else if (change.space !== undefined) next['space'] = { slug: change.space, name: nameOf(change.space), kept: true };
  if (change.snoozedUntil === null) drop('snoozedUntil', 'snoozedAt');
  else if (change.snoozedUntil !== undefined) Object.assign(next, { snoozedUntil: change.snoozedUntil, snoozedAt: now });
  if (change.visited === 'now') next['visitedAt'] = now;
  if (change.visited === 'unread') {
    if (c.endedAt === undefined) drop('visitedAt');
    else next['visitedAt'] = new Date(Date.parse(c.endedAt) - 1).toISOString();
  }
  return next as T;
}
