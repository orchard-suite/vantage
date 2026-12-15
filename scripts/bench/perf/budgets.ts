/**
 * The time budgets of every surface (VAN-0012), beside the character
 * budgets of VAN-0002: the bar is the default, a surface's own budget
 * may only be lower, and raising one is a decision recorded in VAN-0012.
 */
export const BAR = { p95: 1000, p99: 2500 } as const;

/** A surface's own budget, lower than the bar, where one is set. */
const OWN: Readonly<Record<string, { readonly p95: number; readonly p99: number }>> = {};

export const budgetOf = (surface: string): { readonly p95: number; readonly p99: number } => OWN[surface] ?? BAR;
