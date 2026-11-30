/**
 * Claim renewals, folded (VAN-3074). A bridge renews its claims every few
 * minutes, so an item worked for an hour holds a dozen renewals. A read
 * shows one line per claim instead: the claim, how many times it was
 * renewed, and the end the last renewal set. Renewals stay in the log; only
 * the reads fold them.
 */

/** The renewals a claim gathered before the item's next claim. */
export interface Renewals {
  readonly n: number;
  readonly until: string | null;
}

/**
 * A select column that folds the renewals after a claimed event `e`, up to
 * the item's next claim, as `{ n, until }`; null for any other event.
 */
export const RENEWALS_SQL = (e: string): string =>
  `case when ${e}.type = 'claimed' then (select json_build_object('n', count(*), 'until', max(r.data->>'until')) from item_events r where r.item_id = ${e}.item_id and r.type = 'renewed' and r.position > ${e}.position and r.position < coalesce((select min(c.position) from item_events c where c.item_id = ${e}.item_id and c.type = 'claimed' and c.position > ${e}.position), 9223372036854775807)) end`;

/** The condition that leaves renewals out of a read, since each claim's line carries them. */
export const UNRENEWED_SQL = (e: string): string => `${e}.type <> 'renewed'`;

/** A claim's words with its renewals folded in. */
export function claimText(until: string, r: Renewals | null | undefined, clock: (at: string) => string): string {
  if (!r?.n) return `claimed until ${clock(until)}`;
  return `claimed until ${clock(r.until ?? until)}, renewed ${r.n} time${r.n === 1 ? '' : 's'}`;
}
