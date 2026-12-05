/**
 * How a thing on the Desk got here (VAN-5017): the newest agent run that
 * acted on its item, read whole as the run's own page reads it (runs.ts):
 * its steps, how long it ran, and what its finishes say it cost. Nothing is
 * kept for the Desk; a person's own acts are not a run and show none.
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { maybe } from '../db/db.ts';
import { HttpError } from '../http.ts';
import { runWhole, type RunEvent } from '../tracking/runs.ts';
import { acts } from '../models/agent-acts.ts';

export interface RunHistory {
  readonly id: string;
  readonly name: string;
  /** The steps it took on items the reader may see, renewals folded. */
  readonly steps: number;
  /** From its first act to the last the hub heard. */
  readonly ms: number;
  /** What its finishes say it cost, summed, when they name one currency. */
  readonly spend: { readonly amount: number; readonly currency: string } | null;
  /** Its steps in order, up to the page a run's read answers. */
  readonly events: readonly RunEvent[];
}

/** What the run's finishes say it cost; null when none names a cost, or they name more than one currency. */
export function spendOfCosts(costs: readonly { readonly amount: number; readonly currency: string }[]): RunHistory['spend'] {
  if (!costs.length || new Set(costs.map((c) => c.currency.toUpperCase())).size > 1) return null;
  return { amount: costs.reduce((n, c) => n + c.amount, 0), currency: costs[0]!.currency };
}

/** The newest run that acted on the item, or null when no agent run did or the reader may not read it. */
export async function runHistory(ctx: AppContext, p: Principal, itemId: string): Promise<RunHistory | null> {
  const last = await maybe<{ run: string }>(ctx.dbRead, 'select run from item_events where item_id = $1 and run is not null order by position desc limit 1', [itemId]);
  if (!last) return null;
  try {
    const r = await runWhole(ctx, p, last.run);
    const events = [...r.events].sort((a, b) => a.position - b.position);
    // Every finish of the run counts toward its cost, not only the page of steps read.
    const costs = (await ctx.dbRead.query<{ amount: string; currency: string }>(`select amount, currency from ${acts('$1')} a where a.run = $2 and a.priced`, [p.orgId, r.id])).map((x) => ({ amount: Number(x.amount), currency: x.currency }));
    return { id: r.id, name: r.name, steps: r.total, ms: Math.max(0, Date.parse(r.last) - Date.parse(r.started)), spend: spendOfCosts(costs), events };
  } catch (err) {
    if (err instanceof HttpError && (err.status === 404 || err.status === 403)) return null;
    throw err;
  }
}
