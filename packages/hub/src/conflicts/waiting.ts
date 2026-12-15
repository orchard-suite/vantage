/**
 * The open conflicts between records that wait on a person (VAN-3072): one
 * waits on everyone who rules every one of its records, and shows under
 * Waits on you beside the records they accept or decline. The challenges
 * to one record reach its ruler as one ask (VAN-0015): the oldest, with
 * how many wait behind it.
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { placedByIds, refOf } from '../decisions/repo.ts';
import { rulersOf } from '../decisions/authority.ts';
import { dayOf } from '../day.ts';
import type { ConflictRow } from '../standards/repo.ts';
import { isChallenge } from './challenge.ts';

export interface WaitingConflict {
  readonly number: number;
  /** The records, by citation, in the conflict's order. */
  readonly records: readonly string[];
  readonly way: string;
  readonly confidence: string;
  /** Whether its rulers declined its pick, so it waits for a better one. */
  readonly declined: boolean;
  readonly filed: string;
  /** Its compare view, from the hub's root. */
  readonly url: string;
  /** For a challenge to one record: how many open challenges to that record wait on the person, this one first. */
  readonly challenges?: number;
}

/** The most open conflicts read to find those that wait on a person. */
const SCAN = 200;

export async function conflictsWaitingOn(ctx: AppContext, p: Principal, limit: number): Promise<{ rows: WaitingConflict[]; total: number }> {
  const open = await ctx.dbRead.query<ConflictRow>(`select * from standard_conflicts where org_id = $1 and kind = 'records' and state = 'open' order by number limit ${SCAN}`, [p.orgId]);
  if (!open.length) return { rows: [], total: 0 };
  const rows = await placedByIds(ctx.dbRead, p.orgId, [...new Set(open.flatMap((c) => c.lines))]);
  const byId = new Map(rows.map((r) => [r.id, r]));
  const rulers = await rulersOf(ctx.dbRead, p.orgId, rows);
  const all = open.filter((c) => c.lines.every((id) => byId.has(id) && rulers.get(id)?.includes(p.userId)));
  // Every open challenge to a record is one ask: the oldest stands for them all.
  const behind = new Map<string, number>();
  for (const c of all) if (isChallenge(c)) behind.set(c.lines[0]!, (behind.get(c.lines[0]!) ?? 0) + 1);
  const seen = new Set<string>();
  const mine = all.filter((c) => !isChallenge(c) || (!seen.has(c.lines[0]!) && !!seen.add(c.lines[0]!)));
  return {
    total: mine.length,
    rows: mine.slice(0, limit).map((c) => ({ number: c.number, records: c.lines.map((id) => refOf(byId.get(id)!)), way: c.pick?.way ?? 'none', confidence: c.pick?.confidence ?? 'split', declined: c.ruling === 'declined', filed: dayOf(c.filed_at), url: `/conflicts/${c.number}`, ...(isChallenge(c) ? { challenges: behind.get(c.lines[0]!)! } : {}) })),
  };
}

/** What a waiting conflict asks, in a few words. */
export const conflictAsk = (c: WaitingConflict): string => {
  if (c.challenges) return `${c.challenges === 1 ? 'a challenge' : `${c.challenges} challenges, this one first`}: an agent found a better way (${c.confidence}); you change the record or rule that it stands`;
  return c.declined ? 'its pick was declined; it waits for a better one' : `picked ${c.way} (${c.confidence}); you settle it`;
};
