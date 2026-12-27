/**
 * Whether anything can start work a person started (VAN-5041 point 14,
 * ORC-1025). Work on an agent template starts on the shared host. Work on
 * its person's machine starts where they named a host; else the
 * conversation that gave the go opens the worker, or, for a go given in a
 * browser, the conversation that stands for its program. When none of
 * those can, the work would sit with nobody to start it: this says why,
 * and what its person does about it.
 */
import { maybe, type Db } from '../db/db.ts';
import { hostsOf, ownMachines } from '../sprout/hosts.ts';
import { fromOf, MACHINE, seatOf, type Go } from './go.ts';
import { standingFor } from './standing-run.ts';
import { unwakeable } from './wake-outcome.ts';
import type { Seat } from './wake-shape.ts';

/** Work nothing can start: why, in a sentence, and each way its person mends it. */
export interface Unreached {
  readonly why: string;
  readonly fixes: readonly string[];
}

/** Who the words name: the reader as you, or the person who started it by name. */
export interface Named {
  readonly who: string;
  readonly whose: string;
}

/** Why nothing can start the item a go holds, with the fix; none when something can. */
export async function goReach(db: Db, o: { readonly orgId: string; readonly scope: string | null; readonly go: Pick<Go, 'by' | 'from' | 'seat'> }, n: Named = { who: 'you', whose: 'your' }): Promise<Unreached | undefined> {
  if (seatOf(o.go) !== MACHINE) return undefined;
  const owner = { orgId: o.orgId, userId: o.go.by };
  if ((await hostsOf(db, owner)).length) return undefined;
  const from = fromOf(o.go.from);
  // A Sprout conversation in the hub hears its news itself.
  if (from && 'conversation' in from) return undefined;
  const program = o.scope ?? 'its program';
  // What a person reads first, whatever the cause under it.
  const none = `No agent of ${n.who === 'you' ? 'yours' : n.whose} is connected on a machine that can run it.`;
  const host = (await ownMachines(db, o.orgId)) ? ['On the machine it should run on, run `vantage host on`. The hub then starts each item there itself.'] : [];
  const stand = `${host.length ? 'Or, in' : 'In'} the conversation that runs ${program} on that machine, say it stands for ${program}. Work you start then wakes it, and it opens the worker.`;
  if (from) {
    const run = await maybe<{ seat: Seat | null }>(db, 'select seat from runs where org_id = $1 and id = $2', [o.orgId, from.run]);
    const why = await unwakeable(db, o.orgId, owner.userId, run?.seat ?? undefined);
    return why ? { why: `${none} The conversation that started it cannot be reached: ${why}.`, fixes: [...host, stand] } : undefined;
  }
  const standing = await standingFor(db, o.orgId, owner.userId, o.scope);
  if (standing) {
    const why = await unwakeable(db, o.orgId, owner.userId, standing.seat);
    return why ? { why: `${none} The conversation that runs ${program} cannot be reached: ${why}.`, fixes: [...host, stand] } : undefined;
  }
  return { why: `${none} No machine is set up to run work, and no conversation runs ${program}.`, fixes: [...host, stand] };
}
