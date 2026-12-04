/**
 * The rail's badges (VAN-5017): on Desk, the Desk queue's own All count
 * (desk/queue.ts), so the rail and the Desk always say the same number; on
 * Floor, how many of the reader's agents are at work now. Each page reads
 * them once with the frame. Floor's is one count. Desk's is one query too
 * while nothing it is folded from changed: the queue reads items and their
 * events, records, conflicts, comments, and the day, so its count is kept
 * per person beside the newest of those and read again, behind the page,
 * only when one moved, when the day turns, or when a mention it counts
 * ages off the Desk. Approvals another system holds (VAN-5013) change without the hub
 * hearing, so they are asked live and added to the kept count; a page
 * that read the Desk already hands its count in, and nothing is asked
 * twice.
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { maybe } from '../db/db.ts';
import { dayOf } from '../day.ts';
import { MENTION_DAYS, readDesk } from '../desk/read.ts';
import { waitingElsewhere } from '../catalog/ask.ts';

export interface RailBadges {
  readonly desk: number;
  readonly floor: number;
}

/** How many people's Desk counts the process keeps; past it the oldest is dropped. */
const KEPT = 2000;
const deskCounts = new Map<string, { readonly mark: string; readonly until: number; readonly n: number }>();

/** The newest change that can move anyone's Desk queue in the organization, and the day. */
async function changeMark(ctx: AppContext, orgId: string): Promise<string> {
  const row = await maybe<{ mark: string }>(
    ctx.dbRead,
    `select concat_ws('|', (select coalesce(max(position), 0) from item_events where org_id = $1),
                           (select coalesce(max(updated_at), 'epoch'::timestamptz) from decisions where org_id = $1),
                           (select count(*) from standard_conflicts where org_id = $1 and state = 'open'),
                           (select concat(count(*), '/', coalesce(max(greatest(created_at, coalesce(resolved_at, created_at))), 'epoch'::timestamptz)) from comments where org_id = $1)) as mark`,
    [orgId],
  );
  return `${row?.mark ?? ''}|${dayOf()}`;
}

/** Reads the Desk rows the hub holds itself and keeps their count beside the mark it was read at. */
async function countHeld(ctx: AppContext, p: Principal, key: string, mark: string): Promise<number> {
  const { desk } = await readDesk(ctx, p, (slug) => slug, { elsewhere: false });
  deskCounts.delete(key);
  // A mention leaves the Desk when it ages past its days, with no change to mark it.
  const ages = [...desk.rows, ...desk.mentioned].filter((r) => r.form === 'mention').map((r) => Date.parse(r.at) + MENTION_DAYS * 86_400_000);
  deskCounts.set(key, { mark, until: ages.length ? Math.min(...ages) : Number.POSITIVE_INFINITY, n: desk.counts.all });
  if (deskCounts.size > KEPT) deskCounts.delete(deskCounts.keys().next().value!);
  return desk.counts.all;
}

/** The people whose kept count is being read again now, so a busy hub reads each one once at a time. */
const recounting = new Map<string, Promise<number>>();

/**
 * The Desk rows the hub holds itself. A kept count still at the newest mark
 * is the answer. One the hub moved past is still shown, and read again
 * behind the page, so no page waits on the Desk's read for the rail; the
 * next page shows the new count. Only a reader with no kept count waits.
 */
async function heldCount(ctx: AppContext, p: Principal, now: number): Promise<number> {
  const key = `${p.orgId}\n${p.userId}`;
  const mark = await changeMark(ctx, p.orgId);
  const kept = deskCounts.get(key);
  if (kept && kept.mark === mark && now < kept.until) return kept.n;
  const running = recounting.get(key);
  if (running) return kept ? kept.n : running;
  const recount = countHeld(ctx, p, key, mark).finally(() => recounting.delete(key));
  recounting.set(key, recount);
  if (!kept) return recount;
  recount.catch((err: unknown) => ctx.log.warn('desk.badge.recount_failed', { error: err as Error }));
  return kept.n;
}

/** Waits for every Desk count being read again; a test reads the rail after it. */
export async function settledBadges(): Promise<void> {
  await Promise.allSettled([...recounting.values()]);
}

/** The Desk queue's All count for the reader: the number the Desk's own heading shows. Each approval from another system is one row of its own. */
export async function deskCount(ctx: AppContext, p: Principal, now = Date.now()): Promise<number> {
  const [held, elsewhere] = await Promise.all([heldCount(ctx, p, now), waitingElsewhere(ctx, p)]);
  return held + new Set(elsewhere?.rows.map((r) => r.key) ?? []).size;
}

/** How many of the reader's agents hold a live claim now: one count. */
export async function floorCount(ctx: AppContext, p: Principal): Promise<number> {
  const row = await maybe<{ n: number }>(ctx.dbRead, 'select count(distinct claim_run)::int as n from items where org_id = $1 and claim_user = $2 and claim_agent is not null and claim_until > now()', [p.orgId, p.userId]);
  return row?.n ?? 0;
}

/** The rail's badges; desk is the Desk's count when the page read it already. */
export async function railBadges(ctx: AppContext, p: Principal, desk?: number): Promise<RailBadges> {
  const [counted, floor] = await Promise.all([desk ?? deskCount(ctx, p), floorCount(ctx, p)]);
  return { desk: counted, floor };
}
