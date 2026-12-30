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
import type { ConflictRow } from '../standards/repo.ts';
import { isChallenge } from './challenge.ts';
import { BY_AGENT } from './settle.ts';

/** How many days a conflict an agent settled alone stays in a person's news. */
export const NEWS_DAYS = 7;

export interface WaitingConflict {
  readonly number: number;
  /** The records, by citation, in the conflict's order. */
  readonly records: readonly string[];
  readonly way: string;
  readonly confidence: string;
  /** Whether its rulers declined its pick, so it waits for a better one. */
  readonly declined: boolean;
  /** The moment it was filed, so its row ages from then. */
  readonly filed: string;
  /** Its compare view, from the hub's root. */
  readonly url: string;
  /** For a challenge to one record: how many open challenges to that record wait on the person, this one first. */
  readonly challenges?: number;
  /** An agent settled it alone, on this day; the person may undo it (VAN-3190). */
  readonly settled?: string;
  /** Who found it: the agent that filed it, else the person it filed for. */
  readonly finder?: { readonly agent: string } | { readonly person: string };
}

/** Who found a conflict, from who filed it. */
const finderOf = (c: Pick<ConflictRow, 'filed_by' | 'filed_agent'>): Pick<WaitingConflict, 'finder'> => (c.filed_agent ? { finder: { agent: c.filed_agent } } : c.filed_by ? { finder: { person: c.filed_by } } : {});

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
    rows: mine.slice(0, limit).map((c) => ({ number: c.number, records: c.lines.map((id) => refOf(byId.get(id)!)), way: c.pick?.way ?? 'none', confidence: c.pick?.confidence ?? 'split', declined: c.ruling === 'declined', filed: c.filed_at.toISOString(), url: `/conflicts/${c.number}`, ...(isChallenge(c) ? { challenges: behind.get(c.lines[0]!)! } : {}), ...finderOf(c) })),
  };
}

/** The conflicts an agent settled alone in the last days, between records the person rules: news they may undo (VAN-3190). */
export async function conflictsSettledAlone(ctx: AppContext, p: Principal): Promise<WaitingConflict[]> {
  const done = await ctx.dbRead.query<ConflictRow>(`select * from standard_conflicts where org_id = $1 and kind = 'records' and state in ('settled', 'dismissed') and ruled_by = $2 and ruled_at > now() - interval '${NEWS_DAYS} days' order by ruled_at desc limit ${SCAN}`, [p.orgId, BY_AGENT]);
  if (!done.length) return [];
  const rows = await placedByIds(ctx.dbRead, p.orgId, [...new Set(done.flatMap((c) => c.lines))]);
  const byId = new Map(rows.map((r) => [r.id, r]));
  const rulers = await rulersOf(ctx.dbRead, p.orgId, rows);
  return done
    .filter((c) => c.lines.every((id) => byId.has(id) && rulers.get(id)?.includes(p.userId)))
    .map((c) => ({ number: c.number, records: c.lines.map((id) => refOf(byId.get(id)!)), way: c.pick?.way ?? 'none', confidence: c.pick?.confidence ?? 'sure', declined: false, filed: c.filed_at.toISOString(), url: `/conflicts/${c.number}`, settled: (c.ruled_at ?? c.filed_at).toISOString(), ...finderOf(c) }));
}

/** What a waiting conflict asks, in a few words. */
export const conflictAsk = (c: WaitingConflict): string => {
  if (c.challenges) return `${c.challenges === 1 ? 'a challenge' : `${c.challenges} challenges, ruled together`}: an agent found a better way (${c.confidence}); you change the record or rule that it stands`;
  return c.declined ? 'its pick was declined; it waits for a better one' : `picked ${c.way} (${c.confidence}); you settle it`;
};
