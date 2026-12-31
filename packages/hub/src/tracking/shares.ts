/**
 * A parent's share for each team (VAN-3050): how much of the work each is
 * meant to do, in percent, by its scope. It is a plan and never a state:
 * nothing moves, starts, or stops on it. It lives on the item's `allocated`
 * events, and what each team spent is read beside it (team-shares.ts).
 */
import type { EventData } from './state.ts';

export type Shares = Readonly<Record<string, number>>;

const order = (s: Shares): [string, number][] => Object.entries(s).sort(([a, x], [b, y]) => y - x || (a < b ? -1 : 1));

/** Shares with the largest first, as every text shows them. */
export const sharesInOrder = (s: Shares): Record<string, number> => Object.fromEntries(order(s));

/** The event a change of shares makes, or none when they are the same. */
export function sharesEvent(before: Shares, after: Shares): Extract<EventData, { type: 'allocated' }> | undefined {
  return JSON.stringify(order(before)) === JSON.stringify(order(after)) ? undefined : { type: 'allocated', shares: sharesInOrder(after) };
}

/** What a change of shares did, for a history line. */
export const sharesText = (s: Shares): string => (Object.keys(s).length ? `split it between teams: ${order(s).map(([scope, n]) => `${scope} ${n}%`).join(', ')}` : "took the teams' shares off");
