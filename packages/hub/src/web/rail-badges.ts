/**
 * The rail's badges (VAN-5017): on Desk, how many things wait on the
 * reader (the items that wait on them, the records they rule, the
 * conflicts they settle, and the stale-reference cards, as My work counts
 * them); on Floor, how many of the reader's agents are at work now. Each
 * page reads them once with the frame. Floor's is one count. Desk's is one
 * query too while nothing changed: what waits on a person changes only
 * when an item event, a record, or a conflict changes, so the count is
 * kept per person beside the newest of those, and counted again from My
 * work only when one moved.
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { maybe } from '../db/db.ts';
import { mine } from '../tracking/mine.ts';

export interface RailBadges {
  readonly desk: number;
  readonly floor: number;
}

/** How many people's Desk counts the process keeps; past it the oldest is dropped. */
const KEPT = 2000;
const deskCounts = new Map<string, { readonly mark: string; readonly n: number }>();

/** The newest change that can move what waits on anyone in the organization. */
async function changeMark(ctx: AppContext, orgId: string): Promise<string> {
  const row = await maybe<{ mark: string }>(
    ctx.dbRead,
    `select concat_ws('|', (select coalesce(max(position), 0) from item_events where org_id = $1),
                           (select coalesce(max(updated_at), 'epoch'::timestamptz) from decisions where org_id = $1),
                           (select count(*) from standard_conflicts where org_id = $1 and state = 'open')) as mark`,
    [orgId],
  );
  return row?.mark ?? '';
}

/** What waits on the reader, as My work counts it. */
export async function deskCount(ctx: AppContext, p: Principal): Promise<number> {
  const key = `${p.orgId}\n${p.userId}`;
  const mark = await changeMark(ctx, p.orgId);
  const kept = deskCounts.get(key);
  if (kept && kept.mark === mark) return kept.n;
  const m = await mine(ctx, p, 1);
  const n = m.waiting.total + m.waiting.records.total + m.waiting.conflicts.total + m.waiting.stale.reduce((s, g) => s + g.total, 0);
  deskCounts.delete(key);
  deskCounts.set(key, { mark, n });
  if (deskCounts.size > KEPT) deskCounts.delete(deskCounts.keys().next().value!);
  return n;
}

/** How many of the reader's agents hold a live claim now: one count. */
export async function floorCount(ctx: AppContext, p: Principal): Promise<number> {
  const row = await maybe<{ n: number }>(ctx.dbRead, 'select count(distinct claim_run)::int as n from items where org_id = $1 and claim_user = $2 and claim_agent is not null and claim_until > now()', [p.orgId, p.userId]);
  return row?.n ?? 0;
}

export async function railBadges(ctx: AppContext, p: Principal): Promise<RailBadges> {
  const [desk, floor] = await Promise.all([deskCount(ctx, p), floorCount(ctx, p)]);
  return { desk, floor };
}
