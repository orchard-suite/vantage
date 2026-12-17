/**
 * Whether anything can start an order's items (VAN-5049 point 14,
 * ORC-1025). An order on an agent template starts on the shared host. One
 * on its person's machine starts where they named a host; else the
 * conversation that wrote it opens the worker, or, for one written in a
 * browser, the conversation that stands for its program. When none of
 * those can, the order would sit open with nobody to start it: this says
 * why, and what its person does about it.
 */
import { maybe, type Db } from '../db/db.ts';
import { hostsOf, ownMachines } from '../sprout/hosts.ts';
import { fromOf, MACHINE, seatOf } from './order.ts';
import { standingFor } from './standing-run.ts';
import type { ItemState } from './state.ts';
import { unwakeable } from './wake-outcome.ts';
import type { Seat } from './wake-shape.ts';

/** An order nothing can start: why, in a sentence, and each way its person mends it. */
export interface Unreached {
  readonly why: string;
  readonly fixes: readonly string[];
}

/** Who the words name: the reader as you, or the order's person by name. */
export interface Named {
  readonly who: string;
  readonly whose: string;
}

/** Why nothing can start the order's items, with the fix; none when something can. */
export async function orderReach(db: Db, o: Pick<ItemState, 'orgId' | 'owner' | 'labels' | 'scope'>, n: Named = { who: 'you', whose: 'your' }): Promise<Unreached | undefined> {
  if (seatOf(o) !== MACHINE || o.owner?.kind !== 'user') return undefined;
  const owner = { orgId: o.orgId, userId: o.owner.id };
  if ((await hostsOf(db, owner)).length) return undefined;
  const from = fromOf(o.labels['from']);
  // A Sprout conversation in the hub hears its order itself.
  if (from && 'conversation' in from) return undefined;
  const program = o.scope ?? 'its program';
  const host = (await ownMachines(db, o.orgId)) ? ['On the machine it should run on, run `vantage host on`. The hub then starts each item there itself.'] : [];
  const stand = `${host.length ? 'Or, in' : 'In'} the conversation that runs ${program} on that machine, say it stands for ${program}. An order then wakes it, and it opens the worker.`;
  if (from) {
    const run = await maybe<{ seat: Seat | null }>(db, 'select seat from runs where org_id = $1 and id = $2', [o.orgId, from.run]);
    const why = await unwakeable(db, o.orgId, owner.userId, run?.seat ?? undefined);
    return why ? { why: `Nothing can start its items. It runs on ${n.whose} machine, which is no host, and the session that wrote it cannot be woken: ${why}.`, fixes: [...host, stand] } : undefined;
  }
  const standing = await standingFor(db, o.orgId, owner.userId, o.scope);
  if (standing) {
    const why = await unwakeable(db, o.orgId, owner.userId, standing.seat);
    return why ? { why: `Nothing can start its items. It runs on ${n.whose} machine, which is no host, and the conversation that stands for ${program} cannot be woken: ${why}.`, fixes: [...host, stand] } : undefined;
  }
  return { why: `Nothing can start its items. It runs on ${n.whose} machine, but ${n.who} named no machine as a host, and no conversation stands for ${program}.`, fixes: [...host, stand] };
}
