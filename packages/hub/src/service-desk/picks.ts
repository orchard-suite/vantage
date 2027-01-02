/**
 * Which ticket a person took from a desk's queue, and what stood above it
 * then (VAN-3094 point 9). The queue moves on, so its order is kept as the
 * ticket is taken: later nothing could say it. Only a ticket nobody had
 * counts, and only when its taker put their own name on it.
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { isAgent } from '../auth/principal.ts';
import type { Db } from '../db/db.ts';
import type { Found } from '../tracking/access.ts';
import { isRequest } from '../tracking/risk.ts';
import type { ItemState, Owner } from '../tracking/state.ts';
import { ticketsOf } from './queue.ts';
import { desksOf, works } from './roster.ts';
import type { DeskRow } from './rows.ts';

export interface Pick {
  readonly item: string;
  readonly workspaceId: string;
  readonly userId: string;
  /** Its place among what nobody had, from 1. */
  readonly place: number;
  readonly free: number;
  /** The one owed most, when it was another. */
  readonly first?: string;
  /** A High one nobody had, when this one is not High. */
  readonly high?: string;
}

/** Where a ticket stood in a desk's queue, in the order the queue shows; none when somebody had it: pure. */
export function pickOf(rows: readonly DeskRow[], item: string, workspaceId: string, userId: string): Pick | undefined {
  const free = rows.filter((r) => r.kind === 'ticket' && !r.owner && !r.waits);
  const at = free.findIndex((r) => r.id === item);
  if (at < 0) return undefined;
  const high = free[at]!.priority ? undefined : free.find((r) => r.priority)?.id;
  return { item, workspaceId, userId, place: at + 1, free: free.length, ...(at ? { first: free[0]!.id } : {}), ...(high ? { high } : {}) };
}

/** Keeps a pick, in the write that puts the name on the ticket. */
export const keepPick = (tx: Db, orgId: string, k: Pick): Promise<unknown> =>
  tx.query('insert into desk_takes (item_id, org_id, workspace_id, user_id, place, free, first_id, high_id) values ($1, $2, $3, $4, $5, $6, $7, $8) on conflict do nothing', [k.item, orgId, k.workspaceId, k.userId, k.place, k.free, k.first ?? null, k.high ?? null]);

const SAME = (o: Owner | null | undefined, p: Principal): boolean => o?.kind === 'user' && o.id === p.userId;

/**
 * What a write keeps when it puts the caller's own name on a ticket nobody
 * had: read before the write, and kept inside it only if nobody was faster.
 * Nothing for an agent, or where no desk works the item.
 */
export async function ownPick(ctx: AppContext, p: Principal, f: Found, owner: Owner | null | undefined): Promise<(tx: Db, before: ItemState) => Promise<unknown>> {
  const none = (): Promise<unknown> => Promise.resolve();
  if (!SAME(owner, p) || f.item.owner || isAgent(p) || !isRequest(f.kind.definition)) return none;
  const desk = (await desksOf(ctx.dbRead, p)).find((d) => d.id === f.item.workspaceId && works(d));
  const k = desk ? pickOf((await ticketsOf(ctx, p, [desk])).rows, f.item.id, desk.id, p.userId) : undefined;
  return (tx, before) => (k && !before.owner ? keepPick(tx, p.orgId, k) : none());
}
