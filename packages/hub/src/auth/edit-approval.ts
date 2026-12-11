/**
 * What an edit leaves of an admin's approval of a connector or a
 * publication (VAN-2028). A change to what it reads or sends takes the
 * approval back, unless a Platform admin made it: they are the ones who would
 * approve it, so their own edit keeps it. An agent acting for an admin
 * carries the admin's role. A pending or stopped one stays as it was.
 */
import { can } from '../roles.ts';
import type { Principal } from './principal.ts';

type Approval = 'pending' | 'approved' | 'stopped';

export interface AfterEdit<A extends Approval> {
  readonly approval: A | 'pending';
  /** The edit changed what it reads or sends, and an admin's edit kept the approval. */
  readonly kept: boolean;
}

export function approvalAfterEdit<A extends Approval>(p: Pick<Principal, 'system' | 'viewAs'>, approval: A, changed: boolean): AfterEdit<A> {
  if (!changed || approval !== 'approved') return { approval, kept: false };
  return can(p, 'connectors', 'act') ? { approval, kept: true } : { approval: 'pending', kept: false };
}
