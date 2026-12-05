/**
 * What an edit leaves of an admin's approval of a connector or a
 * publication (VAN-2028). A change to what it reads or sends takes the
 * approval back, unless an org admin made it: they are the ones who would
 * approve it, so their own edit keeps it. An agent acting for an admin
 * carries the admin's role. A pending or stopped one stays as it was.
 */
import type { Principal } from './principal.ts';

type Approval = 'pending' | 'approved' | 'stopped';

export interface AfterEdit<A extends Approval> {
  readonly approval: A | 'pending';
  /** The edit changed what it reads or sends, and an admin's edit kept the approval. */
  readonly kept: boolean;
}

export function approvalAfterEdit<A extends Approval>(p: Pick<Principal, 'admin'>, approval: A, changed: boolean): AfterEdit<A> {
  if (!changed || approval !== 'approved') return { approval, kept: false };
  return p.admin ? { approval, kept: true } : { approval: 'pending', kept: false };
}
