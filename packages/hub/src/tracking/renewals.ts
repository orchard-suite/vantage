/**
 * Claim renewals, folded (VAN-3074, VAN-3121). A claim is one line: the
 * claim, the end it last had, and whether it was renewed. A renewal was an
 * event once, and an old log still holds them; a beat now moves the end in
 * the item's row, and the release of a claim carries the end it had. So a
 * claim's end is the last renewal it gathered, or the end its release
 * carries, or, for the claim still live, the end in its row.
 */

/** The renewals a claim gathered before the item's next claim: how many were events, and the end it last had. */
export interface Renewals {
  readonly n: number;
  readonly until: string | null;
}

const LAST = '9223372036854775807';

/**
 * A select column that folds a claimed event `e`, up to the item's next
 * claim, as `{ n, until }`; null for any other event.
 */
export const RENEWALS_SQL = (e: string): string =>
  `case when ${e}.type = 'claimed' then (
     select json_build_object('n', r.n, 'until', coalesce(r.until, rel.until, live.until))
       from (select coalesce((select min(c.position) from item_events c where c.item_id = ${e}.item_id and c.type = 'claimed' and c.position > ${e}.position), ${LAST}) as stop) b
       cross join lateral (select count(*) as n, max(x.data ->> 'until') as until from item_events x where x.item_id = ${e}.item_id and x.type = 'renewed' and x.position > ${e}.position and x.position < b.stop) r
       left join lateral (select x.data ->> 'until' as until from item_events x where x.item_id = ${e}.item_id and x.type = 'released' and x.data ->> 'userId' = ${e}.data ->> 'userId' and x.position > ${e}.position and x.position < b.stop order by x.position limit 1) rel on true
       left join lateral (select to_char(i.claim_until at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') as until from item_rows i where i.id = ${e}.item_id and b.stop = ${LAST} and i.claim_user::text = ${e}.data ->> 'userId') live on true
   ) end`;

/** The condition that leaves old renewal events out of a read, since each claim's line carries them. */
export const UNRENEWED_SQL = (e: string): string => `${e}.type <> 'renewed'`;

/** Whether a claim was renewed: an old renewal event, or an end later than the one it was taken with. */
export function wasRenewed(claimedUntil: string, r: Renewals | null | undefined): boolean {
  return !!r && (r.n > 0 || (r.until !== null && Date.parse(r.until) > Date.parse(claimedUntil)));
}
