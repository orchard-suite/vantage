// upstream: t3code apps/web/src/advanceToNextThread.ts@c2da1308b99c5ab66675a1eb1a61d2c2f2bb211c
// upstream: t3code apps/web/src/settleAndAdvance.ts@c2da1308b99c5ab66675a1eb1a61d2c2f2bb211c
/**
 * The list's order, for the chat: a send that moves on reads the next
 * conversation from the list on screen, and a settle from the keyboard
 * settles and moves on as the list's own settle does. With no list on the
 * page, a send stays and a settle settles in place.
 */

/** Snapshots the conversation after `id` in the list; the returned function opens it. */
type PlanAdvanceToNext = (id: string) => () => void;
type SettleAndAdvance = (id: string) => void;

let registeredPlanner: PlanAdvanceToNext | null = null;
let registeredSettle: SettleAndAdvance | null = null;

export function registerAdvanceToNext(planner: PlanAdvanceToNext): () => void {
  registeredPlanner = planner;
  return () => {
    if (registeredPlanner === planner) registeredPlanner = null;
  };
}

/** None means no list is on the page to give the order. */
export function planAdvanceToNext(id: string): (() => void) | null {
  return registeredPlanner?.(id) ?? null;
}

export function registerSettleAndAdvance(handler: SettleAndAdvance): () => void {
  registeredSettle = handler;
  return () => {
    if (registeredSettle === handler) registeredSettle = null;
  };
}

/** False means no list is on the page; settle in place. */
export function settleAndAdvance(id: string): boolean {
  if (!registeredSettle) return false;
  registeredSettle(id);
  return true;
}
