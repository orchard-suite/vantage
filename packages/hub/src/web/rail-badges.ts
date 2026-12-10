/**
 * The rail's badges (VAN-5044 point 3): on Inbox, the queue's own count of
 * asks (desk/queue.ts), so the rail and the Inbox always say the same
 * number, with its upkeep only when the reader chose a badge that counts it; on Agents, how many of the reader's agents are at work
 * now. Both are read
 * from the reader's Desk row, which a worker keeps (VAN-3123), less what the
 * reader snoozed (VAN-3141). Approvals another system holds (VAN-5013) are kept apart,
 * as the catalog last said them, and added to the row's count; a page that
 * read the Desk already hands its count in, and nothing is read twice. A
 * reader with no row yet is read from the sources once.
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { readDesk } from '../desk/read.ts';
import { heldDesk, heldQueue } from '../desk/held.ts';
import { waitingElsewhere } from '../catalog/waits.ts';

export interface RailBadges {
  readonly inbox: number;
  readonly agents: number;
}

/** What the reader's Desk holds: its asks, and the upkeep the hub noticed (the queue's `check` lane). */
export interface DeskCount {
  readonly asks: number;
  readonly upkeep: number;
}

/** A Desk's counts as the badge reads them. */
export const deskCount = (counts: { readonly all: number; readonly check: number }): DeskCount => ({ asks: counts.all, upkeep: counts.check });

/** How many of the reader's agents hold a live claim now, read from the sources for a reader with no row. */
async function floorNow(ctx: AppContext, p: Principal): Promise<number> {
  const row = await ctx.dbRead.query<{ n: number }>('select count(distinct claim_run)::int as n from items where org_id = $1 and claim_user = $2 and claim_agent is not null and claim_until > now()', [p.orgId, p.userId]);
  return row[0]?.n ?? 0;
}

/** The reader's Desk counts as the badge reads them, read from the reader's row or, with none, from the sources. Each approval from another system is one ask of its own. */
async function deskNow(ctx: AppContext, p: Principal, held: Awaited<ReturnType<typeof heldDesk>>): Promise<DeskCount> {
  const [count, elsewhere] = await Promise.all([held ? heldQueue(ctx, p, held, (slug) => slug).then((d) => deskCount(d.desk.counts)) : readDesk(ctx, p, (slug) => slug, { elsewhere: false }).then((d) => deskCount(d.desk.counts)), waitingElsewhere(ctx, p)]);
  return { asks: count.asks + new Set(elsewhere?.rows.map((r) => r.key) ?? []).size, upkeep: count.upkeep };
}

/** The reader's Desk counts, for a page that shows them beside the badge and hands them on to it. */
export const readDeskCount = async (ctx: AppContext, p: Principal): Promise<DeskCount> => deskNow(ctx, p, await heldDesk(ctx, p));

/** The rail's badges; desk is the Desk's counts when the page read them already, and counts is what the reader chose the Inbox's badge to count. */
export async function railBadges(ctx: AppContext, p: Principal, counts: 'asks' | 'all', desk?: DeskCount): Promise<RailBadges> {
  const held = await heldDesk(ctx, p);
  const agents = held ? held.floor : await floorNow(ctx, p);
  const d = desk ?? (await deskNow(ctx, p, held));
  return { inbox: d.asks + (counts === 'all' ? d.upkeep : 0), agents };
}
