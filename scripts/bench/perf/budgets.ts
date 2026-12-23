/**
 * The time budget of every surface: the bar (VAN-0021), p99 under 1 s with
 * 200 people at once, beside the character budgets of VAN-0002. A
 * surface's own budget may only be lower, and raising one is a decision
 * recorded in VAN-0012. A surface's trips, the database's own time, and
 * Vantage's own time have their budgets beside the trips' test, in
 * `packages/hub/src/web/surface-budgets.ts`, and the run judges them too.
 */
export type Budget = { readonly p99: number };

export const BAR: Budget = { p99: 1000 };

/** A surface's own budget, lower than the bar, where one is set. */
const OWN: Readonly<Record<string, Budget>> = {};

export const budgetOf = (surface: string): Budget => OWN[surface] ?? BAR;
