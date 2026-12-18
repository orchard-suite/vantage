/**
 * A clash over a record that no longer stands closes by itself (VAN-0015,
 * VAN-3072). A challenge asks its rulers to change a record's words, and a
 * conflict asks which of two records holds. Once a record is superseded,
 * deprecated, or declined, it binds nobody: there are no words left to
 * change and nothing left to weigh. Its person already ruled, by replacing
 * it. The hub is sure of that with plain code, so it closes every open
 * clash that names the record, says which record replaced it, and asks
 * nobody.
 */
import type { AppContext } from '../context.ts';
import type { Db } from '../db/db.ts';
import { placedByIds, refOf, type PlacedRow } from '../decisions/repo.ts';

/** The states of a record that no longer stands: it binds nobody, so nothing of it is left to rule on. */
export const GONE: readonly PlacedRow['status'][] = ['superseded', 'deprecated', 'declined'];

/** Who the hub names as the ruler of a clash it closed because a record of it no longer stands. */
export const BY_HUB = 'The hub';

/** How a clash the hub closed this way is kept: settled, by `replaced`. */
export const REPLACED = 'replaced';

/** Closes every open clash that names one of these records, when the record no longer stands. Answers the clashes it closed. */
export async function closeReplaced(tx: Db, orgId: string, recordIds: readonly string[]): Promise<number[]> {
  if (!recordIds.length) return [];
  const gone = (await placedByIds(tx, orgId, recordIds)).filter((r) => GONE.includes(r.status));
  if (!gone.length) return [];
  const next = new Map((await placedByIds(tx, orgId, gone.flatMap((r) => (r.superseded_by_id ? [r.superseded_by_id] : [])))).map((r) => [r.id, r]));
  const closed: number[] = [];
  for (const r of gone) {
    const by = r.superseded_by_id ? next.get(r.superseded_by_id) : undefined;
    const note = `${refOf(r)} ${by ? `was replaced by ${refOf(by)}` : `is ${r.status}`}, so nothing of it is left to rule on.`;
    const rows = await tx.query<{ number: number }>(
      "update standard_conflicts set state = 'settled', ruling = $3, note = $4, ruled_by = $5, ruled_at = now() where org_id = $1 and kind = 'records' and state = 'open' and lines ? $2 returning number",
      [orgId, r.id, REPLACED, note, BY_HUB],
    );
    closed.push(...rows.map((x) => Number(x.number)));
  }
  return closed.sort((a, b) => a - b);
}

/** Closes every open clash over a record that no longer stands, on every hub. The hub runs it with its migrations. Answers how many it closed. */
export async function closeReplacedAll(ctx: Pick<AppContext, 'db'>): Promise<number> {
  const gone = await ctx.db.query<{ org_id: string; id: string }>(
    `select distinct d.org_id, d.id from standard_conflicts c join decisions d on d.org_id = c.org_id and c.lines ? d.id
      where c.kind = 'records' and c.state = 'open' and d.status = any($1::text[])`,
    [[...GONE]],
  );
  const byOrg = new Map<string, string[]>();
  for (const g of gone) byOrg.set(g.org_id, [...(byOrg.get(g.org_id) ?? []), g.id]);
  let closed = 0;
  for (const [orgId, ids] of byOrg) closed += (await ctx.db.transaction((tx) => closeReplaced(tx, orgId, ids))).length;
  return closed;
}
