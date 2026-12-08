/**
 * The rail's badges (VAN-5017): on Desk, the Desk queue's own All count
 * (desk/queue.ts), so the rail and the Desk always say the same number; on
 * Floor, how many of the reader's agents are at work now. Both are read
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
  readonly desk: number;
  readonly floor: number;
}

/** How many of the reader's agents hold a live claim now, read from the sources for a reader with no row. */
async function floorNow(ctx: AppContext, p: Principal): Promise<number> {
  const row = await ctx.dbRead.query<{ n: number }>('select count(distinct claim_run)::int as n from items where org_id = $1 and claim_user = $2 and claim_agent is not null and claim_until > now()', [p.orgId, p.userId]);
  return row[0]?.n ?? 0;
}

/** The rail's badges; desk is the Desk's count when the page read it already. Each approval from another system is one row of its own. */
export async function railBadges(ctx: AppContext, p: Principal, desk?: number): Promise<RailBadges> {
  const held = await heldDesk(ctx, p);
  const floor = held ? held.floor : await floorNow(ctx, p);
  if (desk !== undefined) return { desk, floor };
  const [count, elsewhere] = await Promise.all([held ? heldQueue(ctx, p, held, (slug) => slug).then((d) => d.desk.counts.all) : readDesk(ctx, p, (slug) => slug, { elsewhere: false }).then((d) => d.desk.counts.all), waitingElsewhere(ctx, p)]);
  return { desk: count + new Set(elsewhere?.rows.map((r) => r.key) ?? []).size, floor };
}
