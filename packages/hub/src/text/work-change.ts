/**
 * Writes to the things that set agents to work on their own (VAN-3054):
 * a routine made at `routines`, one changed at `routines/<n>`, and the
 * budgets at `budgets`. The write and the patch verbs both land here.
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import type { Address } from './address.ts';
import type { ChangeResult } from './change.ts';
import { ROUTINES } from '../tracking/routine.ts';
import { writeRoutine } from '../tracking/routine-text.ts';
import { BUDGETS, writeBudgets } from '../tracking/budget-text.ts';

/** The addresses these writes take. */
export type WorkAddress = Extract<Address, { readonly kind: 'routines' | 'routine' | 'budgets' }>;

export const isWorkAddress = (a: Address): a is WorkAddress => a.kind === 'routines' || a.kind === 'routine' || a.kind === 'budgets';

export async function commitWork(ctx: AppContext, p: Principal, a: WorkAddress, text: string): Promise<ChangeResult> {
  if (a.kind === 'budgets') {
    const r = await writeBudgets(ctx, p, text);
    return { address: BUDGETS, status: r.status, message: r.message };
  }
  const r = await writeRoutine(ctx, p, a.kind === 'routine' ? a.number : undefined, text);
  return { address: `${ROUTINES}/${r.number}`, status: r.status, version: String(r.number), message: r.message };
}
